// Tenant isolation and the AI burst cap, proven against the real SQL.
//
// A scratch Postgres gets production's own rules for the tables involved --
// the grants, the RLS policies and the trigger/check functions, copied from
// the live catalog read-only on 15 Dec 2026 (pg_policies, pg_get_functiondef,
// information_schema.column_privileges) -- then the attacks are run as the
// `authenticated` role with a teacher's JWT claims, the way PostgREST runs a
// browser's request. Each attack is shown to WORK on the rules as they were,
// then to FAIL once supabase/migrations/20261215200000 is applied. Made-up
// ids only; no production data.
import test from "node:test";
import assert from "node:assert/strict";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"; // the attacker: a plain teacher
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"; // the victim
const MIGRATION = "supabase/migrations/20261215200000_close_tenant_isolation_and_burst_gaps.sql";

// Production's rules for these tables, as read on 15 Dec 2026. Columns are the
// ones the policies, triggers and functions touch. Grants are Supabase's
// default (ALL to anon and authenticated), which is what production shows.
const SCHEMA = `
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create table public.plans (id text primary key, scan_quota int, daily_cost_cap_usd numeric, price_cents int, active boolean default true);
create table public.subscriptions (teacher_id uuid primary key, plan_id text default 'free', status text default 'active');
create table public.platform_settings (key text primary key, value numeric);
create table public.profiles (id uuid primary key, email text, full_name text, is_admin boolean not null default false,
  is_app_manager boolean not null default false, status text not null default 'active', status_reason text, internal_notes text);
create table public.students (id uuid primary key default gen_random_uuid(), teacher_id uuid not null, display_label text);
create table public.scans (id uuid primary key default gen_random_uuid(), teacher_id uuid not null, status text not null default 'queued',
  stage text, billable boolean default true, billing_period date, cost_usd numeric default 0, created_at timestamptz not null default now(),
  completed_at timestamptz, extract_model text, reteach_model text, extract_input_tokens int default 0, extract_cached_input_tokens int default 0,
  extract_output_tokens int default 0, reteach_input_tokens int default 0, reteach_cached_input_tokens int default 0,
  reteach_output_tokens int default 0, library_hits int default 0, library_misses int default 0);
create table public.teacher_uploads (id uuid primary key, owner_id uuid not null, name text, object_path text not null, mime text, size int,
  created_at timestamptz default now(), expires_at timestamptz default (now() + interval '14 days'), purged_at timestamptz,
  page_count int default 1, content_sha256 text, superseded_by uuid);
create table public.uploads (id uuid primary key default gen_random_uuid(), teacher_id uuid not null, bucket_id text default 'teacher-documents',
  object_path text not null, expires_at timestamptz default (now() + interval '14 days'), purged_at timestamptz);

grant all on all tables in schema public to anon, authenticated;
alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.scans enable row level security;
alter table public.teacher_uploads enable row level security;
alter table public.uploads enable row level security;
alter table public.subscriptions enable row level security;

create policy profiles_own_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_own_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy students_own_select on public.students for select to authenticated using (teacher_id = (select auth.uid()));
create policy students_own_update on public.students for update to authenticated using (teacher_id = (select auth.uid())) with check (teacher_id = (select auth.uid()));
create policy students_own_insert on public.students for insert to authenticated with check (teacher_id = (select auth.uid()));
create policy scans_own_select on public.scans for select to authenticated using (teacher_id = (select auth.uid()));
create policy scans_own_insert on public.scans for insert to authenticated with check (teacher_id = (select auth.uid()));
create policy scans_own_delete on public.scans for delete to authenticated using (teacher_id = (select auth.uid()));
create policy "Teachers read own uploads" on public.teacher_uploads for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Teachers create own uploads" on public.teacher_uploads for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Teachers delete own uploads" on public.teacher_uploads for delete to authenticated using ((select auth.uid()) = owner_id);
create policy uploads_own_select on public.uploads for select to authenticated using (teacher_id = (select auth.uid()));
create policy uploads_own_insert on public.uploads for insert to authenticated with check (teacher_id = (select auth.uid()));
create policy uploads_own_update on public.uploads for update to authenticated using (teacher_id = (select auth.uid())) with check (teacher_id = (select auth.uid()));
create policy subscriptions_own_select on public.subscriptions for select to authenticated using (teacher_id = (select auth.uid()));

-- Verbatim from production.
create function public.guard_profile_self_update() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is not null then
    new.is_admin      := old.is_admin;
    new.status        := old.status;
    new.status_reason := old.status_reason;
    new.internal_notes:= old.internal_notes;
  end if;
  return new;
end; $f$;
create trigger profiles_guard_self before update on public.profiles for each row execute function public.guard_profile_self_update();

create function public.can_impersonate(p_user uuid) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select coalesce(
    (select (is_admin or is_app_manager) and status = 'active'
       from public.profiles where id = p_user),
    false);
$f$;

create function public.guard_scan_insert() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is not null then
    new.billable := true; new.billing_period := date_trunc('month', now())::date; new.status := 'queued';
    new.cost_usd := 0; new.extract_model := null; new.reteach_model := null; new.completed_at := null;
  end if;
  return new;
end; $f$;
create trigger scans_guard_insert before insert on public.scans for each row execute function public.guard_scan_insert();

create function public.teacher_uploads_require_hash() returns trigger language plpgsql set search_path to 'public' as $f$
begin
  if new.content_sha256 is null then raise exception 'teacher_uploads.content_sha256 is required'; end if;
  return new;
end $f$;
create trigger teacher_uploads_require_hash before insert on public.teacher_uploads for each row execute function public.teacher_uploads_require_hash();

-- spend_gate, verbatim from production.
create function public.spend_gate(p_teacher uuid, p_exempt boolean default false)
 returns table(blocked boolean, reason text, cap_usd numeric, spent_usd numeric) language plpgsql stable security definer set search_path to 'public' as $f$
declare
  v_today date := (now() at time zone 'America/Los_Angeles')::date;
  v_from timestamptz := (v_today::timestamp) at time zone 'America/Los_Angeles';
  v_to timestamptz := ((v_today + 1)::timestamp) at time zone 'America/Los_Angeles';
  v_platform_cap numeric; v_platform_spent numeric; v_teacher_cap numeric; v_teacher_spent numeric;
begin
  select value into v_platform_cap from public.platform_settings where key = 'daily_platform_cost_cap_usd';
  select coalesce(sum(s.cost_usd), 0) into v_platform_spent from public.scans s where s.created_at >= v_from and s.created_at < v_to;
  if v_platform_cap is not null and v_platform_spent >= v_platform_cap then
    return query select true, 'platform'::text, v_platform_cap, v_platform_spent; return;
  end if;
  if p_exempt then return query select false, null::text, v_platform_cap, v_platform_spent; return; end if;
  select p.daily_cost_cap_usd into v_teacher_cap from public.subscriptions sub join public.plans p on p.id = sub.plan_id where sub.teacher_id = p_teacher;
  if v_teacher_cap is null then return query select false, null::text, null::numeric, null::numeric; return; end if;
  select coalesce(sum(s.cost_usd), 0) into v_teacher_spent from public.scans s where s.teacher_id = p_teacher and s.created_at >= v_from and s.created_at < v_to;
  if v_teacher_spent >= v_teacher_cap then return query select true, 'teacher'::text, v_teacher_cap, v_teacher_spent; return; end if;
  return query select false, null::text, v_teacher_cap, v_teacher_spent;
end; $f$;

insert into public.plans values ('free', 36, 0.50, 0, true);
insert into public.platform_settings values ('daily_platform_cost_cap_usd', 25);
insert into public.profiles (id, email) values ('${A}', 'a@example.test'), ('${B}', 'b@example.test');
insert into public.subscriptions (teacher_id) values ('${A}'), ('${B}');
insert into public.students (teacher_id, display_label) values ('${B}', 'Ana'), ('${B}', 'Ben');
`;

/** Runs SQL as PostgREST would for a signed-in teacher. */
const asTeacher = (who, body) =>
  `set role authenticated;\nselect set_config('request.jwt.claims', '{"sub":"${who}","role":"authenticated"}', false) \\g /dev/null\n${body}\nreset role;\nselect set_config('request.jwt.claims', '', false) \\g /dev/null\n`;

let pg;
const q = (sql) => {
  const r = pg.sql(sql);
  return r;
};
const one = (sql) => {
  const r = q(sql);
  assert.ok(r.ok, r.err);
  return r.out;
};

test.before(() => {
  pg = startScratchPg();
  one(SCHEMA);
});
test.after(() => pg?.stop());

// ---- Before the migration: each attack works on production's rules. ----

test("before: a teacher can make themselves an app manager, and so view any account", () => {
  one(asTeacher(A, "update public.profiles set is_app_manager = true, is_admin = true where id = auth.uid();"));
  assert.equal(one(`select public.can_impersonate('${A}');`), "t");
  // is_admin was pinned by the guard; is_app_manager was not.
  assert.equal(one(`select is_admin from public.profiles where id = '${A}';`), "f");
  one(`update public.profiles set is_app_manager = false where id = '${A}';`);
});

test("before: a teacher can delete their own scans and wipe today's spend", () => {
  one(`insert into public.scans (teacher_id, status, cost_usd) values ('${A}', 'complete', 0.60);`);
  assert.equal(one(`select blocked from public.spend_gate('${A}');`), "t");
  one(asTeacher(A, "delete from public.scans where teacher_id = auth.uid();"));
  assert.equal(one(`select blocked from public.spend_gate('${A}');`), "f");
});

test("before: a teacher can file a row naming another teacher's photo, due for purge", () => {
  one(asTeacher(A, `insert into public.teacher_uploads (id, owner_id, object_path, content_sha256, expires_at)
     values ('11111111-1111-4111-8111-111111111111', auth.uid(), '${B}/victim-photo', 'x', now() - interval '1 day');`));
  one(asTeacher(A, `insert into public.uploads (teacher_id, object_path, expires_at)
     values (auth.uid(), '${B}/victim-legacy', now() - interval '1 day');`));
  // What the purge (service role) would remove next:
  const due = one(`select object_path from public.teacher_uploads where purged_at is null and expires_at <= now()
                   union all select object_path from public.uploads where purged_at is null and expires_at <= now() order by 1;`);
  assert.equal(due, `${B}/victim-legacy\n${B}/victim-photo`);
  one(`delete from public.teacher_uploads; delete from public.uploads;`);
});

test("before: nothing limits how many scans one teacher has running", () => {
  one(`insert into public.scans (teacher_id, status) select '${A}', 'queued' from generate_series(1, 50);`);
  assert.equal(one(`select count(*) from public.scans where teacher_id = '${A}';`), "50");
  one(`delete from public.scans;`);
});

// ---- The migration. ----

test("the migration applies, twice", () => {
  pg.file(MIGRATION);
  pg.file(MIGRATION);
});

// ---- After: every attack is refused; the app's own paths still work. ----

test("after: a teacher can no longer change their own profile at all", () => {
  const r = q(asTeacher(A, "update public.profiles set is_app_manager = true where id = auth.uid();"));
  assert.ok(!r.ok && /permission denied/.test(r.err), r.err || r.out);
  assert.equal(one(`select public.can_impersonate('${A}');`), "f");
  // Reading their own profile (the app does) still works.
  assert.equal(one(asTeacher(A, "select email from public.profiles;")), "a@example.test");
});

test("after: a teacher can read their scans but not add, change or delete them", () => {
  one(`insert into public.scans (teacher_id, status, cost_usd) values ('${A}', 'complete', 0.60);`);
  for (const sql of [
    "delete from public.scans where teacher_id = auth.uid();",
    "update public.scans set cost_usd = 0 where teacher_id = auth.uid();",
    "insert into public.scans (teacher_id) values (auth.uid());",
  ]) {
    const r = q(asTeacher(A, sql));
    assert.ok(!r.ok && /permission denied/.test(r.err), `${sql}\n${r.err || r.out}`);
  }
  assert.equal(one(asTeacher(A, "select count(*) from public.scans;")), "1");
  assert.equal(one(`select blocked from public.spend_gate('${A}');`), "t");
  one(`delete from public.scans;`);
});

test("after: an upload row can only name the owner's own file, and keeps the 14-day clock", () => {
  const forged = q(asTeacher(A, `insert into public.teacher_uploads (id, owner_id, object_path, content_sha256)
     values ('11111111-1111-4111-8111-111111111111', auth.uid(), '${B}/victim-photo', 'x');`));
  assert.ok(!forged.ok && /teacher_uploads_path_is_owners/.test(forged.err), forged.err || forged.out);
  const sideways = q(asTeacher(A, `insert into public.teacher_uploads (id, owner_id, object_path, content_sha256)
     values ('11111111-1111-4111-8111-111111111111', auth.uid(), '${A}/../${B}/victim-photo', 'x');`));
  assert.ok(!sideways.ok && /teacher_uploads_path_is_owners/.test(sideways.err), sideways.err || sideways.out);
  // saveDocument's own insert (<owner>/<id>) still works, and a past or
  // far-future expires_at from the caller is replaced by 14 days.
  const id = "22222222-2222-4222-8222-222222222222";
  one(asTeacher(A, `insert into public.teacher_uploads (id, owner_id, object_path, content_sha256, expires_at, purged_at)
     values ('${id}', auth.uid(), '${A}/${id}', 'x', now() + interval '10 years', now());`));
  assert.equal(
    one(`select (expires_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour') and purged_at is null from public.teacher_uploads where id = '${id}';`),
    "t",
  );
  // The legacy table is closed to teachers.
  const legacy = q(asTeacher(A, `insert into public.uploads (teacher_id, object_path) values (auth.uid(), '${A}/x');`));
  assert.ok(!legacy.ok && /permission denied/.test(legacy.err), legacy.err || legacy.out);
  // The service role (no JWT) is held to the path rule too.
  const svc = q(`insert into public.uploads (teacher_id, object_path) values ('${A}', '${B}/x');`);
  assert.ok(!svc.ok && /uploads_path_is_owners/.test(svc.err), svc.err || svc.out);
  one(`delete from public.teacher_uploads;`);
});

test("after: one teacher can have 20 analyses running, not 21; others are unaffected", () => {
  one(`insert into public.scans (teacher_id, status) select '${A}', 'queued' from generate_series(1, 20);`);
  const over = q(`insert into public.scans (teacher_id, status) values ('${A}', 'queued');`);
  assert.ok(!over.ok && /TOO_MANY_IN_FLIGHT/.test(over.err), over.err || over.out);
  // Another teacher is not held up by A's.
  one(`insert into public.scans (teacher_id, status) values ('${B}', 'queued');`);
  // Finished work stops counting.
  one(`update public.scans set status = 'complete' where id in (select id from public.scans where teacher_id = '${A}' limit 1);`);
  one(`insert into public.scans (teacher_id, status) values ('${A}', 'analyzing');`);
  // A row stuck for more than 15 minutes stops counting too.
  one(`update public.scans set created_at = now() - interval '16 minutes' where id in (select id from public.scans where teacher_id = '${A}' and status = 'queued' limit 1);`);
  one(`insert into public.scans (teacher_id, status) values ('${A}', 'queued');`);
  // A row inserted already settled (no app path does this; create_scan opens
  // every scan as queued) is not counted or capped.
  one(`insert into public.scans (teacher_id, status) values ('${A}', 'complete');`);
  one(`delete from public.scans;`);
});

test("before and after: a teacher never sees or changes another teacher's students", () => {
  assert.equal(one(asTeacher(A, "select count(*) from public.students;")), "0");
  const r = one(asTeacher(A, "with u as (update public.students set display_label = 'x' returning 1) select count(*) from u;"));
  assert.equal(r, "0");
  const ins = q(asTeacher(A, `insert into public.students (teacher_id, display_label) values ('${B}', 'planted');`));
  assert.ok(!ins.ok && /row-level security/.test(ins.err), ins.err || ins.out);
});

test("after: two opens at the same moment count each other (the advisory lock)", async () => {
  // 19 running. Session 1 opens the 20th and holds its transaction open;
  // session 2 opens another meanwhile. Without the lock, session 2 would count
  // 19 committed rows and get in as a 21st.
  one(`insert into public.scans (teacher_id, status) select '${A}', 'queued' from generate_series(1, 19);`);
  const first = pg.sqlAsync(`begin; insert into public.scans (teacher_id, status) values ('${A}', 'queued'); select pg_sleep(1.5); commit;`);
  await new Promise((r) => setTimeout(r, 400));
  const second = await pg.sqlAsync(`insert into public.scans (teacher_id, status) values ('${A}', 'queued');`);
  const firstDone = await first;
  assert.ok(firstDone.ok, firstDone.err);
  assert.ok(!second.ok && /TOO_MANY_IN_FLIGHT/.test(second.err), second.err || second.out);
  assert.equal(one(`select count(*) from public.scans where teacher_id = '${A}';`), "20");
  one(`delete from public.scans;`);
});

test("after: a refused open leaves no page charge behind", () => {
  // create_scan charges pages, then inserts the scan, in one transaction. A
  // stand-in with the same shape: the cap's exception must undo the charge.
  one(`create table public.page_charges_stub (teacher_id uuid, pages int);
       create function public.open_scan_stub(p_teacher uuid) returns void language plpgsql security definer set search_path = public as $f$
       begin
         insert into public.page_charges_stub values (p_teacher, 3);
         insert into public.scans (teacher_id, status) values (p_teacher, 'queued');
       end $f$;`);
  one(`insert into public.scans (teacher_id, status) select '${A}', 'queued' from generate_series(1, 20);`);
  const r = q(`select public.open_scan_stub('${A}');`);
  assert.ok(!r.ok && /TOO_MANY_IN_FLIGHT/.test(r.err), r.err || r.out);
  assert.equal(one(`select count(*) from public.page_charges_stub;`), "0");
  one(`delete from public.scans;`);
});
