// The Plan and credits page against the real SQL, in a scratch Postgres. The
// breakdown must always add up to the number the server charges against, so
// every case compares it with current_period_scan_count(), the function
// charge_pages refuses on. Made-up ids only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const DIR = "supabase/migrations/";
const MIGRATION = readdirSync(DIR).find((f) => f.endsWith("_credit_summary.sql"));
const T = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

/** The latest whole definition of a function in the migrations. */
function definition(name) {
  let found = null;
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) {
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
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create table public.plans (id text primary key, name text, scan_quota int);
create table public.subscriptions (teacher_id uuid primary key, plan_id text,
  current_period_start date not null, current_period_end date not null);
create table public.page_charges (id uuid primary key default gen_random_uuid(), teacher_id uuid not null,
  content_sha256 text not null default gen_random_uuid()::text, pages int not null, mode text not null,
  reserved_at timestamptz not null default now(), confirmed_at timestamptz, released_at timestamptz);
insert into public.plans values ('beta', 'Beta (comped)', 5000), ('free', 'Free', 36);
insert into public.subscriptions values
  ('${T}', 'free', current_date, (current_date + interval '1 month')::date),
  ('${OTHER}', 'beta', current_date, (current_date + interval '1 month')::date);
`;

let pg;
const sql = (text) => {
  const r = pg.sql(text);
  assert.ok(r.ok, r.err);
  return r.out;
};
const summary = (t = T) => JSON.parse(sql(`select public.credit_summary('${t}')`) || "null");
const counted = (t = T) => Number(sql(`select public.current_period_scan_count('${t}')`));
const row = (pages, mode, over = {}) => {
  const c = { reserved_at: "now()", confirmed_at: "null", released_at: "null", ...over };
  sql(`insert into public.page_charges (teacher_id, pages, mode, ${Object.keys(c)}) values ('${T}', ${pages}, '${mode}', ${Object.values(c)})`);
};
const total = (s) => Object.values(s.by_mode).reduce((a, b) => a + b, 0) + s.held;

test.before(() => {
  pg = startScratchPg();
  sql(SCHEMA);
  for (const f of ["period_window", "effective_period", "current_period_scan_count"]) sql(definition(f));
  pg.file(DIR + MIGRATION);
});
test.after(() => pg?.stop());
test.beforeEach(() => sql("truncate public.page_charges"));

test("a teacher who has used nothing has the whole allowance", () => {
  const s = summary();
  assert.equal(s.plan_name, "Free");
  assert.deepEqual([s.quota, s.used, s.held, s.remaining], [36, 0, 0, 36]);
  assert.deepEqual(s.by_mode, {});
});

test("finished, held, expired and released pages each land in the right place", () => {
  row(4, "class_scan", { confirmed_at: "now()" });
  row(2, "class_scan", { confirmed_at: "now()" });
  row(1, "lesson", { confirmed_at: "now()" });
  row(5, "class_scan"); // running now
  row(9, "class_scan", { reserved_at: "now() - interval '121 minutes'" }); // abandoned
  row(7, "class_scan", { released_at: "now()" }); // given back
  const s = summary();
  assert.deepEqual(s.by_mode, { class_scan: 6, lesson: 1 });
  assert.equal(s.held, 5);
  assert.equal(s.used, 12);
  assert.equal(s.remaining, 24);
  assert.equal(s.used, counted());
  assert.equal(total(s), s.used);
});

test("last period's pages and another teacher's pages are not counted", () => {
  row(8, "class_scan", { reserved_at: "current_date - 3", confirmed_at: "current_date - 3" });
  const s = summary();
  assert.equal(s.used, 0);
  assert.deepEqual(s.by_mode, {});
  row(3, "class_scan", { confirmed_at: "now()" });
  assert.equal(summary().used, 3);
  assert.equal(summary(OTHER).used, 0);
});

test("over the allowance reads as none left, never a negative number", () => {
  row(40, "class_scan", { confirmed_at: "now()" });
  const s = summary();
  assert.equal(s.used, 40);
  assert.equal(s.remaining, 0);
});

test("a stored period that has run out still shows the coming renewal date", () => {
  sql(`update public.subscriptions set current_period_start = (current_date - interval '3 months')::date,
       current_period_end = (current_date - interval '2 months')::date where teacher_id = '${T}'`);
  row(2, "class_scan", { confirmed_at: "now()" });
  const s = summary();
  assert.equal(sql(`select '${s.period_end}'::date > current_date and '${s.period_start}'::date <= current_date`), "t");
  assert.equal(s.used, counted());
  assert.equal(total(s), s.used);
  sql(`update public.subscriptions set current_period_start = current_date, current_period_end = (current_date + interval '1 month')::date where teacher_id = '${T}'`);
});

test("no plan is no summary", () => {
  assert.equal(summary("33333333-3333-4333-8333-333333333333"), null);
});

test("only the server can ask, because it takes any teacher's id", () => {
  for (const r of ["anon", "authenticated"])
    assert.equal(sql(`select has_function_privilege('${r}', 'public.credit_summary(uuid)', 'execute')`), "f", r);
  assert.equal(sql("select has_function_privilege('service_role', 'public.credit_summary(uuid)', 'execute')"), "t");
});
