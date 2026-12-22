-- The background collector's database half (20261222060000), on the database
-- rebuild-from-migrations.sh just made. Never run on a real project: it
-- replaces net.http_post's stand-in to see what would be sent. Rolled back.
begin;
create table public.sent (url text, body jsonb);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into public.sent values (url, body); select 1::bigint $$;

do $$
declare
  t uuid := '00000000-0000-4000-8000-0000000000c1';
  other uuid := '00000000-0000-4000-8000-0000000000c2';
  job uuid; second uuid; tok uuid; r record; n int;
  ask constant text := 'https://site.example';
begin
  insert into auth.users (id, email, raw_user_meta_data) values (t, 'c1@example.invalid', '{}'), (other, 'c2@example.invalid', '{}');
  insert into scans (teacher_id, status, stage, provider_response_id, params, created_at)
    values (t, 'analyzing', 'responses', 'r1', '{"mode":"class_scan","assessmentId":"a1"}', now() - interval '3 minutes') returning id into job;
  insert into scans (teacher_id, status, stage, provider_response_id, params, created_at)
    values (t, 'analyzing', 'responses', 'r2', '{"mode":"class_scan","assessmentId":"a1"}', now() - interval '3 minutes') returning id into second;
  insert into class_scan_sessions (teacher_id, assessment_id, state)
    values (t, 'a1', jsonb_build_object('progress', jsonb_build_object('scanId', job, 'jobs', jsonb_build_array(
      jsonb_build_object('scanId', job, 'groups', '[0,1]'::jsonb), jsonb_build_object('scanId', second, 'groups', '[2,3]'::jsonb)))));

  -- Not due, each for its own reason: these must never be asked for.
  insert into scans (teacher_id, status, stage, provider_response_id, params, created_at) values
    (t, 'analyzing', 'responses', 'nobody waits', '{"mode":"class_scan","assessmentId":"a1"}', now() - interval '3 minutes'),
    (t, 'analyzing', 'lesson', 'other mode', '{"mode":"lesson","assessmentId":"a1"}', now() - interval '3 minutes');
  if request_scan_collection(ask) <> 2 then raise exception 'expected the two waited-on jobs, got %', (select count(*) from sent); end if;
  if (select count(*) from sent where url = 'https://site.example/api/scans/collect') <> 2 then raise exception 'wrong address'; end if;
  if (select string_agg(k, ',') from sent, jsonb_object_keys(body) k) <> 'token,token' then raise exception 'more than the token was sent'; end if;
  if request_scan_collection(ask) <> 0 then raise exception 'asked twice within two minutes'; end if;

  select token into tok from scan_collections where scan_id = job;
  select * into r from redeem_scan_collection(tok);
  if r.scan_id is distinct from job or r.teacher_id is distinct from t then raise exception 'the token names the wrong scan'; end if;
  if exists (select 1 from redeem_scan_collection(tok)) then raise exception 'a token worked twice'; end if;
  if exists (select 1 from redeem_scan_collection(gen_random_uuid())) then raise exception 'a made-up token worked'; end if;
  select token into tok from scan_collections where scan_id = second;
  update scan_collections set created_at = now() - interval '3 minutes' where token = tok;
  if exists (select 1 from redeem_scan_collection(tok)) then raise exception 'an old token worked'; end if;

  -- What is kept for the name check: only for a job still waited on, gone the
  -- moment its answers are banked, or the class is saved or started over.
  if not keep_seen_fits(t, 'a1', job, '{"0":["s1"]}') or not keep_seen_fits(t, 'a1', second, '{"0":["s2"]}') then raise exception 'not kept'; end if;
  if keep_seen_fits(other, 'a1', job, '{}') then raise exception 'kept for another teacher'; end if;
  update class_scan_sessions set state = state || '{"step":1}' where teacher_id = t;
  if (select count(*) from scan_seen_fits) <> 2 then raise exception 'an ordinary save cleared it'; end if;
  update class_scan_sessions set state = jsonb_build_object('progress', jsonb_build_object('scanId', null, 'jobs', jsonb_build_array(jsonb_build_object('scanId', job)))) where teacher_id = t;
  if (select array_agg(scan_id) from scan_seen_fits) is distinct from array[job] then raise exception 'banked, but still kept'; end if;
  delete from class_scan_sessions where teacher_id = t and assessment_id = 'a1';
  if exists (select 1 from scan_seen_fits) then raise exception 'still kept after the scan in progress ended'; end if;
  if keep_seen_fits(t, 'a1', job, '{"0":["s1"]}') then raise exception 'kept with nobody waiting'; end if;
  -- Saved, and a new scan of the same test begun: not that scan's job.
  insert into class_scan_sessions (teacher_id, assessment_id, state) values (t, 'a1', '{"piles":[]}');
  if keep_seen_fits(t, 'a1', job, '{"0":["s1"]}') then raise exception 'kept for a new scan that never sent it'; end if;
  delete from class_scan_sessions where teacher_id = t;

  -- Started over between asking and collecting: refused, nothing is charged.
  select token into tok from scan_collections where scan_id = job;
  update scan_collections set used_at = null, created_at = now() where token = tok;
  if exists (select 1 from redeem_scan_collection(tok)) then raise exception 'collected work nobody waits for'; end if;

  -- Another teacher's scan in progress naming this job does not make it theirs.
  delete from scan_collections;
  insert into class_scan_sessions (teacher_id, assessment_id, state) values (other, 'a1', jsonb_build_object('progress', jsonb_build_object('scanId', job)));
  if request_scan_collection(ask) <> 0 then raise exception 'crossed between teachers'; end if;

  insert into class_scan_sessions (teacher_id, assessment_id, state) values (t, 'a1', jsonb_build_object('progress', jsonb_build_object('scanId', job)));
  -- Too new, too old, settled, expired, not sent.
  update scans set created_at = now() - interval '1 minute' where id = job;
  if request_scan_collection(ask) <> 0 then raise exception 'too soon'; end if;
  update scans set created_at = now() - interval '21 minutes' where id = job;
  if request_scan_collection(ask) <> 0 then raise exception 'too late'; end if;
  update scans set created_at = now() - interval '3 minutes', status = 'complete' where id = job;
  if request_scan_collection(ask) <> 0 then raise exception 'already collected'; end if;
  update scans set status = 'analyzing', provider_response_id = null where id = job;
  if request_scan_collection(ask) <> 0 then raise exception 'never sent'; end if;
  update scans set provider_response_id = 'r1' where id = job;
  update class_scan_sessions set expires_at = now() - interval '1 second' where teacher_id = t;
  if request_scan_collection(ask) <> 0 then raise exception 'expired scan in progress'; end if;
  update class_scan_sessions set expires_at = now() + interval '1 day' where teacher_id = t;

  -- Eight tries at most, then it stops.
  n := 0;
  for i in 1..12 loop
    n := n + request_scan_collection(ask);
    update scan_collections set created_at = created_at - interval '2 minutes';
  end loop;
  if n <> 8 then raise exception 'expected 8 tries, got %', n; end if;

  -- A session saved by the app before this, or in any odd shape, is harmless.
  delete from scan_collections;
  update class_scan_sessions set state = '{"progress":null}' where teacher_id = t;
  if request_scan_collection(ask) <> 0 then raise exception 'null progress'; end if;
  update class_scan_sessions set state = '{"progress":{"scanId":null,"jobs":"x"}}' where teacher_id = t;
  if request_scan_collection(ask) <> 0 then raise exception 'odd jobs'; end if;

  -- Deleting the scan or the account takes the row with it.
  insert into scan_collections (scan_id, teacher_id, assessment_id) values (job, t, 'a1'), (second, t, 'a1');
  insert into scan_seen_fits (scan_id, teacher_id, assessment_id, fits) values (job, t, 'a1', '{}'), (second, t, 'a1', '{}');
  delete from scans where id = second;
  delete from auth.users where id = t;
  if exists (select 1 from scan_collections) or exists (select 1 from scan_seen_fits) then raise exception 'left behind after deletion'; end if;
end $$;
select 'Background collector: right jobs, one use per token, nothing kept after a save, 8 tries at most.';
rollback;
