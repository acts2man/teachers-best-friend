// An admin change to an account that does not exist is refused and leaves no
// audit line, and a support message has a longest length. Runs the real
// migration on a scratch Postgres with only the tables these functions touch.
// Made-up ids only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const MIGRATION = "supabase/migrations/20261222100000_missing_accounts_and_long_support_messages.sql";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const TEACHER = "22222222-2222-4222-8222-222222222222";
const NOBODY = "33333333-3333-4333-8333-333333333333";

const pg = startScratchPg();
test.after(() => pg.stop());
const run = (text) => {
  const r = pg.sql(text);
  assert.ok(r.ok, r.err);
  return r.out;
};
const refused = (text, code) => {
  const r = pg.sql(text);
  assert.equal(r.ok, false, `expected ${code}: ${text}`);
  assert.match(r.err, new RegExp(code));
};
const logged = () => run("select count(*) from public.admin_audit");

run(`
  create schema auth;
  create function auth.uid() returns uuid language sql as $$ select '${TEACHER}'::uuid $$;
  create table auth.users (id uuid primary key, banned_until timestamptz);
  create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid);
  insert into auth.users (id) values ('${ADMIN}'), ('${TEACHER}');
  create table public.profiles (id uuid primary key, status text default 'active', status_reason text,
    is_admin boolean default false, is_app_manager boolean default false, updated_at timestamptz);
  create table public.subscriptions (teacher_id uuid primary key, plan_id text, updated_at timestamptz);
  create table public.admin_audit (action text, target text, detail jsonb);
  create table public.support_tickets (id uuid primary key default gen_random_uuid(), ticket_ref text default 'T-1',
    teacher_id uuid, subject text, category text, priority text, body text, status text default 'open');
  create table public.support_messages (ticket_id uuid, teacher_id uuid, author text, body text);
  create function public.is_admin(p uuid) returns boolean language sql as $$ select p = '${ADMIN}' $$;
  create function public.is_app_manager(p uuid) returns boolean language sql as $$ select p = '${ADMIN}' $$;
  create function public.can_open_support_ticket() returns boolean language sql as $$ select true $$;
  create function public.admin_log(uuid, p_action text, text, p_target text, p_detail jsonb) returns void
    language sql as $$ insert into public.admin_audit values (p_action, p_target, p_detail) $$;
  insert into public.profiles (id) values ('${ADMIN}'), ('${TEACHER}');
  insert into public.subscriptions values ('${TEACHER}', 'free');
`);
pg.file(MIGRATION);
pg.file("supabase/migrations/20261222140000_deactivated_accounts_cannot_sign_in.sql");

const changes = (id) => [
  `select public.admin_set_status('${ADMIN}', '${id}', 'suspended', 'test')`,
  `select public.admin_set_plan('${ADMIN}', '${id}', 'beta', 'test')`,
  `select public.admin_set_admin('${ADMIN}', '${id}', true)`,
  `select public.admin_set_app_manager('${ADMIN}', '${id}', true)`,
];

test("a change to an account that does not exist is refused and not logged", () => {
  for (const sql of changes(NOBODY)) refused(sql, "NO_SUCH_ACCOUNT");
  assert.equal(logged(), "0");
});

test("the same changes to a real account are made and logged with what was there before", () => {
  for (const sql of changes(TEACHER)) run(sql);
  assert.equal(
    run(`select status, is_admin, is_app_manager, (select plan_id from public.subscriptions) from public.profiles where id = '${TEACHER}'`),
    "suspended|t|t|beta",
  );
  assert.equal(logged(), "4");
  assert.equal(run("select detail->>'from' from public.admin_audit where action = 'set_status'"), "active");
  assert.equal(run("select detail->>'from' from public.admin_audit where action = 'set_plan'"), "free");
});

test("someone who is not an admin is still told so first, whoever the account is", () => {
  for (const sql of [...changes(NOBODY), ...changes(TEACHER)])
    refused(sql.replace(ADMIN, TEACHER), "NOT_ADMIN|NOT_APP_MANAGER");
});

test("a support message of 10,000 characters is kept, one more is refused, on a new ticket and on a reply", () => {
  const open = (n) => `select id from public.open_support_ticket('Help', repeat('x', ${n}))`;
  const id = run(open(10000));
  refused(open(10001), "BODY_TOO_LONG");
  refused(open(0), "INVALID_BODY");
  run(`select public.reply_support_ticket('${id}', repeat('x', 10000))`);
  refused(`select public.reply_support_ticket('${id}', repeat('x', 10001))`, "BODY_TOO_LONG");
  assert.equal(run("select count(*) from public.support_tickets"), "1");
  assert.equal(run("select count(*) from public.support_messages"), "2");
});

test("the category, which only a direct call can stretch, has a longest length too", () => {
  refused(`select public.open_support_ticket('Help', 'hi', repeat('x', 101))`, "INVALID_CATEGORY");
  run(`select public.open_support_ticket('Help', 'hi', 'grading')`);
  run(`select public.open_support_ticket('Help', 'hi', null)`);
});

test("the form stops at the same length, and has words for the refusal", () => {
  const client = readFileSync("lib/support-client.ts", "utf8");
  assert.match(client, /MAX_MESSAGE = 10_000/);
  assert.match(client, /BODY_TOO_LONG/);
  const form = readFileSync("components/teacher-support.tsx", "utf8");
  assert.equal(form.match(/<textarea/g).length, form.match(/maxLength=\{MAX_MESSAGE\}/g).length);
});

test("a deactivated account cannot sign in, and any other status lets it back", () => {
  const set = (status, id = TEACHER) => `select public.admin_set_status('${ADMIN}', '${id}', '${status}', 'test')`;
  const shut = (id = TEACHER) => run(`select coalesce(banned_until > now() + interval '50 years', false) from auth.users where id = '${id}'`);
  const sessions = (id = TEACHER) => run(`select count(*) from auth.sessions where user_id = '${id}'`);
  run(`insert into auth.sessions (user_id) values ('${TEACHER}'), ('${TEACHER}'), ('${ADMIN}')`);

  run(set("suspended"));
  assert.deepEqual([shut(), sessions()], ["f", "2"], "suspended can still sign in");
  run(set("deactivated"));
  assert.deepEqual([shut(), sessions()], ["t", "0"], "deactivated is signed out and shut out");
  assert.deepEqual([shut(ADMIN), sessions(ADMIN)], ["f", "1"], "and nobody else is");
  for (const back of ["active", "suspended"]) {
    run(set("deactivated"));
    run(set(back));
    assert.equal(shut(), "f", back);
  }
  run(`update auth.users set banned_until = now() + interval '99 years' where id = '${TEACHER}'`);
  run(set("active"));
  assert.equal(shut(), "t", "a block set by hand is left alone");
  refused(set("deactivated", ADMIN), "CANNOT_SUSPEND_SELF");
  assert.equal(shut(ADMIN), "f");
});
