set lock_timeout = '5s';

-- Readiness audit, 22 Dec 2026 (Phases 10 and 11). Three ways past the limits
-- on AI use, each proven against the real app on an isolated database.
--
-- The functions are patched in place (pg_get_functiondef, each fragment
-- required exactly once), so anything changed on the live copy since is kept.

-- 1. The dollar caps could not see a job nobody collected.
--    spend_gate() adds up scans.cost_usd, which is written only when the app
--    collects a finished job. A job that is started and never collected (the
--    tab is closed, or a client simply never asks) costs us the same and
--    stayed at $0 for good, so neither the teacher's daily cap nor the
--    platform's could ever trip on it.
--    A started job with no cost yet now counts as an estimate: $0.0025 while
--    it can still be running (the measured average for a two-page grading
--    call; the browser gives up at 13 minutes), $0.01 after 15 minutes. The
--    real cost replaces the estimate the moment the job is collected. Nothing
--    is written: scans.cost_usd stays a measured number.
--    A job the provider itself reported as failed, with no usage, cost nothing
--    and counts nothing, so an outage that fails jobs does not add up to a
--    pause. (Jobs the provider accepts and then leaves hanging do count.) One whose copy had expired before anyone collected it did run:
--    the poll route records that in its own words (app/api/analyze/[scanId]).
create or replace function public.scan_spend(p_cost numeric, p_started text, p_status text, p_error text, p_created timestamptz)
returns numeric language sql stable set search_path = public as $fn$
  select case
    when p_cost > 0 then p_cost
    when p_started is null then 0
    when p_status = 'failed' and coalesce(p_error, '') not like 'This took too long to collect%' then 0
    when p_status <> 'failed' and p_created > now() - interval '15 minutes' then 0.0025
    else 0.01
  end
$fn$;
comment on function public.scan_spend(numeric, text, text, text, timestamptz) is
  'What a scan counts for in spend_gate: its recorded cost, or an estimate while a started job has none.';
revoke execute on function public.scan_spend(numeric, text, text, text, timestamptz) from public, anon, authenticated;

do $patch$
declare
  v_def  text := pg_get_functiondef('public.spend_gate(uuid, boolean)'::regprocedure);
  v_old  text := 'coalesce(sum(s.cost_usd), 0)';
  v_new  text := 'coalesce(sum(public.scan_spend(s.cost_usd, s.provider_response_id, s.status::text, s.error, s.created_at)), 0)';
  v_hits int  := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
begin
  if position('public.scan_spend(' in v_def) > 0 then return; end if;
  if v_hits <> 2 then
    raise exception 'spend_gate: expected the cost sum twice, found it % times', v_hits;
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

-- 2. A reservation that had aged out still read as paid.
--    current_period_scan_count() stops counting a page reserved but not graded
--    after 2 hours. charge_pages() did not apply the same rule: it called any
--    unreleased row paid. So pages reserved early, left 2 hours, and graded
--    later were never checked against the plan again: 36-credit account, 60
--    pages graded. An aged-out reservation is now reserved afresh, inside the
--    same quota check, on its same row. A page that was graded stays paid.
do $patch$
declare
  v_def text := pg_get_functiondef('public.charge_pages(uuid, uuid[], text, text)'::regprocedure);
  v_live_old text := E'and c.released_at is null\n                 ) as live';
  v_live_new text := E'and c.released_at is null\n                      and (c.confirmed_at is not null\n                           or c.reserved_at > now() - interval ''2 hours'')\n                 ) as live';
  v_gen_old text := E'and c.content_sha256 = p_gen_key\n                  and c.released_at is null)';
  v_gen_new text := E'and c.content_sha256 = p_gen_key\n                  and c.released_at is null\n                  and (c.confirmed_at is not null\n                       or c.reserved_at > now() - interval ''2 hours''))';
  v_set_old text := 'where page_charges.released_at is not null;';
  v_set_new text := E'where page_charges.released_at is not null\n         or (page_charges.confirmed_at is null\n             and page_charges.reserved_at <= now() - interval ''2 hours'');';
begin
  if position('page_charges.reserved_at <= now()' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_live_old, ''))) / length(v_live_old) <> 1 then
    raise exception 'charge_pages: the paid-already check was not found exactly once';
  end if;
  if (length(v_def) - length(replace(v_def, v_gen_old, ''))) / length(v_gen_old) <> 1 then
    raise exception 'charge_pages: the generation-key check was not found exactly once';
  end if;
  if (length(v_def) - length(replace(v_def, v_set_old, ''))) / length(v_set_old) <> 2 then
    raise exception 'charge_pages: the on-conflict rule was not found exactly twice';
  end if;
  execute replace(replace(replace(v_def, v_live_old, v_live_new), v_gen_old, v_gen_new), v_set_old, v_set_new);
end $patch$;

-- 3. Work could be delivered after its reservation was handed back.
--    confirm_pages() skipped a released reservation, so starting a job, calling
--    /api/scans/release and then collecting it graded pages for no credit; so
--    did two overlapping runs of one page when the first failed. Delivery now
--    charges the page whether or not its reservation had been released. A page
--    that was graded and then refunded (a lesson) already has confirmed_at and
--    is not touched.
do $patch$
declare
  v_def text := pg_get_functiondef('public.confirm_pages(uuid, uuid[], text)'::regprocedure);
  v_set_old text := 'set confirmed_at = now()';
  v_set_new text := E'set confirmed_at = now(),\n         released_at = null';
  v_if_old text := E'and c.confirmed_at is null\n     and c.released_at is null';
  v_if_new text := 'and c.confirmed_at is null';
begin
  if position('released_at = null' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_set_old, ''))) / length(v_set_old) <> 1
     or (length(v_def) - length(replace(v_def, v_if_old, ''))) / length(v_if_old) <> 1 then
    raise exception 'confirm_pages: the live body is not the one this patch expects';
  end if;
  execute replace(replace(v_def, v_set_old, v_set_new), v_if_old, v_if_new);
end $patch$;

-- 4. A large classroom needs longer than 8 seconds.
--    Every save writes the whole classroom, so its time grows with the year's
--    tests: measured on an isolated copy, 7M characters take about 3 seconds
--    and 14M about 7. The API's connection stops any statement at 8 seconds,
--    which would end every save of a large class with an error. The API layer
--    applies a function's own statement_timeout to the call, so the save and
--    the load, and nothing else, may take up to 30 seconds. (The host allows a
--    request 60.)
alter function public.sync_workspace_if_revision(uuid, jsonb, bigint) set statement_timeout = '30s';
alter function public.get_workspace_json(uuid) set statement_timeout = '30s';
