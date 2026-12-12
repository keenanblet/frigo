-- =============================================================================
-- Frigo PWA - Planification des rappels de péremption (Web Push)
--
-- pg_cron appelle toutes les 15 min l'Edge Function `send-expiry-notifications`
-- via pg_net. L'URL du projet et le secret partagé sont lus dans Supabase Vault :
--
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<même valeur que le secret CRON_SECRET de la fonction>', 'cron_secret');
--
-- (à exécuter une fois dans l'éditeur SQL ; jamais dans une migration, pour ne
-- pas versionner de secret). Tant que ces secrets manquent, la tâche ne fait
-- rien et l'indique dans les journaux (WARNING).
--
-- Migration idempotente : rejouable sans doublon de tâches.
-- Aucune modification de la migration initiale n'a été nécessaire.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extensions
-- -----------------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

grant usage on schema cron to postgres;

-- -----------------------------------------------------------------------------
-- 2. Schéma privé (non exposé par l'API REST)
-- -----------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Appel de l'Edge Function
--    Renvoie l'id de la requête pg_net (réponse consultable dans net._http_response),
--    ou NULL si les secrets Vault ne sont pas configurés.
-- -----------------------------------------------------------------------------
create or replace function private.invoke_send_expiry_notifications()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select ds.decrypted_secret into v_url
  from vault.decrypted_secrets ds
  where ds.name = 'project_url';

  select ds.decrypted_secret into v_secret
  from vault.decrypted_secrets ds
  where ds.name = 'cron_secret';

  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise warning 'send-expiry-notifications : secrets Vault "project_url" et/ou "cron_secret" manquants, appel ignoré';
    return null;
  end if;

  select net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/send-expiry-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := jsonb_build_object('triggered_at', now()),
    timeout_milliseconds := 60000
  ) into v_request_id;

  return v_request_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Nettoyage quotidien
-- -----------------------------------------------------------------------------
create or replace function private.cleanup_notifications()
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Rappels réservés mais jamais confirmés (fonction interrompue) : on les
  -- clôt en échec. Choix « au plus une fois » : pas de nouvel envoi.
  update public.notification_logs
  set status = 'failed',
      error = coalesce(error, 'envoi interrompu')
  where status = 'pending'
    and created_at < now() - interval '1 hour';

  -- Appareils en échec répété (les 404/410 sont déjà supprimés à l'envoi).
  -- Un appareil encore utilisé se ré-enregistre à la prochaine ouverture de l'app.
  delete from public.notification_subscriptions
  where failure_count >= 5;

  -- Historique : 90 jours suffisent. L'anti-doublon n'en dépend plus : un rappel
  -- de plus de 90 jours porte sur une date de péremption déjà passée.
  delete from public.notification_logs
  where created_at < now() - interval '90 days';

  -- Journal pg_cron (une ligne toutes les 15 min).
  delete from cron.job_run_details
  where end_time < now() - interval '7 days';
end;
$$;

revoke all on function private.invoke_send_expiry_notifications() from public, anon, authenticated;
revoke all on function private.cleanup_notifications() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Planification (idempotente)
-- -----------------------------------------------------------------------------
do $$
declare
  v_job text;
begin
  foreach v_job in array array['send-expiry-notifications', 'cleanup-notifications'] loop
    if exists (select 1 from cron.job where jobname = v_job) then
      perform cron.unschedule(v_job);
    end if;
  end loop;
end;
$$;

-- Toutes les 15 min : la fonction SQL claim_due_notifications() ne retient que
-- les utilisateurs dont l'heure locale a dépassé l'heure choisie (rattrapage
-- automatique si un passage échoue).
select cron.schedule(
  'send-expiry-notifications',
  '*/15 * * * *',
  $cron$ select private.invoke_send_expiry_notifications(); $cron$
);

-- Tous les jours à 03:30 UTC.
select cron.schedule(
  'cleanup-notifications',
  '30 3 * * *',
  $cron$ select private.cleanup_notifications(); $cron$
);

-- -----------------------------------------------------------------------------
-- Supervision (à lancer à la main) :
--   select * from cron.job_run_details order by start_time desc limit 20;
--   select id, status_code, content, created from net._http_response order by created desc limit 20;
--   select status, count(*) from public.notification_logs group by status;
-- Déclencher un envoi immédiat :
--   select private.invoke_send_expiry_notifications();
-- -----------------------------------------------------------------------------
