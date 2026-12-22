-- Found by the December 2026 readiness audit, each proven on a scratch database
-- rebuilt from these migrations (scripts/db/isolation-checks.sql, run by CI):
--
-- 1. A teacher's own login could write rows into ANOTHER teacher's classroom.
--    The row rules check that teacher_id is the writer's, not that the test or
--    the student the row hangs from is, and get_workspace_json reads a test's
--    questions and scores by test. Needs the other row's random id, which
--    nothing hands out, but nothing should rest on that. The app saves
--    classrooms only through sync_workspace with the service role, so the direct
--    door is closed rather than guarded.
-- 2. teacher_uploads_reuse_live_row runs before the row rules do, so anyone who
--    had the same file could renew another teacher's 14 days.
-- 3. Admin "Reset this account's data" always failed: it deleted from
--    storage.objects, which Supabase refuses. The app now removes the files
--    through the Storage API first; this removes the rows, including the two
--    tables it never covered (teacher_uploads, class_scan_sessions).
-- 4. Account deletion kept each page's SHA-256 on the unlinked scan row
--    (charge_keys), though the same function deletes page_charges because such
--    a hash is derived from a child's page.
-- 5. A file with no live upload row was never purged: the purge reads rows.
set lock_timeout = '5s';

---------------------------------------------------------------- 1. direct writes
-- What stays for `authenticated`: SELECT as before, plus the three writes the
-- app makes with a teacher's own login -- add and delete an upload row, and
-- record an app event. Support messages go through open_/reply_support_ticket.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
grant insert, delete on public.teacher_uploads to authenticated;
grant insert on public.app_events to authenticated;

---------------------------------------------------------------- 2. upload reuse
do $$
declare
  v_def text := pg_get_functiondef('public.teacher_uploads_reuse_live_row()'::regprocedure);
  v_old text := E'\n  if existing is null then';
  v_n int := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
begin
  if v_n <> 1 then raise exception 'teacher_uploads_reuse_live_row: expected 1 match, found %', v_n; end if;
  -- Someone else's row: leave it alone and let the row rule refuse the insert.
  execute replace(v_def, v_old,
    E'\n  if auth.uid() is not null and auth.uid() is distinct from new.owner_id then\n    return new;\n  end if;' || v_old);
end $$;

---------------------------------------------------------------- 3. account reset
do $$
declare
  v_def text := pg_get_functiondef('public.reset_teacher_data(uuid,boolean)'::regprocedure);
  v_from int := position('  -- storage objects first, then their rows' in v_def);
  v_mark text := '  delete from public.uploads where teacher_id = p_teacher;';
  v_to int := position(v_mark in v_def);
begin
  if v_from = 0 or v_to <= v_from then raise exception 'reset_teacher_data: storage block not found'; end if;
  execute left(v_def, v_from - 1)
    || E'  -- The files are already gone: the caller removes them through the Storage\n'
    || E'  -- API, the only way that works (purgeTeacherDocuments). Rows only here.\n'
    || E'  delete from public.teacher_uploads where owner_id = p_teacher;\n'
    || E'  get diagnostics v_files = row_count;\n'
    || E'  delete from public.class_scan_sessions where teacher_id = p_teacher;\n'
    || substr(v_def, v_to);
end $$;

---------------------------------------------------------------- 4. account deletion
do $$
declare
  v_def text := pg_get_functiondef('public.delete_teacher_account(uuid,uuid)'::regprocedure);
  v_old text := 'set params = null, result = null, error = null, teacher_id = null';
  v_n int := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
begin
  if v_n <> 1 then raise exception 'delete_teacher_account: expected 1 match, found %', v_n; end if;
  execute replace(v_def, v_old, v_old || E',\n         charge_keys = null, reuse_fingerprint = null');
end $$;

---------------------------------------------------------------- 5. files with no row
-- Files past the 14 days that no live upload row names. The purge edge function
-- removes them. Same window as the rows, never shorter: a file whose row is
-- still live (a renewed upload included) is never listed.
create or replace function public.expired_documents_without_row(p_limit integer default 200)
returns table(object_path text)
language sql
stable
security definer
set search_path to ''
as $function$
  select o.name
    from storage.objects o
   where o.bucket_id = 'teacher-documents'
     and o.created_at < now() - interval '14 days'
     and not exists (select 1 from public.teacher_uploads u where u.object_path = o.name and u.purged_at is null)
     and not exists (select 1 from public.uploads u where u.object_path = o.name and u.purged_at is null)
   order by o.created_at
   limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$function$;
revoke all on function public.expired_documents_without_row(integer) from public, anon, authenticated;
grant execute on function public.expired_documents_without_row(integer) to service_role;
