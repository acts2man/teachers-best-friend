-- Only the current app may use the server key.
--
-- Every deploy Netlify ever made stays reachable at its own address, with the
-- server's database key in it, running the code of its day. From here on the
-- database answers that key only when the request says it comes from a current
-- release (lib/app-release.ts).
--
-- APPLY ONLY AFTER the app and the purge-expired-uploads function that send
-- x-app-release are both live: this refuses anything that does not.
--
-- It covers the data API (tables and functions). File storage and account
-- administration are separate services that this setting does not reach.
--
-- To undo at once:
--   alter role authenticator reset pgrst.db_pre_request;
--   notify pgrst, 'reload config';
-- That lets every old copy read the admin views again as well.

set lock_timeout = '3s';

-- Runs before every data API request, as the caller. Signed-in teachers and
-- visitors pass straight through: only the server key is asked.
create or replace function public.require_current_app_release()
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  minimum constant int := 1;
  sent text;
begin
  if current_user <> 'service_role' then return; end if;
  sent := nullif(current_setting('request.headers', true), '')::json ->> 'x-app-release';
  if sent ~ '^[0-9]{1,6}$' and sent::int >= minimum then return; end if;
  raise exception 'OLD_APP_COPY' using
    errcode = '42501',
    hint = 'This copy of the app is out of date. Use the live address.';
end;
$$;

revoke execute on function public.require_current_app_release() from public;
grant execute on function public.require_current_app_release() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.require_current_app_release';

-- Reading the admin views was taken from the server role by hand on 22 Dec 2026
-- while old copies could still ask for them. Given back now that they cannot.
grant select on public.admin_accounts, public.admin_platform_stats, public.admin_daily_usage,
  public.admin_tickets, public.admin_cost_breakdown, public.admin_model_costs,
  public.admin_reteaching, public.admin_standards_coverage, public.admin_audit_log to service_role;

notify pgrst, 'reload config';
