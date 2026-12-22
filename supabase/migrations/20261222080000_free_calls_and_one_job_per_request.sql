-- Two gaps left by the 22 Dec 2026 audit of AI cost.
--
-- 1. The requests a teacher is not charged for (reading names, double-checking
--    an answer key, the other two versions of a lesson, "Add question") never
--    looked at whether anything had been paid, so a hand-written request could
--    ask for them without end.
-- 2. The same request sent several times at once started an AI job each time.
--    The teacher paid once; we paid every time.
--
-- open_scan() is create_scan() with both checks in front of it, in the same
-- transaction. create_scan() is unchanged and still there, so code from before
-- this keeps working: APPLY THIS BEFORE the code that calls open_scan.
set lock_timeout = '5s';

-- What each scan was opened for. Kept off public.scans so that the request's
-- fingerprint goes when the account does, and is never readable by a browser.
create table if not exists public.scan_requests (
  scan_id uuid primary key references public.scans(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  -- SHA-256 of everything that decides the answer. Cleared within two hours.
  request_key text,
  -- Null on a request that is charged for.
  free_kind text check (free_kind in ('name_strip', 'key_check', 'lesson_flow', 'lesson_question')),
  lesson_run uuid,
  created_at timestamptz not null default now()
);
create index if not exists scan_requests_key_idx on public.scan_requests (teacher_id, request_key) where request_key is not null;
create index if not exists scan_requests_free_idx on public.scan_requests (teacher_id, free_kind) where free_kind is not null;
create index if not exists scan_requests_run_idx on public.scan_requests (teacher_id, lesson_run) where lesson_run is not null;
alter table public.scan_requests enable row level security;
revoke all on public.scan_requests from public, anon, authenticated;
grant all on public.scan_requests to service_role;

create or replace function public.open_scan(
  p_teacher uuid,
  p_class_id uuid default null,
  p_student_id uuid default null,
  p_assessment_id uuid default null,
  p_upload_ids uuid[] default null,
  p_billable boolean default true,
  p_stage text default null,
  p_build_ref text default null,
  p_request_key text default null,
  p_free_kind text default null,
  p_lesson_run uuid default null
)
returns table (scan_id uuid, joined boolean)
language plpgsql
volatile
security definer
set search_path = public
as $fn$
declare
  v_id uuid;
  v_paid int;
  v_used int;
  v_limit int;
begin
  -- One at a time per teacher, so that five copies arriving together are seen
  -- one after another, and a count is not read while another request adds to it.
  perform pg_advisory_xact_lock(hashtextextended('open_scan:' || p_teacher::text, 0));

  -- The same request, still running: wait on that job. Only a recent one, so a
  -- job that hangs does not hold up the teacher's next try; and a row that never
  -- reached the AI for only as long as the request that opened it can still be
  -- alive (26 seconds).
  if p_request_key is not null then
    select s.id into v_id
      from public.scan_requests r
      join public.scans s on s.id = r.scan_id
     where r.teacher_id = p_teacher
       and r.request_key = p_request_key
       and s.teacher_id = p_teacher
       and ((s.status = 'analyzing' and s.created_at > now() - interval '5 minutes')
         or (s.status = 'queued' and s.created_at > now() - interval '30 seconds'))
     order by s.created_at desc
     limit 1;
    if v_id is not null then
      return query select v_id, true;
      return;
    end if;
  end if;

  if p_free_kind = 'lesson_flow' then
    -- The other two versions belong to a lesson that was charged, and there are
    -- only two of them.
    if p_lesson_run is null or not exists (
      select 1
        from public.scan_requests r
        join public.page_charges c
          on c.teacher_id = p_teacher and c.content_sha256 = 'gen:' || r.scan_id::text
       where r.teacher_id = p_teacher
         and r.lesson_run = p_lesson_run
         and r.free_kind is null
         and c.released_at is null
         and (c.confirmed_at is not null or c.reserved_at > now() - interval '2 hours')
    ) then
      raise exception 'FREE_CALL_REFUSED: lesson_flow' using errcode = 'check_violation';
    end if;
    -- One that failed before it cost anything does not count.
    select count(*) into v_used
      from public.scan_requests r
      join public.scans s on s.id = r.scan_id
     where r.teacher_id = p_teacher and r.lesson_run = p_lesson_run and r.free_kind = 'lesson_flow'
       and (s.status <> 'failed' or s.cost_usd > 0);
    if v_used >= 2 then
      raise exception 'FREE_CALL_REFUSED: lesson_flow' using errcode = 'check_violation';
    end if;
  elsif p_free_kind is not null then
    -- Every page this teacher ever paid for earns free help, several times what
    -- the app itself uses: a class set reads each student's name once, a test's
    -- key is checked once. Each starts with some to spare. Essays added to a
    -- finished matching have their names read before they are paid for, one read
    -- a student; a lesson from the library costs nothing and can have questions
    -- added. A key check always follows a paid read, so with nothing paid there
    -- are none; but the key screen asks again each time it opens while an answer
    -- is still unchecked.
    select coalesce(sum(c.pages), 0) into v_paid
      from public.page_charges c
     where c.teacher_id = p_teacher
       and c.released_at is null
       and (c.confirmed_at is not null or c.reserved_at > now() - interval '2 hours');
    v_limit := case p_free_kind
      when 'name_strip' then 40 + 10 * v_paid
      when 'key_check' then case when v_paid > 0 then 20 + 3 * v_paid else 0 end
      when 'lesson_question' then 20 + 3 * v_paid
    end;
    select count(*) into v_used
      from public.scan_requests r
      join public.scans s on s.id = r.scan_id
     where r.teacher_id = p_teacher
       and r.free_kind = p_free_kind
       and (s.status <> 'failed' or s.cost_usd > 0);
    if v_used >= v_limit then
      raise exception 'FREE_CALL_REFUSED: % used % of %', p_free_kind, v_used, v_limit
        using errcode = 'check_violation';
    end if;
  end if;

  v_id := public.create_scan(p_teacher, p_class_id, p_student_id, p_assessment_id,
                             p_upload_ids, p_billable, p_stage, p_build_ref);
  insert into public.scan_requests (scan_id, teacher_id, request_key, free_kind, lesson_run)
  values (v_id, p_teacher, p_request_key, p_free_kind, p_lesson_run);
  return query select v_id, false;
end $fn$;

comment on function public.open_scan(uuid, uuid, uuid, uuid, uuid[], boolean, text, text, text, text, uuid) is
  'Opens a scan (create_scan), unless the same request is already running (joined) or a free request has nothing paid behind it (FREE_CALL_REFUSED). See docs/system-map.md 1.17.';
revoke execute on function public.open_scan(uuid, uuid, uuid, uuid, uuid[], boolean, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.open_scan(uuid, uuid, uuid, uuid, uuid[], boolean, text, text, text, text, uuid) to service_role;


-- A fingerprint is of use for five minutes. For every teacher, whether or not
-- they come back.
select cron.schedule(
  'forget-request-fingerprints',
  '20 * * * *',
  $cron$ update public.scan_requests set request_key = null where request_key is not null and created_at < now() - interval '1 hour'; $cron$
);

-- Account deletion unlinks the scans before the sign-in account goes, so it
-- removes these itself, like the page hashes beside them.
do $$
declare
  v_def text := pg_get_functiondef('public.delete_teacher_account(uuid,uuid)'::regprocedure);
  v_old text := 'delete from public.page_charges where teacher_id = p_teacher;';
  v_n int := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
begin
  if position('public.scan_requests' in v_def) > 0 then return; end if;
  if v_n <> 1 then raise exception 'delete_teacher_account: expected 1 match, found %', v_n; end if;
  execute replace(v_def, v_old, v_old || E'\n  delete from public.scan_requests where teacher_id = p_teacher;');
end $$;
