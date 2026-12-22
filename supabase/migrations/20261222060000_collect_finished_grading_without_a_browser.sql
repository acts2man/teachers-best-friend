-- Collect finished class-set grading when no browser is open.
--
-- The AI provider keeps a finished job for about 10 minutes (store: false), and
-- only a browser polling GET /api/analyze/{id} used to collect it. A teacher who
-- closed every tab mid-grade came back to "analyzing" rows whose results were
-- gone, and the same papers were sent to the AI a second time (SCAN-7, readiness
-- audit 22 Dec 2026).
--
-- Every minute the database looks for class-set grading jobs that a scan in
-- progress is still waiting on, and asks the app to collect each one. The app
-- runs the same code the browser's poll runs (lib/collect-scan.ts): it never
-- charges, only confirms or releases the reservation made when the job was sent.
--
-- What is NOT collected, on purpose: a job no live class_scan_sessions row
-- names. The teacher saved the class, started over, or let it expire, so nobody
-- is waiting for it, and it is left to lapse uncharged as before. Other modes
-- (lessons, single papers) have no saved place to come back to and are left out.
--
-- Nothing here holds a page, an answer or a name. scans.result keeps its own
-- 48-hour clear (purge_scan_payloads), counted from when the scan started, so
-- collecting a job does not keep it longer.
set lock_timeout = '5s';

-- One row per request sent to the app. `token` is what lets the app act for one
-- scan, once, for two minutes: the database made it and the app hands it back,
-- so there is no shared password to store in either place.
create table if not exists public.scan_collections (
  token uuid primary key default gen_random_uuid(),
  scan_id uuid not null references public.scans(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  assessment_id text not null,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists scan_collections_scan_idx on public.scan_collections (scan_id, created_at desc);
alter table public.scan_collections enable row level security;
revoke all on public.scan_collections from public, anon, authenticated;
grant all on public.scan_collections to service_role;

-- Which of the teacher's students the name seen on each pile could be, for the
-- "answers may belong to another page" check: {"<group>": ["<student id>", ...]}.
-- The browser works this out the moment it receives a job; when it is not there
-- to receive it, this is what lets the check still run when the teacher comes
-- back. The name itself is never stored. A row lives only while the scan in
-- progress is still waiting on the job (triggers below).
create table if not exists public.scan_seen_fits (
  scan_id uuid primary key references public.scans(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  assessment_id text not null,
  fits jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists scan_seen_fits_teacher_idx on public.scan_seen_fits (teacher_id, assessment_id);
alter table public.scan_seen_fits enable row level security;
revoke all on public.scan_seen_fits from public, anon, authenticated;
grant all on public.scan_seen_fits to service_role;

-- Whether this teacher's saved scan in progress is still waiting on this job.
create or replace function public.scan_still_wanted(p_teacher uuid, p_assessment text, p_scan uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.class_scan_sessions c
     where c.teacher_id = p_teacher
       and c.assessment_id = p_assessment
       and c.expires_at > now()
       and (c.state -> 'progress' ->> 'scanId' = p_scan::text
            or coalesce(c.state -> 'progress' -> 'jobs', '[]'::jsonb)
               @> jsonb_build_array(jsonb_build_object('scanId', p_scan::text)))
  );
$$;

-- Asks the app to collect each job that is due. Returns how many it asked for.
--   from 2 minutes: an open browser has normally collected its own by then
--     (production: half finish in 30 s, the slowest took 68 s);
--   to 20 minutes: the provider's copy is gone by then;
--   one request per job every 2 minutes, 8 at most, 25 jobs a minute, so a
--     provider outage cannot turn into a flood.
create or replace function public.request_scan_collection(p_site text)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row record;
  v_token uuid;
  v_sent int := 0;
begin
  delete from public.scan_collections where created_at < now() - interval '3 days';
  -- pg_cron keeps a line per run for ever, and this job runs 1,440 times a day.
  if extract(minute from now()) = 0 and to_regclass('cron.job_run_details') is not null then
    execute $q$delete from cron.job_run_details d using cron.job j
      where j.jobid = d.jobid and j.jobname = 'collect-finished-grading' and d.end_time < now() - interval '7 days'$q$;
  end if;
  for v_row in
    select s.id, s.teacher_id, s.params ->> 'assessmentId' as assessment_id
      from public.scans s
     where s.status = 'analyzing'
       and s.created_at between now() - interval '20 minutes' and now() - interval '2 minutes'
       and s.provider_response_id is not null
       and s.teacher_id is not null
       and s.params ->> 'mode' = 'class_scan'
       and s.params ->> 'assessmentId' is not null
       and public.scan_still_wanted(s.teacher_id, s.params ->> 'assessmentId', s.id)
       and not exists (select 1 from public.scan_collections c
                        where c.scan_id = s.id and c.created_at > now() - interval '110 seconds')
       and (select count(*) from public.scan_collections c where c.scan_id = s.id) < 8
     order by (select count(*) from public.scan_collections c where c.scan_id = s.id), s.created_at
     limit 25
  loop
    insert into public.scan_collections (scan_id, teacher_id, assessment_id)
    values (v_row.id, v_row.teacher_id, v_row.assessment_id)
    returning token into v_token;
    -- Sent when this transaction commits, so the app can always read the row.
    perform net.http_post(
      url := p_site || '/api/scans/collect',
      body := jsonb_build_object('token', v_token),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 28000
    );
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;

-- Spends a token: which scan to collect, and for whom. Nothing comes back for a
-- token that is unknown, spent or old, or for a job that no longer needs it.
create or replace function public.redeem_scan_collection(p_token uuid)
returns table (scan_id uuid, teacher_id uuid)
language sql
volatile
security definer
set search_path = public
as $$
  with spent as (
    update public.scan_collections c
       set used_at = now()
     where c.token = p_token
       and c.used_at is null
       and c.created_at > now() - interval '2 minutes'
    returning c.scan_id, c.teacher_id, c.assessment_id
  )
  select s.id, s.teacher_id
    from spent
    join public.scans s on s.id = spent.scan_id and s.teacher_id = spent.teacher_id
   where s.status = 'analyzing'
     and public.scan_still_wanted(spent.teacher_id, spent.assessment_id, s.id);
$$;

-- Keeps which students the names could be, if the scan in progress is waiting
-- on this job; says whether it is. Locks that row first, so a save or
-- start-over landing at the same moment either is seen here or waits, and then
-- its trigger clears what this kept.
create or replace function public.keep_seen_fits(p_teacher uuid, p_assessment text, p_scan uuid, p_fits jsonb)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform 1 from public.class_scan_sessions
    where teacher_id = p_teacher and assessment_id = p_assessment
      for share;
  if not public.scan_still_wanted(p_teacher, p_assessment, p_scan) then return false; end if;
  insert into public.scan_seen_fits (scan_id, teacher_id, assessment_id, fits)
  select s.id, p_teacher, p_assessment, p_fits from public.scans s where s.id = p_scan and s.teacher_id = p_teacher
  on conflict (scan_id) do update set fits = excluded.fits;
  return found;
end;
$$;

-- Banked, saved, started over or expired: the job is no longer waited on, and
-- what was kept for it goes in the same moment.
create or replace function public.forget_seen_fits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.scan_seen_fits f
   where f.teacher_id = old.teacher_id and f.assessment_id = old.assessment_id
     and not public.scan_still_wanted(f.teacher_id, f.assessment_id, f.scan_id);
  return null;
end;
$$;
drop trigger if exists class_scan_sessions_forget_seen_fits on public.class_scan_sessions;
create trigger class_scan_sessions_forget_seen_fits
  after update of state or delete on public.class_scan_sessions
  for each row execute function public.forget_seen_fits();

revoke execute on function public.scan_still_wanted(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.request_scan_collection(text) from public, anon, authenticated;
revoke execute on function public.redeem_scan_collection(uuid) from public, anon, authenticated;
revoke execute on function public.keep_seen_fits(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.forget_seen_fits() from public, anon, authenticated;
grant execute on function public.scan_still_wanted(uuid, text, uuid) to service_role;
grant execute on function public.request_scan_collection(text) to service_role;
grant execute on function public.redeem_scan_collection(uuid) to service_role;
grant execute on function public.keep_seen_fits(uuid, text, uuid, jsonb) to service_role;
grant execute on function public.forget_seen_fits() to service_role;

-- The site's address is here and nowhere else in the database. When the domain
-- changes, run the select below again with the new address (the app refuses
-- requests at an address that is not its own, lib/canonical-host.ts).
select cron.schedule(
  'collect-finished-grading',
  '* * * * *',
  $cron$ select public.request_scan_collection('https://teachersbestfriend.netlify.app'); $cron$
);
