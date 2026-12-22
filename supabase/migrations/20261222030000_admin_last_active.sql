-- "Last seen" and "active this week" on the admin pages read the last SIGN-IN.
--
-- profiles.last_seen_at has never been written, so both views fell back to
-- auth.users.last_sign_in_at, and sign-ins do not expire: a teacher who stays
-- signed in and uses the app daily looked idle for months. On 22 Dec 2026 one
-- account read "last seen 13 Oct" with a scan on 25 Nov and its session renewed
-- on 17 Dec, and the dashboard counted 1 active teacher this week instead of 2.
--
-- Now: the latest of last_seen_at, sign-in, a session renewal (the app was
-- open), or a scan. Patched in place (R9): each view's own text is read back
-- and the expression must be found exactly as often as expected.
set lock_timeout = '5s';

do $migration$
declare
  old_frag constant text := 'COALESCE(p.last_seen_at, u.last_sign_in_at)';
  new_frag constant text := 'GREATEST(p.last_seen_at, u.last_sign_in_at,'
    || ' (SELECT max(GREATEST(se.refreshed_at AT TIME ZONE ''UTC'', se.created_at)) FROM auth.sessions se WHERE se.user_id = u.id),'
    || ' (SELECT max(ls.created_at) FROM public.scans ls WHERE ls.teacher_id = u.id))';
  v record;
  def text;
  hits int;
begin
  for v in select * from (values ('admin_accounts', 1), ('admin_platform_stats', 2)) as x(name, expected) loop
    def := pg_get_viewdef(format('public.%I', v.name)::regclass);
    hits := (length(def) - length(replace(def, old_frag, ''))) / length(old_frag);
    if hits <> v.expected then
      raise exception '%: expected the last-seen expression % time(s), found %', v.name, v.expected, hits;
    end if;
    -- Same owner, same grants (service role only); the option is restated
    -- because replacing a view resets it.
    execute format('create or replace view public.%I with (security_invoker = off) as %s', v.name, replace(def, old_frag, new_frag));
  end loop;
end
$migration$;
