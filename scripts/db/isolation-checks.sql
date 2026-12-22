-- One teacher against another, on a database rebuilt from the migrations, with
-- production's own grants, row rules and triggers. Run by
-- rebuild-from-migrations.sh (CI job `migrations`). Made-up teachers only;
-- everything is rolled back. Any failure raises and stops the job.
begin;
-- Not UTC, so a time read in the wrong zone shows.
set local time zone 'America/Los_Angeles';
-- The storage pieces production has and the stand-ins leave out: the API roles
-- can reach the table (row rules decide), and SQL may not delete a file.
grant select, insert, update, delete on storage.objects to anon, authenticated;
create trigger protect_objects_delete before delete on storage.objects
  for each statement execute function storage.protect_delete();

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'attacker@example.invalid', '{"is_admin":true,"is_app_manager":true,"plan":"beta"}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'victim@example.invalid', '{}'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'admin@example.invalid', '{}');
update public.profiles set is_admin = true where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

create function pg_temp.classroom(p text) returns jsonb language sql as $$ select jsonb_build_object(
  'classes', jsonb_build_array(jsonb_build_object('id', p||'c', 'name', 'Class', 'grade', 4, 'framework', 'Common Core')),
  'students', jsonb_build_array(jsonb_build_object('id', p||'s', 'classId', p||'c', 'name', 'Pupil '||p, 'evidence',
    jsonb_build_array(jsonb_build_object('id', p||'e', 'standard', 'X.1', 'score', 50, 'date', '2026-12-01', 'source', 'check')))),
  'assessments', jsonb_build_array(jsonb_build_object('id', p||'t', 'classId', p||'c', 'title', 'Quiz', 'subject', 'ELA', 'grade', 4,
    'createdAt', '2026-11-02T12:00:00Z', 'status', 'Ready', 'rubric', jsonb_build_array(jsonb_build_object('id', p||'d', 'name', 'Trait')),
    'questions', jsonb_build_array(jsonb_build_object('id', p||'q', 'number', 1, 'text', 'Q', 'answer', 'k')),
    'responses', jsonb_build_array(
      jsonb_build_object('id', p||'r', 'studentId', p||'s', 'questionId', p||'q', 'answer', 'ans', 'correct', true),
      jsonb_build_object('id', p||'w', 'studentId', p||'s', 'questionId', p||'d', 'rubricScore', 2)))),
  'lessons', jsonb_build_array(jsonb_build_object('id', p||'l', 'classId', p||'c', 'title', 'L')),
  'resources', jsonb_build_array(jsonb_build_object('id', p||'x', 'title', 'R')),
  'groups', jsonb_build_array(jsonb_build_object('id', p||'g', 'classId', p||'c', 'name', 'G', 'studentIds', jsonb_build_array(p||'s'))),
  'customStandards', jsonb_build_array(jsonb_build_object('code', 'X.1', 'framework', 'Custom', 'subject', 'ELA', 'grade', 4)),
  'settings', '{}'::jsonb, 'activeClassId', p||'c') $$;

do $$
declare t uuid; u uuid;
begin
  foreach t in array array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']::uuid[] loop
    perform public.sync_workspace(t, pg_temp.classroom(left(t::text, 1)));
    u := gen_random_uuid();
    insert into public.teacher_uploads (id, owner_id, name, object_path, mime, size, content_sha256) values (u, t, 'p.jpg', t || '/' || u, 'image/jpeg', 10, 'hash-' || t);
    insert into public.uploads (teacher_id, object_path, original_name, mime, size_bytes) values (t, t || '/old', 'o', 'image/jpeg', 10);
    insert into public.class_scan_sessions (teacher_id, assessment_id, state) values (t, 't', '{"students":["Pupil"]}');
    insert into public.page_charges (teacher_id, content_sha256, pages, mode) values (t, 'hash-' || t, 1, 'class_scan');
    insert into public.scans (teacher_id, status, stage, charge_keys, reuse_fingerprint, params, result) values (t, 'complete', 'class_scan', array['hash-' || t], 'fp', '{"a":1}', '{"b":1}');
    insert into public.support_tickets (teacher_id, subject, body) values (t, 's', 'b');
    insert into public.support_messages (ticket_id, teacher_id, author, body) select id, t, 'teacher', 'm' from public.support_tickets where teacher_id = t;
    insert into storage.objects (bucket_id, name) values ('teacher-documents', t || '/' || u);
  end loop;
end $$;

-- Signing up with "make me an admin" in the form data gives nothing.
do $$ begin
  if exists (select 1 from public.profiles where id::text like 'aaaa%' and (is_admin or is_app_manager))
     or exists (select 1 from public.subscriptions where teacher_id::text like 'aaaa%' and plan_id <> 'free')
  then raise exception 'sign-up data escalated an account'; end if;
end $$;

-- Every table and view: how many of someone else's rows can be read, changed or
-- removed, signed out and as the other teacher. Expected everywhere: none.
create function pg_temp.sweep() returns int language plpgsql as $$
declare
  a constant text := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  -- Shared by design: price list and the common standards library.
  shared constant text[] := array['plans', 'demo_templates', 'model_pricing', 'reteaching_library'];
  r text; op text; t record; own text; col text; cond text; n int; tried int := 0;
begin
  foreach r in array array['anon', 'authenticated'] loop
    for t in select c.oid, c.relname::text as name from pg_class c
              where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm') order by 2 loop
      select attname into own from pg_attribute
       where attrelid = t.oid and not attisdropped and attname in ('teacher_id', 'owner_id', 'user_id')
       order by attname = 'teacher_id' desc limit 1;
      if t.name = 'profiles' then own := 'id'; end if;
      select attname into col from pg_attribute where attrelid = t.oid and attnum > 0 and not attisdropped order by attnum desc limit 1;
      cond := case when own is null then 'true' else format('%I is distinct from %L', own, a) end;
      if t.name = 'standards' then cond := cond || ' and teacher_id is not null'; end if;
      foreach op in array array['select', 'update', 'delete'] loop
        n := 0; tried := tried + 1;
        begin
          perform set_config('request.jwt.claim.sub', case r when 'anon' then '' else a end, true);
          execute 'set local role ' || r;
          if op = 'select' then execute format('select count(*) from public.%I where %s', t.name, cond) into n;
          elsif op = 'update' then execute format('update public.%I set %I = %I where %s', t.name, col, col, cond); get diagnostics n = row_count;
          else execute format('delete from public.%I where %s', t.name, cond); get diagnostics n = row_count; end if;
          -- Undo whatever got through, keeping the count.
          raise exception using errcode = 'P0999', message = n::text;
        exception
          when sqlstate 'P0999' then n := sqlerrm::int;
          when insufficient_privilege or object_not_in_prerequisite_state then n := 0;
        end;
        reset role;
        if n > 0 and not (op = 'select' and t.name = any (shared)) then
          raise exception '% can % % row(s) of % that are not theirs', r, op, n, t.name;
        end if;
      end loop;
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  return tried;
end $$;

-- One statement as a role. Expected: refused for lack of permission.
create function pg_temp.refused(what text, r text, uid text, q text) returns text language plpgsql as $$
declare ok boolean := false; c int;
begin
  begin
    perform set_config('request.jwt.claim.sub', uid, true);
    execute 'set local role ' || r;
    execute q; get diagnostics c = row_count;
    raise exception using errcode = 'P0999', message = c::text;
  exception
    when sqlstate 'P0999' then ok := false;
    when insufficient_privilege or no_data_found then ok := true;
  end;
  if not ok then raise exception 'NOT refused: %', what; end if;
  return what;
end $$;
\set A '''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'''
\set B '''bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'''
select 'Isolation sweep: ' || pg_temp.sweep() || ' attempts across every table, none reached another teacher''s row.';

create temp table v as select
  (select id from public.assessments where teacher_id = :B) as test,
  (select id from public.students where teacher_id = :B) as student,
  (select id from public.assessment_questions where teacher_id = :B) as question,
  (select id from public.support_tickets where teacher_id = :B) as ticket,
  (select id from public.student_groups where teacher_id = :A) as own_group;

-- The attacker's own teacher_id on a row that hangs from the victim's ids.
select count(pg_temp.refused(what, 'authenticated', :A, q)) || ' cross-classroom writes, all refused.' from v, lateral (values
  ('question into the victim''s test', format('insert into public.assessment_questions (assessment_id, teacher_id, legacy_id, text) values (%L, %L, ''z'', ''INJECTED'')', test, :A)),
  ('evidence onto the victim''s student', format('insert into public.student_evidence (teacher_id, student_id, legacy_id, score) values (%L, %L, ''z'', 100)', :A, student)),
  ('answer onto the victim''s student', format('insert into public.student_responses (teacher_id, assessment_id, question_id, student_id, legacy_id, answer) values (%L, %L, %L, %L, ''z'', ''INJECTED'')', :A, test, question, student)),
  ('writing score onto the victim''s student', format('insert into public.student_writing_scores (teacher_id, assessment_id, student_id, dimension_id, legacy_id, score) values (%L, %L, %L, ''z'', ''z'', 4)', :A, test, student)),
  ('victim''s student into own group', format('insert into public.student_group_members (group_id, student_id, teacher_id) values (%L, %L, %L)', own_group, student, :A)),
  ('message on the victim''s ticket', format('insert into public.support_messages (ticket_id, teacher_id, author, body) values (%L, %L, ''teacher'', ''spoof'')', ticket, :A)),
  ('reply to the victim''s ticket', format('select public.reply_support_ticket(%L, ''spoof'')', ticket)),
  ('own plan', format('insert into public.subscriptions (teacher_id, plan_id) values (%L, ''beta'')', :A)),
  ('own admin flag', format('update public.profiles set is_admin = true where id = %L', :A)),
  ('file into the victim''s folder', format('insert into storage.objects (bucket_id, name) values (''teacher-documents'', %L)', :B || '/x')),
  ('own file moved into the victim''s folder', format('update storage.objects set name = %L where name like %L', :B || '/y', :A || '/%')),
  ('file into the grading test bucket', format('insert into storage.objects (bucket_id, name) values (''regression-fixtures'', %L)', :A || '/x')),
  -- Same bytes as the victim's page: must not renew the victim's 14 days.
  ('upload row in the victim''s name', format('insert into public.teacher_uploads (id, owner_id, name, object_path, mime, size, content_sha256) select g, %L, ''x'', %L || ''/'' || g, ''image/jpeg'', 1, %L from (select gen_random_uuid() g) z', :B, :B, 'hash-' || :B))
) as x(what, q);

-- The files of another teacher cannot be listed.
do $$ declare n int; begin
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
  set local role authenticated;
  select count(*) into n from storage.objects where name not like 'aaaaaaaa%';
  reset role;
  if n <> 0 then raise exception 'a teacher can list % file(s) that are not theirs', n; end if;
end $$;

-- Every privileged function is closed to teachers, so a new one that forgets
-- its REVOKE fails here. The five a teacher is meant to call act only on them.
do $$ declare f text; begin
  select string_agg(p.oid::regprocedure::text, ', ') into f from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind = 'f'
     and p.proname <> all (array['my_scan_quota', 'i_am_regression_admin', 'can_open_support_ticket', 'open_support_ticket', 'reply_support_ticket'])
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'));
  if f is not null then raise exception 'privileged functions a browser can call: %', f; end if;
end $$;

-- The server can use every table and function, and a table made tomorrow opens
-- to the server and not to the browser.
do $$ declare f text; begin
  select string_agg(x, ', ') into f from (
    select relname::text x from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v')
       and not (has_table_privilege('service_role', oid, 'select') and has_table_privilege('service_role', oid, 'insert')
                and has_table_privilege('service_role', oid, 'update') and has_table_privilege('service_role', oid, 'delete'))
    union all select oid::regprocedure::text from pg_proc where pronamespace = 'public'::regnamespace and not has_function_privilege('service_role', oid, 'execute')
    union all select relname::text from pg_class where relnamespace = 'public'::regnamespace and case when relkind = 'S' then not has_sequence_privilege('service_role', oid, 'usage') else false end) y;
  if f is not null then raise exception 'the server cannot use: %', f; end if;
  create table public.made_tomorrow (id int);
  if has_table_privilege('authenticated', 'public.made_tomorrow', 'select, insert, update, delete') or has_table_privilege('anon', 'public.made_tomorrow', 'select, insert, update, delete')
     or not has_table_privilege('service_role', 'public.made_tomorrow', 'insert') then
    raise exception 'a new table is not closed to the browser and open to the server';
  end if;
end $$;
select 'The server can use everything; a new table starts closed to the browser.';

-- Refusing everything would pass every check above: a teacher must be able to
-- read each kind of row that is theirs, and call their own functions.
do $$ declare t text; n int; a text := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; begin
  perform set_config('request.jwt.claim.sub', a, true);
  set local role authenticated;
  foreach t in array array['classes', 'students', 'student_evidence', 'assessments', 'assessment_questions', 'student_responses',
    'student_writing_scores', 'student_groups', 'student_group_members', 'lessons', 'resources', 'scans', 'page_charges', 'subscriptions',
    'support_tickets', 'support_messages', 'class_scan_sessions', 'uploads'] loop
    execute format('select count(*) from public.%I where teacher_id = %L', t, a) into n;
    if n = 0 then raise exception 'a teacher cannot read their own %', t; end if;
  end loop;
  select count(*) into n from public.profiles where id = a::uuid; if n <> 1 then raise exception 'own profile'; end if;
  select count(*) into n from public.teacher_uploads where owner_id = a::uuid; if n = 0 then raise exception 'own uploads'; end if;
  perform 1 from public.plans; perform 1 from public.standards; perform 1 from public.reteaching_library;
  perform 1 from public.regression_runs; perform 1 from public.regression_run_cases; perform 1 from public.assessment_standards; perform 1 from public.teacher_workspaces;
  select count(*) into n from public.my_scan_quota(); if n <> 1 then raise exception 'own quota'; end if;
  perform public.can_open_support_ticket(); perform public.i_am_regression_admin();
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
select 'A teacher can read every kind of row that is theirs.';

-- "Last seen" is when the teacher last used the app, not last typed a password.
do $$ declare b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; seen timestamptz; d7 int; begin
  update auth.users set last_sign_in_at = now() - interval '90 days';
  update public.scans set created_at = now() - interval '80 days';
  insert into auth.sessions (id, user_id, created_at, refreshed_at) values (gen_random_uuid(), b, now() - interval '90 days', (now() - interval '2 days') at time zone 'UTC');
  select last_seen_at into seen from public.admin_accounts where teacher_id = b;
  if seen is distinct from now() - interval '2 days' then raise exception 'last seen reads %', seen; end if;
  select teachers_active_7d into d7 from public.admin_platform_stats;
  if d7 <> 1 then raise exception 'active this week reads %', d7; end if;
  -- A scan counts as use too.
  update public.scans set created_at = now() - interval '1 day' where teacher_id = b;
  select last_seen_at into seen from public.admin_accounts where teacher_id = b;
  if seen is distinct from now() - interval '1 day' then raise exception 'last seen ignores a scan: %', seen; end if;
end $$;
select 'Admin "last seen" and "active this week" follow use of the app.';

-- The server stores and records an upload, so its page count is the server's own.
-- A teacher's login can add neither the row nor the file, nor replace a file,
-- even if a later migration grants the insert again.
do $$ begin
  if has_table_privilege('authenticated', 'public.teacher_uploads', 'insert') then raise exception 'teachers can insert upload rows'; end if;
end $$;
grant insert on public.teacher_uploads to authenticated;
select count(pg_temp.refused(what, 'authenticated', :A, q)) || ' made-up uploads, all refused.' from (values
  ('own upload row with a made-up page count', format('insert into public.teacher_uploads (id, owner_id, name, object_path, mime, size, page_count, content_sha256) select g, %L, ''x'', %L || ''/'' || g, ''image/jpeg'', 1, 1, ''made-up'' from (select gen_random_uuid() g) z', :A, :A)),
  ('own file put in storage directly', format('insert into storage.objects (bucket_id, name) values (''teacher-documents'', %L)', :A || '/x')),
  ('own stored file replaced', format('update storage.objects set name = name where name like %L', :A || '/%'))
) as x(what, q);
revoke insert on public.teacher_uploads from authenticated;

-- What the server and the teacher's login do still works.
do $$ declare n int; g uuid := gen_random_uuid(); a text := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; begin
  set local role service_role;
  insert into public.teacher_uploads (id, owner_id, name, object_path, mime, size, content_sha256) values (g, a::uuid, 'n', a || '/' || g, 'image/jpeg', 1, 'new');
  get diagnostics n = row_count; if n <> 1 then raise exception 'the server cannot record an upload'; end if;
  -- The same bytes again: the live row is renewed, no second row.
  insert into public.teacher_uploads (id, owner_id, name, object_path, mime, size, content_sha256) select u, a::uuid, 'n', a || '/' || u, 'image/jpeg', 1, 'new' from (select gen_random_uuid() u) z;
  get diagnostics n = row_count; if n <> 0 then raise exception 'reuse of a live upload row stopped working'; end if;
  reset role;
  select count(*) into n from public.teacher_uploads where id = g and purged_at is null and expires_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour';
  if n <> 1 then raise exception 'an upload is not kept for 14 days'; end if;
  perform set_config('request.jwt.claim.sub', a, true);
  set local role authenticated;
  select count(*) into n from storage.objects where name like a || '/%'; if n = 0 then raise exception 'own file not readable'; end if;
  delete from public.teacher_uploads where id = g;
  get diagnostics n = row_count; if n <> 1 then raise exception 'own upload row could not be deleted'; end if;
  insert into public.app_events (teacher_id, event_type, message) values (a::uuid, 'forced_test', 'x');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
select 'Uploads through the server, own deletes and event reports: still accepted.';

-- A rebuilt database sells the real plans and grades with the real settings
-- (production, 22 Dec 2026). Changed on purpose? Change it here and in a migration.
do $$ declare got text; begin
  select string_agg(format('%s %s %s', name, price_cents, scan_quota), ', ' order by sort_order) into got from public.plans where active;
  if got is distinct from 'Beta (comped) 0 5000, Free 0 36, Tier 1 1999 500, Tier 2 2999 1000, Tier 3 3999 1500' then raise exception 'plans on a rebuild: %', got; end if;
  select string_agg(format('%s %s %s %s', stage, model, reasoning_effort, max_output_tokens), ', ' order by stage) into got from public.pipeline_config where stage in ('assignment', 'class_scan', 'lesson', 'responses');
  if got is distinct from 'assignment gpt-5.6-luna medium 12000, class_scan gpt-5.6-luna medium 32000, lesson gpt-5.4-mini low 6000, responses gpt-5.6-luna low 3000' then raise exception 'AI settings on a rebuild: %', got; end if;
end $$;
select 'A rebuilt database has production''s plans and AI settings.';

-- Files with no live row are listed once they are past the window; nothing else.
do $$ declare got text; b text := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; begin
  insert into storage.objects (bucket_id, name, created_at) values
    ('teacher-documents', b || '/lost-old', now() - interval '15 days'),
    ('teacher-documents', b || '/lost-new', now() - interval '13 days');
  -- An old file whose row is live (renewed) must stay.
  update storage.objects set created_at = now() - interval '40 days' where name = (select object_path from public.teacher_uploads where owner_id = b::uuid);
  select string_agg(object_path, ',') into got from public.expired_documents_without_row(200);
  if got is distinct from b || '/lost-old' then raise exception 'expired_documents_without_row listed: %', got; end if;
end $$;

-- The photo cleanup's key: one, made in the database, that only the server can
-- ask about, and the nightly job sends it.
do $$ declare k text; r text; begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'photo_cleanup_key';
  if length(k) <> 64 then raise exception 'photo_cleanup_key missing or short'; end if;
  if not public.is_photo_cleanup_key(k) then raise exception 'the right cleanup key was refused'; end if;
  if public.is_photo_cleanup_key('wrong') or public.is_photo_cleanup_key(null) or public.is_photo_cleanup_key('') then raise exception 'a wrong cleanup key was accepted'; end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.is_photo_cleanup_key(text)', 'execute') then raise exception '% may test cleanup keys', r; end if;
  end loop;
  if not has_function_privilege('service_role', 'public.is_photo_cleanup_key(text)', 'execute') then raise exception 'the server may not check the cleanup key'; end if;
  if (select count(*) from cron.job where jobname = 'purge-expired-uploads' and command like '%x-cleanup-key%') <> 1 then raise exception 'the nightly job does not send the cleanup key'; end if;
end $$;
select 'Photo cleanup: its own key, checked by the server only.';

-- Admin reset, with SQL forbidden to touch files as on production.
savepoint reset_check;
do $$ declare r jsonb; left_over text; b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; begin
  r := public.admin_reset_teacher('cccccccc-cccc-4ccc-8ccc-cccccccccccc', b, true);
  select string_agg(x.t, ', ') into left_over from (
    select 'teacher_uploads' t from public.teacher_uploads where owner_id = b
    union all select 'uploads' from public.uploads where teacher_id = b
    union all select 'class_scan_sessions' from public.class_scan_sessions where teacher_id = b
    union all select 'students' from public.students where teacher_id = b and legacy_id = 'bs'
    union all select 'writing scores' from public.student_writing_scores where teacher_id = b
    union all select 'answers' from public.student_responses where teacher_id = b and legacy_id = 'br') x;
  if left_over is not null then raise exception 'reset left: %', left_over; end if;
  if not exists (select 1 from public.scans where teacher_id = b) then raise exception 'reset removed scans it was told to keep'; end if;
  if not exists (select 1 from public.students where legacy_id = 'as') then raise exception 'reset reached another teacher'; end if;
  if not exists (select 1 from public.admin_audit_log where action = 'reset_teacher_data' and target_id = b::text) then raise exception 'reset not audited'; end if;
  perform public.admin_reset_teacher('cccccccc-cccc-4ccc-8ccc-cccccccccccc', b, false);
  if exists (select 1 from public.scans where teacher_id = b) then raise exception 'reset kept scans it was told to remove'; end if;
end $$;
rollback to savepoint reset_check;
select 'Admin reset: clears one account, keeps the other, writes its audit line.';

-- Account deletion: afterwards no row in any table names the teacher, except
-- the one audit line, and the kept cost rows hold nothing from a child's page.
do $$ declare t text; n int; b text := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; begin
  perform public.delete_teacher_account(b::uuid);
  delete from auth.users where id = b::uuid;
  for t in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname <> 'admin_audit_log' loop
    execute format('select count(*) from public.%I x where x::text like %L or x::text like %L', t, '%' || b || '%', '%Pupil b%') into n;
    if n > 0 then raise exception 'account deletion left % row(s) in %', n, t; end if;
  end loop;
  if (select count(*) from public.scans where teacher_id is null and charge_keys is null and reuse_fingerprint is null and params is null and result is null) <> 1
  then raise exception 'the kept cost row still carries page hashes or content'; end if;
  if not exists (select 1 from public.students where legacy_id = 'as') then raise exception 'deletion reached another teacher'; end if;
end $$;
select 'Account deletion: nothing left that names the teacher or comes from a page.';
rollback;
