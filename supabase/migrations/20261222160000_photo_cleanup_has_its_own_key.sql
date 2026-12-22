-- The nightly photo cleanup stops depending on Supabase's old project keys.
--
-- The job proved itself with the old anon key, written into the job. Supabase
-- is retiring that key together with the old server key, and once it is off the
-- cleanup would be refused and photos kept past the promised 14 days.
--
-- Now the job sends a secret of its own. It is made here, inside the database,
-- kept in Vault, and never shown to anyone. The edge function asks the database
-- whether the secret it was sent is the right one.
--
-- APPLY WITH the matching purge-expired-uploads function, deployed straight
-- after with verify_jwt off. Between the two the old function refuses the job,
-- which only matters at 09:00 UTC.
--
-- To undo: deploy the function's previous version with verify_jwt on, and put
-- the anon key back in the job's Authorization header.

set lock_timeout = '3s';

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'photo_cleanup_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'photo_cleanup_key',
      'Sent by the purge-expired-uploads job, checked by is_photo_cleanup_key'
    );
  end if;
end;
$$;

create or replace function public.is_photo_cleanup_key(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.decrypted_secret = p_key from vault.decrypted_secrets s where s.name = 'photo_cleanup_key'),
    false
  );
$$;

revoke execute on function public.is_photo_cleanup_key(text) from public, anon, authenticated;
grant execute on function public.is_photo_cleanup_key(text) to service_role;

-- Same name, so this replaces the job that is there.
select cron.schedule(
  'purge-expired-uploads',
  '0 9 * * *',
  $job$
  select net.http_post(
    url := 'https://mmzbgmquhfdfqaootrvh.supabase.co/functions/v1/purge-expired-uploads',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cleanup-key', (select decrypted_secret from vault.decrypted_secrets where name = 'photo_cleanup_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);
