// Three ways past the limits on AI use (readiness audit, 22 Dec 2026), against
// the real SQL in a scratch Postgres. Each is shown to WORK on the functions as
// they were, then to FAIL once the migration is applied. Made-up ids only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const DIR = "supabase/migrations/";
const MIGRATION = "20261222004031_spend_holds_expired_reservations_large_saves.sql";
const T = "11111111-1111-4111-8111-111111111111";

/** The last whole definition of a function before the migration under test. */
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
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create type public.scan_status as enum ('queued', 'analyzing', 'complete', 'failed', 'canceled');
create table public.plans (id text primary key, scan_quota int, daily_cost_cap_usd numeric);
create table public.subscriptions (teacher_id uuid primary key, plan_id text, status text default 'active',
  
  current_period_start date not null default date_trunc('month', now())::date,
  current_period_end date not null default (date_trunc('month', now()) + interval '1 month')::date);
create table public.platform_settings (key text primary key, value numeric);
create table public.scans (id uuid primary key default gen_random_uuid(), teacher_id uuid not null, status public.scan_status not null,
  error text, provider_response_id text, cost_usd numeric not null default 0, created_at timestamptz not null default now());
create table public.teacher_uploads (id uuid primary key default gen_random_uuid(), owner_id uuid not null, page_count int not null default 1, content_sha256 text);
create table public.page_charges (id uuid primary key default gen_random_uuid(), teacher_id uuid not null, upload_id uuid,
  content_sha256 text not null, pages int not null, mode text not null, reserved_at timestamptz not null default now(),
  confirmed_at timestamptz, released_at timestamptz, unique (teacher_id, content_sha256));
create function public.sync_workspace_if_revision(uuid, jsonb, bigint) returns bigint language sql as $$ select 1::bigint $$;
create function public.get_workspace_json(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
insert into public.plans values ('free', 36, 0.50);
insert into public.platform_settings values ('daily_platform_cost_cap_usd', 25);
insert into public.subscriptions (teacher_id, plan_id) values ('${T}', 'free');
`;

let pg;
const sql = (text) => {
  const r = pg.sql(text);
  assert.ok(r.ok, r.err);
  return r.out;
};
const spent = () => Number(sql(`select spent_usd from public.spend_gate('${T}')`));
const blocked = () => sql(`select blocked || ' ' || coalesce(reason, '') from public.spend_gate('${T}')`).trim();
const scans = (n, over = {}) => {
  const s = { status: "'analyzing'", error: "null", provider_response_id: "'resp'", cost_usd: "0", created_at: "now()", ...over };
  sql(`insert into public.scans (teacher_id, ${Object.keys(s)}) select '${T}', ${Object.values(s)} from generate_series(1, ${n})`);
};
const pages = (n, tag) => sql(`insert into public.teacher_uploads (owner_id, content_sha256) select '${T}', '${tag}' || g from generate_series(1, ${n}) g`);
const charge = (tag, limit = 1000) =>
  pg.sql(`select * from public.charge_pages('${T}', (select array_agg(id) from (select id from public.teacher_uploads where content_sha256 like '${tag}%' limit ${limit}) u), 'class_scan')`);
const age = () => sql("update public.page_charges set reserved_at = now() - interval '121 minutes' where confirmed_at is null");
const used = () => Number(sql(`select public.current_period_scan_count('${T}')`));
const reset = () => sql("truncate public.scans, public.page_charges, public.teacher_uploads");
// "Today" is the Pacific day, so a scan made "20 minutes ago" just after
// midnight there belongs to yesterday. Ages are measured from inside today.
const old = "greatest(now() - interval '20 minutes', (date_trunc('day', now() at time zone 'America/Los_Angeles')) at time zone 'America/Los_Angeles')";
const oldEnough = () => sql(`select ${old} < now() - interval '15 minutes'`) === "t";

test.before(() => {
  pg = startScratchPg();
  sql(SCHEMA);
  for (const f of ["period_window", "effective_period", "current_period_scan_count", "charge_pages", "confirm_pages", "release_pages", "spend_gate"]) sql(definition(f));
});
test.after(() => pg?.stop());

test("before: jobs nobody collected cost nothing, and a stale reservation is free", () => {
  scans(500);
  assert.equal(spent(), 0);
  assert.equal(blocked(), "false");
  reset();
  pages(36, "a"); pages(24, "b");
  assert.ok(charge("a").ok);
  age();
  assert.ok(charge("b").ok);
  assert.ok(charge("a").ok, "60 pages on a 36-credit plan");
  reset();
  pages(1, "a");
  charge("a"); settle("release", "a"); settle("confirm", "a");
  assert.equal(used(), 0, "released, graded anyway, and never charged");
  reset();
});

test("the migration applies, and applying it twice changes nothing more", () => {
  pg.file(DIR + MIGRATION);
  const bodies = () => sql("select md5(string_agg(prosrc, '' order by proname)) from pg_proc where pronamespace = 'public'::regnamespace");
  const once = bodies();
  pg.file(DIR + MIGRATION);
  assert.equal(bodies(), once);
});

test("a started job counts as an estimate until its real cost is known", (t) => {
  reset();
  scans(20);
  assert.equal(spent(), 0.05, "a full 20 running at once holds a tenth of the free cap");
  assert.equal(blocked(), "false");
  sql("update public.scans set status = 'complete', cost_usd = 0.002");
  assert.equal(spent(), 0.04, "the measured cost replaces the estimate");
  reset();
  if (!oldEnough()) return t.skip("within 15 minutes of midnight Pacific");
  scans(50, { created_at: old });
  assert.equal(spent(), 0.5);
  assert.equal(blocked(), "true teacher");
});

test("a job that never reached the provider, or that the provider failed, counts nothing", () => {
  reset();
  scans(500, { provider_response_id: "null" });
  scans(500, { status: "'failed'", error: "'failed — The analysis couldn’t be completed.'" });
  assert.equal(spent(), 0);
  scans(1, { status: "'failed'", error: "'This took too long to collect — please run it again; you weren''t charged.'" });
  assert.equal(spent(), 0.01, "one that ran but expired before collection did cost us");
  // The migration knows that job by the route's own words.
  assert.match(readFileSync("app/api/analyze/[scanId]/route.ts", "utf8"), /const message = "This took too long to collect/);
});

test("the platform's own cap counts uncollected jobs too", () => {
  reset();
  sql(`insert into public.scans (teacher_id, status, provider_response_id, cost_usd) values (gen_random_uuid(), 'complete', 'r', 24.999)`);
  assert.equal(blocked(), "false");
  sql(`insert into public.scans (teacher_id, status, provider_response_id) values (gen_random_uuid(), 'analyzing', 'r')`);
  assert.equal(blocked(), "true platform");
});

test("a reservation that aged out is checked against the plan again", () => {
  reset();
  pages(36, "a"); pages(24, "b");
  assert.ok(charge("a").ok);
  age();
  assert.ok(charge("b").ok, "the aged-out 36 no longer hold the plan");
  const again = charge("a");
  assert.equal(again.ok, false);
  assert.match(again.err, /SCAN_QUOTA_EXCEEDED: needed 36 remaining 12/);
  assert.equal(charge("a", 12).out, "12|0|36|36|0", "what still fits is reserved afresh");
  assert.equal(used(), 36);
  assert.equal(sql("select count(*) from public.page_charges"), "60", "on the same rows, never a second one");
});

const settle = (what, tag) => sql(`select public.${what}_pages('${T}', (select array_agg(id) from public.teacher_uploads where content_sha256 like '${tag}%'))`);
test("pages handed back and then graded anyway are charged, once", () => {
  reset();
  pages(3, "a");
  charge("a");
  assert.equal(settle("release", "a"), "3");
  assert.equal(used(), 0);
  assert.equal(settle("confirm", "a"), "3");
  assert.equal(used(), 3);
  assert.equal(settle("release", "a"), "0", "graded pages are never handed back");
  assert.equal(settle("confirm", "a"), "0");
  // A lesson credit refunded after delivery stays refunded.
  sql("update public.page_charges set released_at = now()");
  assert.equal(settle("confirm", "a"), "0");
  assert.equal(used(), 0);
});

test("a generated lesson's aged-out charge is checked against the plan again too", () => {
  reset();
  const gen = () => pg.sql(`select * from public.charge_pages('${T}', null, 'lesson', 'gen:x')`);
  assert.equal(gen().out, "1|0|1|36|35");
  assert.equal(gen().out, "0|1|1|36|35");
  age();
  pages(36, "a");
  assert.ok(charge("a").ok);
  assert.match(gen().err, /SCAN_QUOTA_EXCEEDED: needed 1 remaining 0/);
});

test("a graded page stays paid however old, and a live reservation is not charged twice", () => {
  reset();
  pages(2, "a");
  assert.equal(charge("a").out, "2|0|2|36|34");
  assert.equal(charge("a").out, "0|2|2|36|34");
  sql("update public.page_charges set confirmed_at = now(), reserved_at = now() - interval '90 days'");
  assert.equal(charge("a").out, "0|2|0|36|36");
});

test("the save and the load, and nothing else, may run past the API's 8 seconds", () => {
  assert.equal(
    sql("select string_agg(proname, ',' order by proname) from pg_proc where 'statement_timeout=30s' = any(proconfig)"),
    "get_workspace_json,sync_workspace_if_revision",
  );
});
