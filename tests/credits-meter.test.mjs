// The credits meter: the parts a browser is not needed for. The screens are
// driven by scripts/browser-check/credits-meter.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

function load(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false, tsconfig: "tsconfig.json" });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  return m.exports;
}
const { parseCreditSummary } = load("lib/credit-summary.ts");
const read = (f) => readFileSync(f, "utf8");

const RAW = {
  plan_id: "free", plan_name: "Free", quota: 36, used: 20, remaining: 16, held: 3,
  period_start: "2026-12-01", period_end: "2027-01-01",
  by_mode: { class_scan: 8, responses: 2, lesson: 4, something_new: 3 },
};

test("the breakdown groups kinds, sorts by size and adds up to what was used", () => {
  const s = parseCreditSummary(RAW);
  assert.deepEqual(s.uses, [
    { label: "Student work graded", credits: 10 },
    { label: "Lesson plans", credits: 4 },
    { label: "Other", credits: 3 },
  ]);
  assert.equal(s.uses.reduce((n, u) => n + u.credits, 0), s.used - s.held);
});

test("an answer that is not a summary is null, never zero credits", () => {
  for (const bad of [null, undefined, "x", {}, { quota: 36 }]) assert.equal(parseCreditSummary(bad), null);
});

test("every kind of request that costs a credit has its own words", () => {
  const modes = /mode: z\.enum\(\[([^\]]+)\]/.exec(read("lib/analyze-shared.ts"))[1].match(/"(\w+)"/g).map((m) => m.slice(1, -1));
  const free = /FREE_MODES = new Set<Mode>\(\[([^\]]+)\]/.exec(read("lib/page-ledger.ts"))[1].match(/"(\w+)"/g).map((m) => m.slice(1, -1));
  for (const mode of modes.filter((m) => !free.includes(m)))
    assert.notEqual(parseCreditSummary({ ...RAW, by_mode: { [mode]: 1 } }).uses[0].label, "Other", mode);
});

test("the meter asks for the account being viewed, not for whoever is signed in", () => {
  const route = read("app/api/quota/route.ts");
  assert.match(route, /const \{ id: teacher, impersonating \} = await resolveOwningTeacher\(\)/);
  assert.match(route, /rpc\("scan_quota_status", \{\s*p_teacher: teacher/);
  assert.doesNotMatch(route, /rpc\("my_scan_quota"/);
});

test("the meter is told when credits are held, and again however the work ends", async () => {
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.window = { dispatchEvent: (e) => seen.push(e.type) };
  const { analyzeRequest, resumeScan } = load("lib/analyze-client.ts");
  const answers = (status) => async (url, init) =>
    init?.method === "POST"
      ? Response.json({ scanId: "s1" })
      : (assert.equal(seen.length, 1, "held before the wait begins"), Response.json(status === "complete" ? { status, result: {} } : { status, error: "It failed." }));
  try {
    globalThis.fetch = answers("complete");
    await analyzeRequest({});
    assert.equal(seen.length, 2);
    seen.length = 0;
    globalThis.fetch = answers("failed");
    await assert.rejects(analyzeRequest({}));
    assert.equal(seen.length, 2, "a failure gives credits back, so the meter reads again");
    seen.length = 0;
    globalThis.fetch = async () => Response.json({ status: "failed", error: "It failed." });
    await assert.rejects(resumeScan("s1"));
    assert.equal(seen.length, 1);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.window;
  }
});
