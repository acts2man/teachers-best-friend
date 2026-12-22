// The production monitor (14 Dec 2026). Proven when:
//   - each database check passes on a clean modelled database and fails when
//     the thing a working cleanup job would have removed is still there, with
//     the right time windows (a photo 25h past its date is fine, 27h is not;
//     catalog scans keep payloads; NULL-stage scans are still counted; old
//     stuck scans from before the lookback do not alert);
//   - failed runs alert at 3 a day and app errors at 10, stuck lesson runs are
//     reported but never alert (they can only be cleared by hand);
//   - a query error, or a table PostgREST cannot see (supabase-js returns no
//     count and no error for that), is a failed check, never a crash or a 0;
//   - the report carries counts only, never row ids or app_events text;
//   - the token gate refuses missing, wrong and too-short tokens;
//   - the site check flags down, unversioned and stale (only after 30 min);
//   - a failure must be seen twice to be reported;
//   - the issue logic opens once, stays quiet while the same things fail,
//     comments when what fails changes, and closes after two clean runs;
//   - database details never reach the public issue, only the check's name.
// Modelled tables and fetches; no real database or network.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import {
  checkSite,
  checkSmoke,
  checkDatabase,
  confirmed,
  decide,
  issueBody,
  fingerprint,
  withCleanRuns,
  PRIVATE_DETAIL,
} from "../scripts/production-monitor.mjs";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
function bundle(entry) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT,
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const { runHealthChecks, monitorTokenState, publicHealth, cached, strictlyHealthy, ANSWER_KEPT_MS } = bundle("lib/production-health.ts");

const NOW = new Date("2026-12-14T21:00:00Z");
const ago = (h) => new Date(NOW.getTime() - h * 3600_000).toISOString();

// A PostgREST-shaped stub over arrays, honouring the filters the checks use.
// `or` is the comma list of `col.not.is.null` the payload check sends.
function modelDb(tables, { failTable, goneTable } = {}) {
  return {
    from(table) {
      return {
        select(cols, opts) {
          let rows = (tables[table] ?? []).slice();
          const q = {
            is: (c, v) => ((rows = rows.filter((r) => (r[c] ?? null) === v)), q),
            eq: (c, v) => ((rows = rows.filter((r) => r[c] === v)), q),
            // SQL semantics: NULL <> 'x' is not true, so NULL rows drop out.
            neq: (c, v) => ((rows = rows.filter((r) => r[c] != null && r[c] !== v)), q),
            not: () => q,
            lt: (c, v) => ((rows = rows.filter((r) => r[c] != null && r[c] < v)), q),
            gte: (c, v) => ((rows = rows.filter((r) => r[c] != null && r[c] >= v)), q),
            // The two shapes the checks send: `col.not.is.null` and
            // `col.is.null` / `col.not.in.(a,b)`. Anything else throws, so a
            // typo in a filter string fails the test instead of passing.
            or: (f) => {
              const parts = f.match(/[a-z_]+\.(?:not\.)?(?:is\.null|in\.\([^)]*\))/g) ?? [];
              if (parts.join(",") !== f) throw new Error(`unmodelled or(): ${f}`);
              const tests = parts.map((p) => {
                const [c, ...rest] = p.split(".");
                const op = rest.join(".");
                if (op === "is.null") return (r) => r[c] == null;
                if (op === "not.is.null") return (r) => r[c] != null;
                const list = /in\.\(([^)]*)\)/.exec(op)[1].split(",");
                // SQL: NULL NOT IN (...) is not true.
                return (r) => r[c] != null && !list.includes(r[c]);
              });
              rows = rows.filter((r) => tests.some((t) => t(r)));
              return q;
            },
            limit: (n) => ((rows = rows.slice(0, n)), q),
            then(res, rej) {
              if (failTable === table) return Promise.resolve({ data: null, count: null, error: { message: "boom" } }).then(res, rej);
              // What supabase-js really returns for a HEAD on a missing table.
              if (goneTable === table) return Promise.resolve({ status: 204, data: null, count: null, error: null }).then(res, rej);
              const out = opts?.head
                ? { data: null, count: rows.length, error: null }
                : { data: rows.map((r) => Object.fromEntries(cols.split(",").map((c) => [c.trim(), r[c.trim()]]))), count: null, error: null };
              return Promise.resolve(out).then(res, rej);
            },
          };
          return q;
        },
      };
    },
  };
}

const byKey = (report) => Object.fromEntries(report.checks.map((c) => [c.key, c]));

test("a clean database passes every check", async () => {
  const db = modelDb({
    teacher_uploads: [{ id: "u1", purged_at: null, expires_at: ago(-24) }, { id: "u2", purged_at: ago(1), expires_at: ago(48) }],
    uploads: [],
    scans: [
      { id: "s1", status: "complete", stage: "class_scan", created_at: ago(100), params: null, result: null, error: null },
      { id: "s2", status: "complete", stage: "catalog", created_at: ago(500), params: {}, result: {}, error: null },
      { id: "s3", status: "analyzing", stage: "name_strip", created_at: ago(24 * 60), params: null, result: null, error: null },
    ],
    app_events: [{ id: 1, event_type: "forced_test", created_at: ago(2) }],
  });
  const r = await runHealthChecks(db, NOW);
  assert.equal(r.ok, true, JSON.stringify(r.checks, null, 1));
  assert.equal(r.checks.length, 10);
});

test("photo cleanup: 25h past the date is fine, 27h is overdue, either table", async () => {
  const ok = await runHealthChecks(modelDb({ teacher_uploads: [{ id: "a", purged_at: null, expires_at: ago(25) }] }), NOW);
  assert.equal(byKey(ok).photo_cleanup.ok, true);
  const bad = await runHealthChecks(
    modelDb({ teacher_uploads: [{ id: "a", purged_at: null, expires_at: ago(27) }], uploads: [{ id: "b", purged_at: null, expires_at: ago(200) }] }),
    NOW,
  );
  assert.equal(byKey(bad).photo_cleanup.ok, false);
  assert.equal(byKey(bad).photo_cleanup.count, 2);
});

test("scan payload cleanup counts NULL-stage rows and skips catalog", async () => {
  const r = await runHealthChecks(
    modelDb({
      scans: [
        { id: "old-null-stage", stage: null, status: "complete", created_at: ago(80), params: null, result: { x: 1 }, error: null },
        { id: "old-graded", stage: "class_scan", status: "complete", created_at: ago(80), params: { y: 1 }, result: null, error: null },
        { id: "catalog", stage: "catalog", status: "complete", created_at: ago(800), params: {}, result: {}, error: null },
        { id: "fresh", stage: "class_scan", status: "complete", created_at: ago(50), params: {}, result: {}, error: null },
      ],
    }),
    NOW,
  );
  assert.equal(byKey(r).scan_payload_cleanup.count, 2);
  assert.equal(byKey(r).scan_payload_cleanup.ok, false);
});

test("error log older than 32 days is flagged", async () => {
  const r = await runHealthChecks(modelDb({ app_events: [{ id: 1, event_type: "forced_test", created_at: ago(33 * 24) }] }), NOW);
  assert.equal(byKey(r).event_log_cleanup.ok, false);
});

test("failed and stuck runs: recent ones alert, by stage; old stuck ones do not", async () => {
  const r = await runHealthChecks(
    modelDb({
      scans: [
        { id: "f1", status: "failed", stage: "lesson", created_at: ago(3) },
        { id: "f2", status: "failed", stage: "lesson", created_at: ago(5) },
        { id: "f-old", status: "failed", stage: "name_strip", created_at: ago(30) },
        { id: "stuck", status: "analyzing", stage: "class_scan", created_at: ago(2) },
        { id: "running", status: "analyzing", stage: "class_scan", created_at: ago(0.5) },
        { id: "ancient", status: "analyzing", stage: "name_strip", created_at: ago(24 * 70) },
      ],
    }),
    NOW,
  );
  const c = byKey(r);
  assert.equal(c.failed_scans.count, 2);
  assert.match(c.failed_scans.detail, /lesson=2/);
  assert.equal(c.failed_scans.ok, true, "two failures in a day is under the alert line");
  assert.equal(c.stuck_scans.count, 1);
  assert.equal(c.stuck_scans.ok, false);
  assert.match(c.stuck_scans.detail, /class_scan=1/);
});

test("three failed runs in a day alert", async () => {
  const scans = [1, 2, 3].map((i) => ({ id: `f${i}`, status: "failed", stage: "class_scan", created_at: ago(i) }));
  assert.equal(byKey(await runHealthChecks(modelDb({ scans }), NOW)).failed_scans.ok, false);
});

test("stuck lesson runs are reported but do not alert; a NULL-stage stuck run does", async () => {
  const lessonOnly = await runHealthChecks(
    modelDb({ scans: [{ id: "l", status: "analyzing", stage: "lesson", created_at: ago(3) }] }),
    NOW,
  );
  const c = byKey(lessonOnly).stuck_scans;
  assert.equal(c.ok, true);
  assert.match(c.detail, /1 lesson run\(s\) do not alert/);
  const nullStage = await runHealthChecks(
    modelDb({ scans: [{ id: "n", status: "analyzing", stage: null, created_at: ago(3) }] }),
    NOW,
  );
  assert.equal(byKey(nullStage).stuck_scans.ok, false);
});

test("app errors alert at ten, never repeat the event text, ignore forced_test", async () => {
  const events = (n) => [
    ...Array.from({ length: n }, (_, i) => ({ id: i + 1, event_type: "ai_failure", created_at: ago(1), message: "Student Maria Lopez" })),
    ...Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, event_type: "forced_test", created_at: ago(1), message: "x" })),
  ];
  const nine = byKey(await runHealthChecks(modelDb({ app_events: events(9) }), NOW)).app_errors;
  assert.equal(nine.count, 9);
  assert.equal(nine.ok, true);
  const r = await runHealthChecks(modelDb({ app_events: events(10) }), NOW);
  const c = byKey(r).app_errors;
  assert.equal(c.ok, false);
  assert.match(c.detail, /ai_failure=10/);
  assert.doesNotMatch(JSON.stringify(r), /Maria|"id"/);
});

test("a table PostgREST cannot see is a failed check, not a silent zero", async () => {
  const r = await runHealthChecks(modelDb({}, { goneTable: "uploads" }), NOW);
  assert.equal(byKey(r).photo_cleanup.ok, false);
  assert.match(byKey(r).photo_cleanup.detail, /no count returned \(HTTP 204\)/);
});

test("a query error is a failed check, not a crash", async () => {
  const r = await runHealthChecks(modelDb({}, { failTable: "scans" }), NOW);
  assert.equal(r.ok, false);
  assert.match(byKey(r).failed_scans.detail, /could not read: boom/);
  assert.equal(byKey(r).photo_cleanup.ok, true);
});

test("alerts filed for the operator reach the monitor until acknowledged, each kind on its own", async () => {
  const failing = async (platform_alerts) => (await runHealthChecks(modelDb({ platform_alerts }), NOW)).checks.filter((c) => !c.ok).map((c) => c.key);
  assert.deepEqual(await failing([{ id: 1, kind: "out_of_credit", acknowledged_at: null }]), ["alert_out_of_credit"]);
  assert.deepEqual(await failing([{ id: 1, kind: "out_of_credit", acknowledged_at: ago(1) }]), []);
  assert.deepEqual(await failing([{ id: 1, kind: "teacher_cost_cap", acknowledged_at: null }]), []);
  // A size warning left unread must not hide the AI account running dry.
  const size = { id: 1, kind: "classroom_size", acknowledged_at: null };
  assert.notDeepEqual(await failing([size]), await failing([size, { id: 2, kind: "out_of_credit", acknowledged_at: null }]));
});

test("the public answer carries names and pass/fail, never a count or a detail", async () => {
  const scans = [1, 2, 3].map((i) => ({ id: `f${i}`, status: "failed", stage: "class_scan", created_at: ago(i) }));
  const report = await runHealthChecks(modelDb({ scans }), NOW);
  const pub = publicHealth(report);
  assert.equal(pub.ok, false);
  assert.equal(pub.checks.length, report.checks.length);
  for (const c of pub.checks) assert.deepEqual(Object.keys(c).sort(), ["key", "label", "ok"]);
  assert.doesNotMatch(JSON.stringify(pub), /class_scan|failed;|"count"|detail/);
});

test("an answer is shared for a minute and gone before the monitor's second look", async () => {
  assert.ok(ANSWER_KEPT_MS < 75_000, "the monitor looks again after 75 s");
  let runs = 0, now = 0;
  const ask = cached(async () => ++runs, ANSWER_KEPT_MS, { clock: () => now });
  assert.deepEqual(await Promise.all([ask(), ask(), ask()]), [1, 1, 1], "calls at once share one run");
  now = ANSWER_KEPT_MS - 1;
  assert.equal(await ask(), 1);
  now = 75_000;
  assert.equal(await ask(), 2);
});

test("a run that throws or hangs is not remembered, and leaves nothing behind to crash the server", async () => {
  const stray = [];
  const onStray = (e) => stray.push(e);
  process.on("unhandledRejection", onStray);
  let mode = "throw at once";
  const ask = cached(
    () => {
      // createServiceClient() throws like this when its key is missing.
      if (mode === "throw at once") throw new Error("no key");
      if (mode === "reject") return Promise.reject(new Error("x"));
      return mode === "hang" ? new Promise(() => {}) : Promise.resolve("ok");
    },
    1000,
    { timeoutMs: 20 },
  );
  await assert.rejects(ask(), /no key/);
  mode = "reject";
  await assert.rejects(ask(), /x/);
  mode = "hang";
  await assert.rejects(ask(), /took too long/);
  mode = "fine";
  assert.equal(await ask(), "ok");
  await new Promise((r) => setTimeout(r, 60));
  process.off("unhandledRejection", onStray);
  assert.deepEqual(stray, []);
});

test("the uptime answer ignores a waiting size warning, and nothing else", async () => {
  const health = async (tables) => publicHealth(await runHealthChecks(modelDb(tables), NOW));
  assert.equal(strictlyHealthy(await health({ platform_alerts: [{ id: 1, kind: "classroom_size", acknowledged_at: null }] })), true);
  assert.equal(strictlyHealthy(await health({ platform_alerts: [{ id: 1, kind: "out_of_credit", acknowledged_at: null }] })), false);
  assert.equal(strictlyHealthy(await health({ teacher_uploads: [{ id: "a", purged_at: null, expires_at: ago(200) }] })), false);
});

test("token gate", () => {
  const t = "x".repeat(40);
  assert.equal(monitorTokenState(undefined, `Bearer ${t}`), "unconfigured");
  assert.equal(monitorTokenState("short", "Bearer short"), "unconfigured");
  assert.equal(monitorTokenState(t, null), "denied");
  assert.equal(monitorTokenState(t, `Bearer ${"y".repeat(40)}`), "denied");
  assert.equal(monitorTokenState(t, `Bearer ${t}x`), "denied");
  assert.equal(monitorTokenState(t, t), "denied", "the Bearer prefix is required");
  assert.equal(monitorTokenState(t, `Bearer ${t}`), "allowed");
});

// ---------------------------------------------------------------- the runner

const sha = "a".repeat(40);
const fakeFetch = (status, body) => async () => ({ status, body: typeof body === "string" ? body : JSON.stringify(body) });

test("site check: down, unversioned, stale only after 30 minutes", async () => {
  const now = 1_800_000_000_000;
  assert.equal((await checkSite({ base: "b", mainSha: sha, fetcher: fakeFetch(0, "") }))[0].key, "site_down");
  assert.equal((await checkSite({ base: "b", mainSha: sha, fetcher: fakeFetch(502, "") }))[0].key, "site_down");
  assert.equal((await checkSite({ base: "b", mainSha: sha, fetcher: fakeFetch(200, { commit: null }) }))[0].key, "site_version_unknown");
  assert.deepEqual(await checkSite({ base: "b", mainSha: sha, fetcher: fakeFetch(200, { commit: sha }) }), []);
  const other = { commit: "b".repeat(40) };
  assert.deepEqual(await checkSite({ base: "b", mainSha: sha, mainCommitEpoch: now / 1000 - 600, now, fetcher: fakeFetch(200, other) }), []);
  const stale = await checkSite({ base: "b", mainSha: sha, mainCommitEpoch: now / 1000 - 3600, now, fetcher: fakeFetch(200, other) });
  assert.equal(stale[0].key, "site_stale");
});

test("smoke check reports the FAIL lines", () => {
  assert.deepEqual(checkSmoke({ base: "b", run: () => ({ status: 0, stdout: "PASS  x" }) }), []);
  const f = checkSmoke({ base: "b", run: () => ({ status: 1, stdout: "PASS  a\nFAIL  GET /login is 200 — 500\n" }) });
  assert.match(f[0].detail, /GET \/login is 200/);
});

test("database check: unset, unconfigured site, wrong token, failing checks", async () => {
  // No token: ask without one, and still learn which checks fail.
  let sent;
  const f0 = await checkDatabase({
    base: "b",
    token: "",
    fetcher: async (url, init) => ((sent = init), { status: 200, body: JSON.stringify({ ok: false, checks: [{ key: "stuck_scans", ok: false, label: "S" }] }) }),
  });
  assert.equal(sent.headers, undefined);
  assert.deepEqual(f0, [{ key: "db_stuck_scans", label: "S", detail: PRIVATE_DETAIL }]);
  assert.equal((await checkDatabase({ base: "b", token: "", fetcher: fakeFetch(200, { ok: true, checks: [] }) }))[0].key, "db_unreachable");
  assert.equal((await checkDatabase({ base: "b", token: "t", fetcher: fakeFetch(503, { error: "Monitoring is not configured on this site." }) }))[0].key, "db_not_set_up");
  assert.equal((await checkDatabase({ base: "b", token: "t", fetcher: fakeFetch(401, {}) }))[0].key, "db_token_mismatch");
  assert.equal((await checkDatabase({ base: "b", token: "t", fetcher: fakeFetch(503, { error: "We couldn't" }) }))[0].key, "db_unreachable");
  const f = await checkDatabase({
    base: "b",
    token: "t",
    fetcher: fakeFetch(200, { ok: false, checks: [{ key: "photo_cleanup", ok: false, label: "L", detail: "D" }, { key: "app_errors", ok: true }] }),
  });
  // The count stays off the public issue and log; only the check's name leaves.
  assert.deepEqual(f, [{ key: "db_photo_cleanup", label: "L", detail: PRIVATE_DETAIL }]);
});

test("only failures seen on both looks are reported", () => {
  const a = [{ key: "smoke" }, { key: "site_down" }];
  const b = [{ key: "smoke", detail: "second" }];
  assert.deepEqual(confirmed(a, b), [{ key: "smoke", detail: "second" }]);
  assert.deepEqual(confirmed([], b), []);
});

test("issue decisions: open once, quiet while unchanged, comment on change, close after two clean runs", () => {
  const f1 = [{ key: "smoke", label: "S", detail: "d" }];
  const f2 = [...f1, { key: "db_failed_scans", label: "F", detail: "2" }];
  assert.deepEqual(decide([], null), { action: "none" });
  assert.deepEqual(decide(f1, null), { action: "open" });
  const open = { body: issueBody(f1, { runUrl: "", checkedAt: "t" }) };
  assert.deepEqual(decide(f1, open), { action: "refresh" });
  assert.deepEqual(decide(f2, open), { action: "update" });
  // One clean run only counts; the second closes.
  assert.deepEqual(decide([], open), { action: "count_clean", clean: 1 });
  const once = { body: withCleanRuns(open.body, 1) };
  assert.deepEqual(decide([], once), { action: "close" });
  // A failure after a clean run resets the count (a fresh body says 0).
  assert.match(issueBody(f1, { runUrl: "", checkedAt: "t" }), /clean-runs: 0/);
  assert.equal(fingerprint(f2), "db_failed_scans,smoke");
});

test("the background collector: requests the site never took up alert at three", async () => {
  const row = (h, used = null) => ({ token: "t" + h, used_at: used, created_at: ago(h) });
  const run = async (rows) => (await runHealthChecks(modelDb({ scan_collections: rows }), NOW)).checks.find((c) => c.key === "collector");
  assert.equal((await run([])).ok, true);
  assert.equal((await run([row(1), row(2), row(0.01), row(30), row(3, ago(3))])).ok, true, "two, plus one just sent, one old, one answered");
  const bad = await run([row(1), row(2), row(3)]);
  assert.equal(bad.ok, false);
  assert.equal(bad.count, 3);
});
