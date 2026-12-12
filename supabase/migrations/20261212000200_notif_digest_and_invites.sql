-- =============================================================================
-- Frigo PWA - Digest quotidien, nouvelles tentatives limitées, invitations
--
--   1. Au plus UNE notification par utilisateur, par foyer et par jour local.
--   2. Échec transitoire (5xx, 429, délai dépassé) : au plus 2 nouvelles
--      tentatives, le même jour, jamais après un envoi réussi.
--   3. Tout membre peut inviter ; seul un owner ou l'auteur peut révoquer.
--
-- Le « jour local » est celui du foyer (households.timezone), comme partout.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Table des digests
-- -----------------------------------------------------------------------------
--   pending : réservé, envoi en cours   sent   : reçu par au moins un appareil
--   failed  : aucun appareil servi      empty  : rien à signaler au premier
--                                                passage du jour (jour clos)
create table public.notification_digests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  household_id  uuid not null references public.households (id) on delete cascade,
  local_date    date not null,
  status        text not null default 'pending'
                  check (status in ('pending', 'sent', 'failed', 'empty')),
  attempts      int not null default 1 check (attempts between 0 and 3),
  retryable     boolean not null default false, -- échec transitoire : peut être retenté
  error         text,
  created_at    timestamptz not null default now(),
  claimed_at    timestamptz not null default now(), -- dernière réservation
  sent_at       timestamptz,
  constraint notification_digests_daily_key unique (user_id, household_id, local_date)
);

create index notification_digests_household_idx on public.notification_digests (household_id);

alter table public.notification_logs
  add column digest_id uuid references public.notification_digests (id) on delete set null;

create index notification_logs_digest_idx on public.notification_logs (digest_id);

alter table public.notification_digests enable row level security;

create policy notification_digests_select on public.notification_digests
  for select to authenticated
  using (user_id = (select auth.uid()) and public.is_household_member(household_id));

-- Lecture seule côté client ; écritures via les RPC ci-dessous uniquement.
revoke all on table public.notification_digests from anon, authenticated;
grant select on table public.notification_digests to authenticated;

-- Accès directs de l'Edge Function, explicites pour ne pas dépendre des
-- privilèges par défaut du projet.
grant select, update, delete on table public.notification_subscriptions to service_role;

-- -----------------------------------------------------------------------------
-- 2. Réserver les digests dus (service_role uniquement)
--
--    Une ligne par digest (et non par aliment) : un digest n'est jamais tronqué
--    par p_limit ni par le plafond de lignes de l'API.
--      foods : [{"name": text, "expiry_date": "YYYY-MM-DD", "offset_days": int}, ...]
--
--    Concurrence : la contrainte unique (nouveaux digests) et la condition
--    status = 'failed' réévaluée sous verrou (nouvelles tentatives) garantissent
--    qu'un digest n'est réservé que par une seule exécution.
--    Un digest resté 'pending' (fonction interrompue) n'est jamais repris.
-- -----------------------------------------------------------------------------
drop function public.claim_due_notifications(timestamptz, int);

create function public.claim_due_notifications(
  p_now timestamptz default now(),
  p_limit int default 100
)
returns table (
  digest_id uuid,
  user_id uuid,
  household_id uuid,
  household_name text,
  household_count int,
  local_date date,
  attempt int,
  foods jsonb
)
language sql
volatile
security definer
set search_path = ''
as $$
  with eligible as (
    -- Membres dont l'heure choisie est passée aujourd'hui. Le plafond de 23:45
    -- (dernier passage du cron) évite de rater les horaires de fin de soirée.
    select m.user_id,
           m.household_id,
           np.offsets,
           (p_now at time zone h.timezone)::date as local_date
    from public.household_members m
    join public.households h on h.id = m.household_id
    join public.notification_preferences np
      on np.household_id = m.household_id and np.user_id = m.user_id
    where np.enabled
      and (p_now at time zone h.timezone)::time >= least(np.notify_time, '23:45'::time)
      and exists (
        select 1 from public.notification_subscriptions s where s.user_id = m.user_id
      )
  ),
  due as (
    select e.user_id,
           e.household_id,
           e.local_date,
           f.id as food_id,
           f.expiry_date,
           (f.expiry_date - e.local_date) as offset_days
    from eligible e
    join public.foods f
      on f.household_id = e.household_id and f.status = 'active'
    where (f.expiry_date - e.local_date) = any (e.offsets)
  ),
  due_new as (
    select d.*
    from due d
    where not exists (
      select 1 from public.notification_logs l
      where l.food_id = d.food_id
        and l.user_id = d.user_id
        and l.expiry_date = d.expiry_date
        and l.offset_days = d.offset_days
    )
  ),

  -- a) Premier passage du jour, rien à signaler : le jour est clos. Un aliment
  --    ajouté plus tard ne déclenche donc pas de notification hors horaire.
  empty_digests as (
    insert into public.notification_digests as nd
      (user_id, household_id, local_date, status, attempts)
    select e.user_id, e.household_id, e.local_date, 'empty', 0
    from eligible e
    where not exists (
      select 1 from due_new d
      where d.user_id = e.user_id and d.household_id = e.household_id
    )
    on conflict on constraint notification_digests_daily_key do nothing
  ),

  -- b) Premier passage du jour, avec des aliments concernés
  fresh as (
    select distinct d.user_id, d.household_id, d.local_date
    from due_new d
    where not exists (
      select 1 from public.notification_digests x
      where x.user_id = d.user_id
        and x.household_id = d.household_id
        and x.local_date = d.local_date
    )
    limit greatest(p_limit, 1)
  ),
  new_digests as (
    insert into public.notification_digests as nd (user_id, household_id, local_date)
    select fr.user_id, fr.household_id, fr.local_date
    from fresh fr
    on conflict on constraint notification_digests_daily_key do nothing
    returning nd.id, nd.user_id, nd.household_id, nd.local_date, nd.attempts
  ),
  new_logs as (
    insert into public.notification_logs as l
      (household_id, food_id, user_id, offset_days, expiry_date, digest_id)
    select d.household_id, d.food_id, d.user_id, d.offset_days, d.expiry_date, n.id
    from new_digests n
    join due_new d on d.user_id = n.user_id and d.household_id = n.household_id
    on conflict on constraint notification_logs_dedup_key do nothing
    returning l.digest_id, l.food_id, l.expiry_date, l.offset_days
  ),

  -- c) Nouvelles tentatives du jour (3 envois au total), limitées aux aliments
  --    du digest toujours concernés. Le délai de 5 min impose d'attendre le
  --    passage suivant.
  retry_candidates as (
    select x.id
    from eligible e
    join public.notification_digests x
      on x.user_id = e.user_id
     and x.household_id = e.household_id
     and x.local_date = e.local_date
    where x.status = 'failed'
      and x.retryable
      and x.attempts < 3
      and x.claimed_at < now() - interval '5 minutes'
      and exists (
        select 1
        from public.notification_logs l
        join due d
          on d.food_id = l.food_id
         and d.user_id = l.user_id
         and d.expiry_date = l.expiry_date
         and d.offset_days = l.offset_days
        where l.digest_id = x.id
      )
    limit greatest(p_limit, 1)
  ),
  retried_digests as (
    update public.notification_digests as nd
    set status = 'pending',
        retryable = false,
        attempts = nd.attempts + 1,
        claimed_at = now()
    from retry_candidates rc
    where nd.id = rc.id
      and nd.status = 'failed'
      and nd.retryable
      and nd.attempts < 3
    returning nd.id, nd.user_id, nd.household_id, nd.local_date, nd.attempts
  ),
  retried_logs as (
    update public.notification_logs as l
    set status = 'pending'
    from retried_digests r
    join due d on d.user_id = r.user_id and d.household_id = r.household_id
    where l.digest_id = r.id
      and l.food_id = d.food_id
      and l.expiry_date = d.expiry_date
      and l.offset_days = d.offset_days
    returning l.digest_id, l.food_id, l.expiry_date, l.offset_days
  ),

  claimed as (
    select n.id, n.user_id, n.household_id, n.local_date, n.attempts from new_digests n
    union all
    select r.id, r.user_id, r.household_id, r.local_date, r.attempts from retried_digests r
  ),
  claimed_foods as (
    select nl.digest_id, nl.food_id, nl.expiry_date, nl.offset_days from new_logs nl
    union all
    select rl.digest_id, rl.food_id, rl.expiry_date, rl.offset_days from retried_logs rl
  )
  select c.id,
         c.user_id,
         c.household_id,
         h.name,
         (select count(*)::int from public.household_members m where m.user_id = c.user_id),
         c.local_date,
         c.attempts,
         jsonb_agg(
           jsonb_build_object(
             'name', f.name,
             'expiry_date', cf.expiry_date,
             'offset_days', cf.offset_days
           )
           order by cf.offset_days, f.name
         )
  from claimed c
  join public.households h on h.id = c.household_id
  join claimed_foods cf on cf.digest_id = c.id
  join public.foods f on f.id = cf.food_id
  group by c.id, c.user_id, c.household_id, h.name, c.local_date, c.attempts;
$$;

-- -----------------------------------------------------------------------------
-- 3. Enregistrer le résultat des envois (service_role uniquement)
--    p_results : [{"digest_id": uuid, "sent": bool, "retryable": bool, "error": text}, ...]
--    Digests et logs changent dans la même transaction. Seules les lignes
--    'pending' sont modifiées : un envoi réussi ne redevient jamais un échec.
-- -----------------------------------------------------------------------------
create function public.finish_notification_digests(p_results jsonb)
returns int
language sql
volatile
security definer
set search_path = ''
as $$
  with results as (
    select x.digest_id,
           coalesce(x.sent, false) as sent,
           coalesce(x.retryable, false) as retryable,
           left(x.error, 500) as error
    from jsonb_to_recordset(p_results)
      as x(digest_id uuid, sent boolean, retryable boolean, error text)
  ),
  finished as (
    update public.notification_digests as nd
    set status = case when r.sent then 'sent' else 'failed' end,
        retryable = r.retryable and not r.sent,
        error = case when r.sent then null else r.error end,
        sent_at = case when r.sent then now() end
    from results r
    where nd.id = r.digest_id
      and nd.status = 'pending'
    returning nd.id, nd.status, nd.error, nd.sent_at
  ),
  finished_logs as (
    update public.notification_logs as l
    set status = fi.status::public.notification_status,
        error = fi.error,
        sent_at = fi.sent_at
    from finished fi
    where l.digest_id = fi.id
      and l.status = 'pending'
  )
  select count(*)::int from finished;
$$;

revoke execute on function
  public.claim_due_notifications(timestamptz, int),
  public.finish_notification_digests(jsonb)
from public, anon, authenticated;

grant execute on function
  public.claim_due_notifications(timestamptz, int),
  public.finish_notification_digests(jsonb)
to service_role;

-- -----------------------------------------------------------------------------
-- 4. Nettoyage quotidien (remplace la version de 20261212000100)
-- -----------------------------------------------------------------------------
create or replace function private.cleanup_notifications()
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Envois réservés mais jamais confirmés (fonction interrompue) : clos en échec
  -- définitif. Choix « au plus une fois » : on ignore si le push est parti.
  update public.notification_digests
  set status = 'failed',
      retryable = false,
      error = coalesce(error, 'envoi interrompu')
  where status = 'pending'
    and claimed_at < now() - interval '1 hour';

  update public.notification_logs l
  set status = 'failed',
      error = coalesce(l.error, 'envoi interrompu')
  where l.status = 'pending'
    and l.created_at < now() - interval '1 hour'
    -- une nouvelle tentative en cours garde ses logs en attente
    and not exists (
      select 1 from public.notification_digests nd
      where nd.id = l.digest_id and nd.status = 'pending'
    );

  -- Appareils en échec répété (les 404/410 sont déjà supprimés à l'envoi).
  -- Un appareil encore utilisé se ré-enregistre à la prochaine ouverture de l'app.
  delete from public.notification_subscriptions
  where failure_count >= 5;

  -- Historique : 90 jours suffisent, l'anti-doublon ne porte que sur le jour même.
  delete from public.notification_logs
  where created_at < now() - interval '90 days';

  delete from public.notification_digests
  where created_at < now() - interval '90 days';

  -- Journal pg_cron (une ligne toutes les 15 min).
  delete from cron.job_run_details
  where end_time < now() - interval '7 days';
end;
$$;

revoke all on function private.cleanup_notifications() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Invitations : ouvertes à tous les membres du foyer
--    Les GRANT colonne de la migration initiale restent valables : le client ne
--    peut fournir que household_id, expires_at et max_uses (created_by vaut
--    toujours auth.uid()), et ne modifier que revoked_at.
-- -----------------------------------------------------------------------------
alter policy household_invitations_select on public.household_invitations
  using (public.is_household_member(household_id));

alter policy household_invitations_insert on public.household_invitations
  with check (
    public.is_household_member(household_id)
    and created_by = (select auth.uid())
  );

-- L'auteur doit encore être membre. `revoked_at is not null` rend la révocation
-- définitive : l'auteur ne peut pas réactiver un code révoqué par un owner.
alter policy household_invitations_update on public.household_invitations
  using (
    public.is_household_owner(household_id)
    or (created_by = (select auth.uid()) and public.is_household_member(household_id))
  )
  with check (
    revoked_at is not null
    and (
      public.is_household_owner(household_id)
      or (created_by = (select auth.uid()) and public.is_household_member(household_id))
    )
  );

alter policy household_invitations_delete on public.household_invitations
  using (
    public.is_household_owner(household_id)
    or (created_by = (select auth.uid()) and public.is_household_member(household_id))
  );

-- Tous les membres voient désormais les codes actifs : sans cela, une personne
-- retirée du foyer pourrait y revenir avec un code qu'elle connaît.
--   * départ volontaire : ses propres invitations sont révoquées ;
--   * retrait par quelqu'un d'autre : toutes les invitations actives le sont.
create function public.revoke_invitations_on_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.household_invitations i
  set revoked_at = now()
  where i.household_id = old.household_id
    and i.revoked_at is null
    and (i.created_by = old.user_id or auth.uid() is distinct from old.user_id)
    -- foyer en cours de suppression : ses invitations partent en cascade
    and exists (select 1 from public.households h where h.id = old.household_id);
  return old;
end;
$$;

revoke execute on function public.revoke_invitations_on_member_removed() from public, anon, authenticated;

create trigger household_members_after_delete_revoke_invitations
  after delete on public.household_members
  for each row execute function public.revoke_invitations_on_member_removed();
