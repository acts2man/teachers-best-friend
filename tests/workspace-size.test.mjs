// How large a classroom may be in one save (lib/workspace-size.ts, 22 Dec 2026).
// Drives the real PUT /api/workspace handler with its server modules stubbed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const calls = { saved: [], alerts: [] };
globalThis.__sizeTest = calls;
const stub = {
  name: "stub",
  setup(b) {
    b.onResolve({ filter: /^@\/lib\/(teacher-server|supabase-admin|supabase\/server|supabase\/service)$|^server-only$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
      loader: "js",
      contents: `
        export class HttpError extends Error { constructor(s, m) { super(m); this.status = s; } }
        export const guardOrigin = () => {};
        export const writingTeacherId = async () => globalThis.__sizeTest.teacher;
        export const updateWorkspace = async (_id, w, r) => { globalThis.__sizeTest.saved.push(w); return r + 1; };
        export const apiError = (e) => Response.json({ error: e.message }, { status: e.status ?? 503 });
        export const createServiceClient = () => ({ rpc: async (_n, a) => { globalThis.__sizeTest.alerts.push(a); return { error: null }; } });
        export const resolveOwningTeacher = 0, aiConfig = 0, authProvider = 0, readWorkspace = 0, initializeWorkspace = 0, replaceWorkspace = 0, deleteAllDocuments = 0, supabaseAdmin = 0, hasSupabaseConfig = 0;`,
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

const lib = {};
{
  const r = buildSync({ entryPoints: ["lib/workspace-size.ts"], bundle: true, platform: "node", format: "cjs", write: false });
  new Function("exports", "module", r.outputFiles[0].text)(lib, { set exports(v) { Object.assign(lib, v); } });
}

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

test("a large shared library sent by an old page does not count against the teacher", async () => {
  const r = await put("b", classroom(1, { sharedStandards: [{ code: "X", wording: "y".repeat(5e6) }] }));
  assert.deepEqual([r.status, r.saved, r.alerts], [200, 1, []]);
  assert.equal("sharedStandards" in calls.saved[0], false);
});

test("past the old 3.5 MB stop a classroom still saves, and the operator is told once", async () => {
  const r = await put("c", classroom(4));
  assert.equal(r.status, 200);
  assert.equal(r.saved, 1);
  assert.equal(r.alerts.length, 1);
  assert.match(r.alerts[0], /^classroom_size:c:near:\d{4}-\d{2}$/);
  assert.deepEqual((await put("c", classroom(4))).alerts, [], "the next save does not file it again");
});

test("over the limit the save is refused in plain words and the operator is told", async () => {
  const r = await put("d", classroom(5.4));
  assert.equal(r.status, 413);
  assert.equal(r.saved, 0);
  assert.match(r.body.error, /wasn’t saved\. Everything saved before it is safe/);
  assert.match(r.alerts[0], /:refused:/);
});

test("size is measured in bytes, as the host counts it, not in characters", async () => {
  const w = classroom(0);
  w.assessments[0].responses[0].answer = "é".repeat(2.8e6);
  assert.equal((await put("e", w)).status, 413);
});

test("the browser's saves leave the shared library out", () => {
  const w = { ...classroom(0), sharedStandards: [{ code: "X" }] };
  assert.equal("sharedStandards" in lib.workspaceForSave(w), false);
  assert.deepEqual(w.sharedStandards, [{ code: "X" }], "the page keeps its own copy");
  const app = readFileSync("components/teacher-app.tsx", "utf8");
  const puts = app.match(/fetch\("\/api\/workspace", \{\s*method: "PUT"[\s\S]*?\}\);/g);
  assert.equal(puts.length, 2);
  for (const p of puts) assert.match(p, /workspace: workspaceForSave\(next\)/);
});
