-- Say out loud who may use what, instead of leaning on Supabase's defaults.
--
-- Production was created when Supabase gave every new table and function to
-- anon, authenticated and service_role by itself. Projects and branches made
-- now do not (seen 22 Dec 2026 on a branch rebuilt from these files: the
-- schema was all there, and service_role could run 20 of 73 functions and read
-- none of the students). Restoring from the migrations would have given a
-- database the app cannot use.
--
-- On production this changes no existing access; it was read back before and
-- after. It does change what happens NEXT: a new table is closed to the
-- browser's roles, reading included, unless its migration grants that, and is
-- always open to the server (service_role). Functions are not covered: Postgres
-- opens a new one to everybody, so each still needs its own REVOKE (CI fails if
-- a privileged one forgets it).
set lock_timeout = '5s';

-- 1. The server.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- 2. A signed-in teacher reads their own rows (row rules decide which).
grant select on
  public.assessment_questions, public.assessment_standards, public.assessments,
  public.class_scan_sessions, public.classes, public.lessons, public.page_charges,
  public.plans, public.profiles, public.regression_run_cases, public.regression_runs,
  public.resources, public.reteaching_library, public.scans, public.standards,
  public.student_evidence, public.student_group_members, public.student_groups,
  public.student_responses, public.student_writing_scores, public.students,
  public.subscriptions, public.support_messages, public.support_tickets,
  public.teacher_uploads, public.teacher_workspaces, public.uploads
to authenticated;
grant select on public.plans to anon;
grant insert, delete on public.teacher_uploads to authenticated;
grant insert on public.app_events to authenticated;
grant usage, select on sequence public.app_events_id_seq, public.ticket_ref_seq to authenticated;
grant execute on function
  public.can_open_support_ticket(), public.i_am_regression_admin(), public.my_scan_quota(),
  public.open_support_ticket(text, text, text, text), public.period_window(date, date, date),
  public.reply_support_ticket(uuid, text)
to authenticated;

-- 3. Whatever is created from now on.
alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
