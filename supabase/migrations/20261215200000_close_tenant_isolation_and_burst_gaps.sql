set lock_timeout = '5s';

-- Isolation and rate-limit audit, 15 Dec 2026. Four holes, each found by
-- reading production's live catalog (read-only) and proven in a scratch
-- Postgres by tests/tenant-isolation-sql.test.mjs. Nothing here changes what
-- the app itself does: every write it closes is one the app never makes with
-- a teacher's own token (the server uses the service role for scans, profiles
-- and the legacy uploads table).
--
-- 1. A teacher could make themselves an app manager.
--    `authenticated` holds UPDATE on every column of profiles and the
--    profiles_own_update policy lets a teacher update their own row.
--    guard_profile_self_update() pins is_admin, status, status_reason and
--    internal_notes, but not is_app_manager (added later, 20260914234045).
--    can_impersonate() is `(is_admin or is_app_manager) and status='active'`,
--    so one PATCH to /rest/v1/profiles from a signed-in browser unlocked
--    "view as" on every teacher's account: every class, student and grade.
--    Nothing in the app updates profiles with a teacher's token (the admin
--    screens use the service role), so the write is closed outright.
revoke insert, update, delete on table public.profiles from anon, authenticated;

-- 2. A teacher could erase their own AI spend, and with it the safety caps.
--    spend_gate() adds up scans.cost_usd for today, per teacher and for the
--    whole platform. scans_own_delete let a teacher DELETE their own scan rows
--    through /rest/v1/scans, which resets both their daily cap and the
--    platform's $25/day ceiling, and destroys the cost log. scans_own_insert
--    let them add rows (zeroed by guard_scan_insert, but rows all the same).
--    The app opens scans only through create_scan() and updates them only
--    with the service role, so teachers keep SELECT and nothing else.
revoke insert, update, delete on table public.scans from anon, authenticated;

-- 3. A teacher could get another teacher's photo deleted.
--    The purge (edge function purge-expired-uploads, service role) and
--    account deletion remove whatever storage path a teacher_uploads or
--    uploads row names. A teacher can INSERT their own teacher_uploads row
--    (saveDocument does, with their token) and could INSERT or UPDATE their
--    own legacy uploads row, choosing object_path, bucket_id and expires_at.
--    A row naming another teacher's file with an expires_at in the past is
--    removed by the next purge, which anyone holding the public anon key can
--    start. The path must now be the owner's own, exactly as saveDocument
--    writes it (`<owner>/<id>`). Checked read-only on production 15 Dec: all
--    823 teacher_uploads rows and all 8 uploads rows already comply, so the
--    constraints validate without touching data.
--    Constraints are added NOT VALID then validated, so the table is never
--    held under an exclusive lock while existing rows are checked.
do $$ begin
  alter table public.teacher_uploads add constraint teacher_uploads_path_is_owners
    check (object_path = owner_id::text || '/' || id::text) not valid;
exception when duplicate_object then null; end $$;
alter table public.teacher_uploads validate constraint teacher_uploads_path_is_owners;

do $$ begin
  alter table public.uploads add constraint uploads_path_is_owners
    check (bucket_id = 'teacher-documents'
           and object_path like teacher_id::text || '/%'
           and position('..' in object_path) = 0) not valid;
exception when duplicate_object then null; end $$;
alter table public.uploads validate constraint uploads_path_is_owners;

-- The legacy uploads table is written by nothing in the app any more.
revoke insert, update on table public.uploads from anon, authenticated;

--    A teacher's own insert also chose expires_at and purged_at: a far-future
--    expires_at kept a photo past the published 14 days. With a teacher's
--    token the retention fields are now set here, not by the caller. The
--    service role (auth.uid() is null) is unchanged.
create or replace function public.teacher_uploads_guard_insert()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if auth.uid() is not null then
    new.expires_at    := now() + interval '14 days';
    new.purged_at     := null;
    new.superseded_by := null;
  end if;
  return new;
end $fn$;
revoke execute on function public.teacher_uploads_guard_insert() from public, anon, authenticated;
-- Named so it fires before teacher_uploads_require_hash and
-- teacher_uploads_reuse_live_row (BEFORE triggers run in name order).
drop trigger if exists teacher_uploads_a_guard_insert on public.teacher_uploads;
create trigger teacher_uploads_a_guard_insert before insert on public.teacher_uploads
  for each row execute function public.teacher_uploads_guard_insert();

-- 4. Nothing limited how many AI calls one account could have running.
--    spend_gate() counts cost that has already been recorded, and cost is
--    recorded when a call finishes, so a burst of parallel requests all pass
--    the gate before any of them costs anything: one account firing 1,000
--    requests at once would spend 1,000 calls' worth before the first cap
--    applied. Every scan row is opened by create_scan(), so a cap at insert
--    bounds the burst. 20 at once, over the last 15 minutes (a stuck row
--    stops counting after that). Production's busiest moment ever was 7 at
--    once (Ricky, read-only check 15 Dec 2026: overlapping created_at ..
--    completed_at per teacher); the app itself runs at most 4 name reads and
--    3 grading batches at a time. The advisory lock makes concurrent opens
--    for one teacher count one another; other teachers never wait on it.
create or replace function public.scans_in_flight_cap()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare
  v_running int;
begin
  if new.status is distinct from 'queued' and new.status is distinct from 'analyzing' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('scans_in_flight:' || new.teacher_id::text, 0));
  select count(*) into v_running
    from public.scans
   where teacher_id = new.teacher_id
     and status in ('queued', 'analyzing')
     and created_at > now() - interval '15 minutes';
  if v_running >= 20 then
    raise exception 'TOO_MANY_IN_FLIGHT: % analyses already running for teacher %', v_running, new.teacher_id
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;
revoke execute on function public.scans_in_flight_cap() from public, anon, authenticated;
drop trigger if exists scans_in_flight_cap on public.scans;
create trigger scans_in_flight_cap before insert on public.scans
  for each row execute function public.scans_in_flight_cap();
