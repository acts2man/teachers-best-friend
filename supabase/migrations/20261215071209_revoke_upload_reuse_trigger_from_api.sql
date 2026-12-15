-- teacher_uploads_reuse_live_row() is a trigger function (BEFORE INSERT on
-- teacher_uploads, 20261026120000). Postgres calls it itself; nothing needs to
-- call it by name. Being SECURITY DEFINER and executable by anon and
-- authenticated, the Supabase security advisor flags it as reachable through
-- /rest/v1/rpc. Postgres refuses to run a trigger function outside a trigger,
-- so the route does nothing today, but it should not be open at all.
-- Trigger functions still fire after EXECUTE is revoked (EXECUTE is checked
-- when the trigger is created, not when it fires), so this costs nothing --
-- same as 20260919195334_revoke_trigger_function_from_api.sql.
set lock_timeout = '5s';
revoke execute on function public.teacher_uploads_reuse_live_row() from public, anon, authenticated;
