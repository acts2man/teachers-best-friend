// The app half of the daily money caps. The database decides (spend_gate, see
// the SQL tests); lib/spend-gate.ts turns that answer into a refusal. Deleting
// the refusal left the whole suite green (22 Dec 2026 readiness audit), which
// would have let a capped teacher, or a capped platform, keep spending.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function load() {
  const alerts = [];
  const stubs = {
    "@/lib/platform-alerts": {
      alertPlatformCap: async (cap, spent) => alerts.push(["platform", cap, spent]),
      alertTeacherCap: async (teacher, cap, spent) => alerts.push(["teacher", teacher, cap, spent]),
    },
  };
  const r = buildSync({
    entryPoints: ["lib/spend-gate.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    absWorkingDir: ROOT,
    external: Object.keys(stubs),
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  const req = (id) => (id in stubs ? stubs[id] : require(id));
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, req);
  return { ...m.exports, alerts };
}

/** The database's answer, and what it was asked. */
function dbSaying(row, error = null) {
  const asked = [];
  return { asked, rpc: async (name, args) => (asked.push([name, args]), { data: row && [row], error }) };
}

test("a teacher over their daily cap is refused, and the alert is filed", async () => {
  const { checkSpendGate, enforceSpendGate, alerts } = load();
  const db = dbSaying({ blocked: true, reason: "teacher", cap_usd: "0.50", spent_usd: "0.61" });
  const gate = await checkSpendGate(db, "teacher-1", false);
  assert.deepEqual(db.asked, [["spend_gate", { p_teacher: "teacher-1", p_exempt: false }]]);
  await assert.rejects(enforceSpendGate(gate, "teacher-1"), (e) => {
    assert.equal(e.status, 429);
    assert.match(e.message, /today's safety limit/);
    return true;
  });
  assert.deepEqual(alerts, [["teacher", "teacher-1", 0.5, 0.61]]);
});

test("the platform cap refuses everyone, without blaming the teacher", async () => {
  const { checkSpendGate, enforceSpendGate, alerts } = load();
  const db = dbSaying({ blocked: true, reason: "platform", cap_usd: 25, spent_usd: 25.2 });
  await assert.rejects(enforceSpendGate(await checkSpendGate(db, "teacher-1", true), "teacher-1"), (e) => {
    assert.equal(e.status, 503);
    assert.doesNotMatch(e.message, /safety limit/);
    return true;
  });
  assert.deepEqual(alerts, [["platform", 25, 25.2]]);
});

test("under the caps nothing is refused and no alert is filed", async () => {
  const { checkSpendGate, enforceSpendGate, alerts } = load();
  const db = dbSaying({ blocked: false, reason: null, cap_usd: null, spent_usd: null });
  const gate = await checkSpendGate(db, "teacher-1", false);
  assert.deepEqual(gate, { blocked: false, reason: null, cap: null, spent: null });
  await enforceSpendGate(gate, "teacher-1");
  assert.deepEqual(alerts, []);
});
