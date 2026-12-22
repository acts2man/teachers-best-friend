// Telling the operator before a classroom is too large to save (lib/workspace-size.ts, 22 Dec 2026).
// Drives the real PUT /api/workspace handler with its server modules stubbed.
import test from "node:test";
import assert from "node:assert/strict";

const calls = { saved: [], alerts: [] };
globalThis.__sizeTest = calls;
const stub = {
  name: "stub",
  setup(b) {
    b.onResolve({ filter: /^@\/lib\/(teacher-server|supabase-admin|supabase\/server|supabase\/service)$|^server-only$|^next\/headers$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
      loader: "js",
      // CommonJS on purpose: whatever else the route imports is just undefined
      // here, so a new import there does not break this test.
      contents: `
        class HttpError extends Error { constructor(s, m) { super(m); this.status = s; } }
        const t = globalThis.__sizeTest;
        module.exports = {
          HttpError,
          guardOrigin() {},
          writingTeacherId: async () => t.teacher,
          updateWorkspace: async (_id, w, r) => { if (t.stale) return null; t.saved.push(w); return r + 1; },
          apiError: (e) => Response.json({ error: e.message }, { status: e.status ?? 503 }),
          createServiceClient: () => ({ rpc: async (_n, a) => { t.alerts.push(a); if (t.hang) return new Promise(() => {}); return { error: t.failing ? { message: "down" } : null }; } }),
        };`,
    }));
  },
};
const { build } = await import("esbuild");
const out = await build({ entryPoints: ["app/api/workspace/route.ts"], bundle: true, platform: "node", format: "esm", write: false, plugins: [stub], external: ["zod"] });
const { writeFileSync, rmSync } = await import("node:fs");
const file = `tests/.workspace-route-${process.pid}.mjs`;
writeFileSync(file, out.outputFiles[0].text);
test.after(() => rmSync(file, { force: true }));
const { PUT } = await import(new URL(`../${file}`, import.meta.url));

function classroom(megabytes, extra = {}) {
  return {
    classes: [{ id: "c1", name: "A", grade: 4, framework: "California", demo: false }],
    students: [], lessons: [], resources: [], customStandards: [], groups: [], activeClassId: "c1",
    settings: { teacherName: "T", school: "S", reduceMotion: false },
    assessments: [{ id: "t1", classId: "c1", title: "T", questions: [], responses: [{ id: "r1", answer: "x".repeat(megabytes * 1e6) }] }],
    ...extra,
  };
}
const put = async (teacher, workspace) => {
  calls.teacher = teacher;
  calls.saved.length = calls.alerts.length = 0;
  const r = await PUT(new Request("https://x/api/workspace", { method: "PUT", body: JSON.stringify({ workspace, revision: 1 }) }));
  return { status: r.status, body: await r.json(), saved: calls.saved.length, alerts: calls.alerts.map((a) => a.p_dedupe_key) };
};

test("an ordinary classroom saves and tells nobody", async () => {
  const r = await put("a", classroom(1));
  assert.deepEqual([r.status, r.saved, r.alerts], [200, 1, []]);
});

test("past 12 MB the classroom still saves, and the operator is told once", async () => {
  const r = await put("b", classroom(12.1));
  assert.deepEqual([r.status, r.saved, r.alerts.length], [200, 1, 1]);
  assert.match(r.alerts[0], /^classroom_size:b:near:\d{4}-\d{2}$/);
  assert.deepEqual((await put("b", classroom(12.1))).alerts, [], "the next save does not file it again");
});

test("a warning that could not be filed is tried again on the next save", async () => {
  calls.failing = true;
  await put("c", classroom(12.1));
  calls.failing = false;
  assert.equal((await put("c", classroom(12.1))).alerts.length, 1);
});

test("a save that lost to another tab warns nobody", async () => {
  calls.stale = true;
  const r = await put("d", classroom(12.1));
  calls.stale = false;
  assert.deepEqual([r.status, r.alerts], [409, []]);
});

test("over the limit the save is refused and the operator is told", async () => {
  const r = await put("e", classroom(18.1));
  assert.deepEqual([r.status, r.saved], [413, 0]);
  assert.match(r.alerts[0], /^classroom_size:e:refused:\d{4}-\d{2}-\d{2}$/);
});

test("size is measured in bytes, not characters", async () => {
  const w = classroom(0);
  w.assessments[0].responses[0].answer = "é".repeat(6.1e6);
  assert.equal((await put("f", w)).alerts.length, 1);
});

test("an alert that hangs does not hold up the save", async () => {
  calls.hang = true;
  const started = Date.now();
  const r = await put("g", classroom(12.1));
  calls.hang = false;
  assert.deepEqual([r.status, r.saved], [200, 1]);
  assert.ok(Date.now() - started < 4_000);
});
