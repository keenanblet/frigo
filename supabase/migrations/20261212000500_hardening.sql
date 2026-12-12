-- =============================================================================
-- Frigo PWA - Durcissement (sécurité, concurrence, quantités)
--
--   1. Horodatages réels dans les transactions concurrentes.
--   2. Départs / rétrogradations simultanés : jamais de foyer sans owner.
--   3. Foyer actif privé : table user_state (remplace profiles.last_household_id).
--   4. Rattrapage des comptes créés avant les migrations.
--   5. Quantités arrondies à 2 décimales, comme les colonnes numeric(10, 2).
--   6. Abonnements push : services connus uniquement, 10 appareils au maximum.
--   7. Realtime : seules les tables écoutées par le client sont publiées.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Horodatages
--    now() est figé au début de la transaction : une écriture qui a attendu un
--    verrou paraissait plus ancienne que celle qu'elle suit. « Annuler » visait
--    alors la mauvaise consommation et les clients ignoraient la dernière version.
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

alter table public.food_consumptions
  alter column occurred_at set default clock_timestamp();

-- -----------------------------------------------------------------------------
-- 2. Dernier owner : départs et rétrogradations sérialisés par un verrou sur le foyer
-- -----------------------------------------------------------------------------
create or replace function public.prevent_last_owner_demotion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner' and new.role <> 'owner' then
    perform 1 from public.households h where h.id = old.household_id for update;

    if not exists (
      select 1
      from public.household_members m
      where m.household_id = old.household_id
        and m.role = 'owner'
        and m.user_id <> old.user_id
    ) then
      raise exception 'last_owner_cannot_be_demoted' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.handle_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next uuid;
begin
  perform 1 from public.households h where h.id = old.household_id for update;
  -- Suppression en cascade du foyer lui-même : rien à faire
  if not found then
    return old;
  end if;

  if not exists (select 1 from public.household_members m where m.household_id = old.household_id) then
    delete from public.households h where h.id = old.household_id;
    return old;
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = old.household_id and m.role = 'owner'
  ) then
    -- SKIP LOCKED : un membre verrouillé est en train de partir et attend notre
    -- verrou sur le foyer ; l'attendre créerait un interblocage. Son propre
    -- passage ici désignera l'owner suivant ou supprimera le foyer vide.
    select m.user_id into v_next
    from public.household_members m
    where m.household_id = old.household_id
    order by m.joined_at, m.user_id
    limit 1
    for no key update skip locked;

    update public.household_members m
    set role = 'owner'
    where m.household_id = old.household_id
      and m.user_id = v_next;
  end if;

  return old;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Foyer actif : table privée
--    profiles est lisible par les co-membres : last_household_id leur révélait
--    l'identifiant d'un autre foyer. La clé étrangère composite garantit qu'on ne
--    mémorise qu'un foyer dont on est membre, et l'efface quand on le quitte.
-- -----------------------------------------------------------------------------
create table public.user_state (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  last_household_id  uuid,
  updated_at         timestamptz not null default now(),
  constraint user_state_membership_fk foreign key (last_household_id, user_id)
    references public.household_members (household_id, user_id)
    on delete set null (last_household_id)
);

create index user_state_membership_idx on public.user_state (last_household_id, user_id);

create trigger user_state_set_updated_at before update on public.user_state
  for each row execute function public.set_updated_at();

alter table public.user_state enable row level security;

create policy user_state_select on public.user_state
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_state_update on public.user_state
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on table public.user_state from anon, authenticated;
grant select on table public.user_state to authenticated;
grant update (last_household_id) on table public.user_state to authenticated;

-- Une ligne par profil, créée en même temps que lui
create function public.handle_new_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_state (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_profile() from public, anon, authenticated;

create trigger profiles_after_insert
  after insert on public.profiles
  for each row execute function public.handle_new_profile();

-- Reprise des valeurs existantes (ignorées si l'utilisateur a quitté ce foyer)
insert into public.user_state (user_id, last_household_id)
select p.id, m.household_id
from public.profiles p
left join public.household_members m
  on m.user_id = p.id and m.household_id = p.last_household_id
on conflict (user_id) do nothing;

create or replace function public.create_household(
  p_name text,
  p_timezone text default null
)
returns public.households
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_household public.households;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select coalesce(p_timezone, p.timezone, 'Europe/Paris') into v_tz
  from public.profiles p
  where p.id = v_uid;

  insert into public.households (name, timezone, created_by)
  values (btrim(p_name), coalesce(v_tz, 'Europe/Paris'), v_uid)
  returning * into v_household;

  update public.user_state us
  set last_household_id = v_household.id
  where us.user_id = v_uid;

  return v_household;
end;
$$;

create or replace function public.join_household_by_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_inv public.household_invitations;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));

  -- Foyer verrouillé AVANT l'invitation : même ordre qu'au départ d'un membre
  -- (foyer, puis révocation des invitations), donc pas d'interblocage.
  perform 1
  from public.households h
  where h.id = (select i.household_id from public.household_invitations i where i.code = v_code)
  for key share;

  select i.* into v_inv
  from public.household_invitations i
  where i.code = v_code
  for update;

  if not found
     or v_inv.revoked_at is not null
     or v_inv.expires_at <= now()
     or (v_inv.max_uses is not null and v_inv.use_count >= v_inv.max_uses) then
    raise exception 'invalid_or_expired_invitation' using errcode = 'P0002';
  end if;

  -- Déjà membre : idempotent, ne consomme pas d'utilisation
  if exists (
    select 1 from public.household_members m
    where m.household_id = v_inv.household_id and m.user_id = v_uid
  ) then
    return v_inv.household_id;
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (v_inv.household_id, v_uid, 'member');

  update public.household_invitations i
  set use_count = i.use_count + 1
  where i.id = v_inv.id;

  update public.user_state us
  set last_household_id = v_inv.household_id
  where us.user_id = v_uid;

  return v_inv.household_id;
end;
$$;

alter table public.profiles drop column last_household_id;

-- -----------------------------------------------------------------------------
-- 4. Comptes créés avant les migrations : le trigger d'inscription ne les a pas
--    vus, et sans profil ils ne peuvent ni créer ni rejoindre un foyer. Rejouable.
-- -----------------------------------------------------------------------------
insert into public.profiles (id, display_name)
select u.id,
       left(coalesce(
         nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
         nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
         split_part(coalesce(u.email, ''), '@', 1)
       ), 80)
from auth.users u
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 5. Quantités : arrondies AVANT les contrôles. Sinon consommer 0,996 sur 1
--    échouait, et 0,004 était historisé à 0,00 sans rien décompter.
--
--    On modifie la définition en place au lieu de la recopier : quelle que soit
--    la migration qui a redéfini ces fonctions en dernier, rien d'autre ne change.
--    Les droits d'exécution sont conservés par CREATE OR REPLACE.
-- -----------------------------------------------------------------------------
do $$
declare
  v_patch record;
  v_fn record;
  v_def text;
  v_count int;
begin
  for v_patch in
    select * from (values
      ('consume_food',
       'if p_quantity is not null and p_quantity <= 0 then',
       'p_quantity := round(p_quantity, 2);' || chr(10) || '  if p_quantity is not null and p_quantity <= 0 then'),
      ('create_prepared_meal',
       'v_qty := nullif(v_item ->> ''quantity'', '''')::numeric;',
       'v_qty := round(nullif(v_item ->> ''quantity'', '''')::numeric, 2);')
    ) as t(fn, old_text, new_text)
  loop
    v_count := 0;
    for v_fn in
      select p.oid
      from pg_catalog.pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = v_patch.fn
    loop
      v_def := pg_catalog.pg_get_functiondef(v_fn.oid);
      if strpos(v_def, v_patch.new_text) > 0 then
        v_count := v_count + 1; -- déjà arrondi
      elsif strpos(v_def, v_patch.old_text) > 0 then
        execute replace(v_def, v_patch.old_text, v_patch.new_text);
        v_count := v_count + 1;
      end if;
    end loop;
    -- Échec explicite plutôt qu'un correctif silencieusement absent
    if v_count = 0 then
      raise exception 'hardening : arrondi des quantités non appliqué à %', v_patch.fn;
    end if;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Abonnements push
--    L'Edge Function appelle l'URL enregistrée : sans liste blanche, un utilisateur
--    pouvait lui faire appeler n'importe quel serveur. Même liste dans
--    supabase/functions/send-expiry-notifications/index.ts (ALLOWED_PUSH_HOSTS).
--    Le « / » final exclut les ports, les identifiants et les suffixes trompeurs.
-- -----------------------------------------------------------------------------
delete from public.notification_subscriptions
where endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/';

alter table public.notification_subscriptions
  add constraint notification_subscriptions_endpoint_host check (
    endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
  );

create or replace function public.register_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_devices constant int := 10;
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Sérialise les enregistrements d'un même utilisateur : plafond exact
  perform 1 from public.profiles p where p.id = v_uid for no key update;

  insert into public.notification_subscriptions as s (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, p_user_agent)
  on conflict on constraint notification_subscriptions_endpoint_key do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        failure_count = 0,
        last_seen_at = now()
  returning s.id into v_id;

  -- Au-delà du plafond, les appareils inutilisés depuis le plus longtemps partent
  delete from public.notification_subscriptions d
  where d.id in (
    select s.id
    from public.notification_subscriptions s
    where s.user_id = v_uid and s.id <> v_id
    order by s.last_seen_at desc, s.id
    offset c_max_devices - 1
  );

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Realtime
--    La RLS ne s'applique pas aux DELETE : leur clé primaire est diffusée à tout
--    abonné. Pour household_members, c'était le couple (foyer, utilisateur).
--    Ne pas passer ces tables en REPLICA IDENTITY FULL : un tiers pourrait alors
--    filtrer les DELETE sur n'importe quelle colonne et en déduire des valeurs.
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  for v_table in
    select t.tablename
    from pg_catalog.pg_publication_tables t
    where t.pubname = 'supabase_realtime'
      and t.schemaname = 'public'
      and t.tablename in ('household_members', 'prepared_meals', 'food_consumptions', 'food_categories')
  loop
    execute format('alter publication supabase_realtime drop table public.%I', v_table);
  end loop;
end;
$$;
