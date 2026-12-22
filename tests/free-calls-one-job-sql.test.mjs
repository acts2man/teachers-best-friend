// Free requests need something paid behind them, and the same request sent
// several times at once is one AI job (readiness audit, D-8 and D-9). Run
// against the real SQL in a scratch Postgres. Made-up ids only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const DIR = "supabase/migrations/";
const MIGRATION = "20261222080000_free_calls_and_one_job_per_request.sql";
const T = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const RUN = "33333333-3333-4333-8333-333333333333";

/** The last whole definition of a function in the migrations. */
function definition(name) {
  let found = null;
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".sql") && f < MIGRATION).sort()) {
    const text = readFileSync(DIR + f, "utf8");
    const at = new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\(`, "i").exec(text);
    if (!at) continue;
    const tag = /\$[a-z_]*\$/i.exec(text.slice(at.index));
    const open = at.index + tag.index + tag[0].length;
    found = text.slice(at.index, text.indexOf(tag[0], open) + tag[0].length) + ";";
  }
  assert.ok(found, name);
  return found;
}

const SCHEMA = `
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create schema cron;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ insert into cron.job values (a, b, c); select 1::bigint $$;
create type public.scan_status as enum ('queued', 'analyzing', 'complete', 'failed', 'canceled');
create table public.profiles (id uuid primary key, status text);
create table public.plans (id text primary key, scan_quota int);
create table public.subscriptions (teacher_id uuid primary key, plan_id text, status text default 'active',
  current_period_start date not null default date_trunc('month', now())::date,
  current_period_end date not null default (date_trunc('month', now()) + interval '1 month')::date);
create table public.scans (id uuid primary key default gen_random_uuid(), teacher_id uuid, class_id uuid, student_id uuid, assessment_id uuid,
  billable boolean, status public.scan_status not null, stage text, charge_keys text[], build_ref_start text,
  error text, provider_response_id text, cost_usd numeric not null default 0, created_at timestamptz not null default now());
create table public.teacher_uploads (id uuid primary key default gen_random_uuid(), owner_id uuid not null, page_count int not null default 1, content_sha256 text);
create table public.page_charges (id uuid primary key default gen_random_uuid(), teacher_id uuid not null, upload_id uuid,
  content_sha256 text not null, pages int not null, mode text not null, reserved_at timestamptz not null default now(),
  confirmed_at timestamptz, released_at timestamptz, unique (teacher_id, content_sha256));
insert into public.plans values ('free', 36);
insert into auth.users values ('${T}'), ('${B}');
insert into public.profiles values ('${T}', 'active'), ('${B}', 'active');
insert into public.subscriptions (teacher_id, plan_id) values ('${T}', 'free'), ('${B}', 'free');
`;

let pg;
const sql = (text) => {
  const r = pg.sql(text);
  assert.ok(r.ok, r.err);
  return r.out.trim();
};
const call = ({ who = T, stage, kind = null, key = null, run = null, uploads = "null" }) =>
  `select scan_id || ' ' || joined from public.open_scan(p_teacher => '${who}', p_upload_ids => ${uploads}, p_billable => ${kind === null}, p_stage => '${stage}',
     p_request_key => ${key ? `'${key}'` : "null"}, p_free_kind => ${kind ? `'${kind}'` : "null"}, p_lesson_run => ${run ? `'${run}'` : "null"})`;
const open = (o) => {
  const [id, joined] = sql(call(o)).split(" ");
  return { id, joined: joined === "true" };
};
const refused = (o, why = /FREE_CALL_REFUSED/) => {
  const r = pg.sql(call(o));
  assert.ok(!r.ok && why.test(r.err), r.err || "was accepted: " + r.out);
};
const paid = (pages, over = "now(), null", who = T) =>
  sql(`insert into public.page_charges (teacher_id, content_sha256, pages, mode, confirmed_at, released_at) values ('${who}', gen_random_uuid()::text, ${pages}, 'assignment', ${over})`);
const settle = (id, set) => sql(`update public.scans set ${set} where id = '${id}'`);
const jobs = () => Number(sql("select count(*) from public.scans"));

test.before(() => {
  pg = startScratchPg();
  sql(SCHEMA);
  for (const f of ["period_window", "effective_period", "current_period_scan_count", "charge_pages", "create_scan", "delete_teacher_account"]) sql(definition(f));
  sql(readFileSync(DIR + MIGRATION, "utf8"));
});
test.after(() => pg?.stop?.());
test.beforeEach(() => sql("truncate public.scans, public.page_charges, public.teacher_uploads, public.scan_requests"));

test("with nothing paid, a free request is refused and leaves no row", () => {
  refused({ stage: "key_check", kind: "key_check" });
  refused({ stage: "lesson", kind: "lesson_flow", run: RUN });
  assert.equal(jobs(), 0);
  // Another teacher's pages, a released charge and one that aged out are not payment.
  paid(50, "now(), null", B);
  paid(50, "now(), now()");
  paid(50);
  sql(`update public.page_charges set confirmed_at = null, reserved_at = now() - interval '121 minutes' where teacher_id = '${T}' and released_at is null`);
  refused({ stage: "key_check", kind: "key_check" });
});

test("paid pages earn free help, up to a limit, and a job that cost nothing gives its place back", () => {
  paid(2);
  const ids = Array.from({ length: 26 }, () => open({ stage: "key_check", kind: "key_check" }).id);
  refused({ stage: "key_check", kind: "key_check" });
  settle(ids[0], "status = 'failed'");
  open({ stage: "key_check", kind: "key_check" });
  settle(ids[1], "status = 'failed', cost_usd = 0.01");
  refused({ stage: "key_check", kind: "key_check" });
  // Each kind has its own count: a class set still gets its names read.
  for (let i = 0; i < 60; i++) open({ stage: "name_strip", kind: "name_strip" });
  refused({ stage: "name_strip", kind: "name_strip" });
});

test("questions on a library lesson and names on added essays come before any payment, but not without end", () => {
  for (let i = 0; i < 20; i++) open({ stage: "lesson", kind: "lesson_question" });
  refused({ stage: "lesson", kind: "lesson_question" });
  for (let i = 0; i < 40; i++) open({ stage: "name_strip", kind: "name_strip" });
  refused({ stage: "name_strip", kind: "name_strip" });
});

test("a charged lesson brings its two other versions, and no more", () => {
  const full = open({ stage: "lesson", run: RUN });
  assert.equal(sql(`select public.current_period_scan_count('${T}')`), "1");
  open({ stage: "lesson", kind: "lesson_flow", run: RUN, key: "a" });
  settle(open({ stage: "lesson", kind: "lesson_flow", run: RUN, key: "b" }).id, "status = 'failed'");
  open({ stage: "lesson", kind: "lesson_flow", run: RUN, key: "b" });
  refused({ stage: "lesson", kind: "lesson_flow", run: RUN, key: "c" });
  assert.equal(sql(`select public.current_period_scan_count('${T}')`), "1", "still one credit");
  refused({ who: B, stage: "lesson", kind: "lesson_flow", run: RUN });
  sql(`truncate public.scan_requests; insert into public.scan_requests (scan_id, teacher_id, lesson_run) values ('${full.id}', '${T}', '${RUN}');
       update public.page_charges set released_at = now()`);
  refused({ stage: "lesson", kind: "lesson_flow", run: RUN });
});

test("the same request while it is running is one job", () => {
  const first = open({ stage: "class_scan", key: "k" });
  assert.deepEqual(open({ stage: "class_scan", key: "k" }), { id: first.id, joined: true });
  settle(first.id, "status = 'analyzing', created_at = now() - interval '4 minutes'");
  assert.deepEqual(open({ stage: "class_scan", key: "k" }), { id: first.id, joined: true });
  assert.equal(jobs(), 1);
  // A different request, and the same one from another teacher, are their own jobs.
  assert.equal(open({ stage: "class_scan", key: "other" }).joined, false);
  assert.equal(open({ who: B, stage: "class_scan", key: "k" }).joined, false);
});

test("a finished, failed, hung or never-started job is not joined", () => {
  for (const set of [
    "status = 'complete'",
    "status = 'failed'",
    "status = 'analyzing', created_at = now() - interval '6 minutes'",
    "created_at = now() - interval '31 seconds'",
  ]) {
    sql("truncate public.scans, public.scan_requests, public.page_charges");
    settle(open({ stage: "class_scan", key: "k" }).id, set);
    assert.equal(open({ stage: "class_scan", key: "k" }).joined, false, set);
  }
});

test("five copies arriving at the same moment start one job", async () => {
  const out = await Promise.all(Array.from({ length: 5 }, () => pg.sqlAsync(call({ stage: "class_scan", key: "k" }))));
  assert.ok(out.every((r) => r.ok), JSON.stringify(out));
  assert.equal(new Set(out.map((r) => r.out.trim().split(" ")[0])).size, 1);
  assert.equal(jobs(), 1);
  assert.equal(sql(`select public.current_period_scan_count('${T}')`), "1");
});

test("fingerprints are cleared after an hour, and go with the account", () => {
  const { id } = open({ stage: "class_scan", key: "k" });
  sql("update public.scan_requests set created_at = now() - interval '61 minutes'");
  const fresh = open({ who: B, stage: "class_scan", key: "z" });
  sql(sql("select command from cron.job where jobname = 'forget-request-fingerprints'"));
  assert.equal(sql(`select request_key is null from public.scan_requests where scan_id = '${id}'`), "t");
  assert.equal(sql(`select request_key from public.scan_requests where scan_id = '${fresh.id}'`), "z");
  assert.equal(sql("select prosrc like '%delete from public.scan_requests where teacher_id = p_teacher;%' from pg_proc where proname = 'delete_teacher_account'"), "t");
  sql(`delete from auth.users where id = '${T}'`);
  assert.equal(sql(`select count(*) from public.scan_requests where teacher_id = '${T}'`), "0");
  sql(`insert into auth.users values ('${T}')`);
});

test("only the server can open a scan or read the table", () => {
  for (const role of ["anon", "authenticated"]) {
    assert.equal(sql(`select has_function_privilege('${role}', oid, 'execute') from pg_proc where proname = 'open_scan'`), "f");
    assert.equal(sql(`select has_table_privilege('${role}', 'public.scan_requests', 'select,insert,update,delete')`), "f");
  }
});
