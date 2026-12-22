// Opening the app sends only the shared standards the classroom uses; the rest
// is one request away, by framework and grade (LOAD-4). Runs the real routes
// with a fake classroom.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";

const stubs = {
  "next/headers": `export const cookies = async () => ({ delete() {} });`,
  "@/lib/teacher-server": `
    export { HttpError } from "@/lib/http-error";
    import { HttpError } from "@/lib/http-error";
    const signedIn = () => { if (!globalThis.__w) throw new HttpError(401, "Please sign in."); return "t1"; };
    export const IMPERSONATION_COOKIE = "x";
    export const resolveOwningTeacher = async () => ({ id: signedIn(), impersonating: false });
    export const owningTeacherId = async () => signedIn();
    export const readWorkspace = async () => ({ data: structuredClone(globalThis.__w), revision: 3 });
    export const aiConfig = async () => ({ key: "k" });
    export const authProvider = () => "supabase";
    export const writingTeacherId = 0, guardOrigin = 0, initializeWorkspace = 0, updateWorkspace = 0, replaceWorkspace = 0, deleteAllDocuments = 0;
    export const apiError = (e) => Response.json({ error: e.message }, { status: e instanceof HttpError ? e.status : 500 });`,
  "@/lib/supabase-admin": `export const supabaseAdmin = 0;`,
  "@/lib/supabase/server": `export const hasSupabaseConfig = () => true;`,
  "@/lib/platform-alerts": `export const alertClassroomSize = 0;`,
};
async function bundle(entry) {
  const out = await build({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, logLevel: "silent",
    plugins: [{
      name: "edges",
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) => (a.path in stubs ? { path: a.path, namespace: "stub" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js", resolveDir: path.resolve(".") }));
      },
    }],
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", out.outputFiles[0].text)(mod, mod.exports, createRequire(path.resolve("x.js")));
  return mod.exports;
}
const { GET: open } = await bundle("app/api/workspace/route.ts");
const { GET: one } = await bundle("app/api/standards/route.ts");
const { withFetchedStandards, scopeKey } = await bundle("lib/shared-standards.ts");

const std = (code, framework, grade) => ({ code, framework, grade, title: code, subject: "Math" });
const TX8 = ["TX.8.1", "TX.8.2"].map((c) => std(c, "Texas", 8));
const SHARED = [
  std("TX.6.1", "Texas", 6), std("TX.6.2", "Texas", 6), ...TX8,
  std("OH.5.1", "Ohio", 5), std("OH.5.2", "Ohio", 5),
  std("NY.3.1", "New York", 3), std("FL.4.1", "Florida", 4), std("FL.4.2", "Florida", 4),
];
const classroom = (extra = {}) => ({
  classes: [{ id: "c1", name: "A", grade: 6, framework: "Texas" }],
  assessments: [{ id: "a1", grade: 5, framework: "Ohio", questions: [{ id: "q1", standard: "OH.5.1" }], responses: [] }],
  lessons: [{ id: "l1", grade: 3, framework: "New York", standard: "NY.3.1" }],
  students: [{ id: "s1", name: "Sam Sample", evidence: [{ id: "e1", standard: "FL.4.2", score: 80 }] }],
  resources: [], groups: [], customStandards: [], settings: {}, sharedStandards: SHARED, ...extra,
});
const codes = (list) => list.map((s) => s.code);
const get = async (search) => {
  const r = await one(new Request("http://x/api/standards?" + new URLSearchParams(search)));
  return { status: r.status, body: await r.json() };
};

test("the classroom arrives with the sets its classes, tests and lessons use, and nothing it does not", async () => {
  globalThis.__w = classroom();
  const d = await (await open()).json();
  // Texas 6 by class, Ohio 5 by test, New York 3 by lesson, and FL.4.2 alone
  // because a score still names it. Library order is kept.
  assert.deepEqual(codes(d.workspace.sharedStandards), ["TX.6.1", "TX.6.2", "OH.5.1", "OH.5.2", "NY.3.1", "FL.4.2"]);
  // Florida 4 came in part, so it is not claimed as covered.
  assert.deepEqual(d.standardScopes.sort(), ["New York|3", "Ohio|5", "Texas|6"]);
  assert.deepEqual({ ...d.workspace, sharedStandards: SHARED }, classroom(), "nothing else in the classroom changes");
});

test("a set the classroom does not use is one request away, whole", async () => {
  globalThis.__w = classroom();
  const tx8 = await get({ framework: "Texas", grade: "8" });
  assert.deepEqual(tx8.body, { standards: TX8 });
  assert.deepEqual((await get({ framework: "Nowhere", grade: "8" })).body, { standards: [] });
});

test("what is sent plus what can be fetched is the whole library", async () => {
  globalThis.__w = classroom();
  const d = await (await open()).json();
  const fetched = new Map();
  for (const s of SHARED) {
    const key = scopeKey(s.framework, s.grade);
    if (!d.standardScopes.includes(key) && !fetched.has(key))
      fetched.set(key, (await get({ framework: s.framework, grade: String(s.grade) })).body.standards);
  }
  const all = withFetchedStandards(d.workspace, fetched).sharedStandards;
  // Every one, and FL.4.2 (sent on its own, then fetched with its set) once.
  assert.deepEqual(codes(all).sort(), codes(SHARED).sort());
});

test("a teacher's own Math standard does not hide a shared ELA one with the same number", async () => {
  const { catalogFor } = await bundle("lib/teacher-catalog.ts");
  const w = { customStandards: [std("6.1", "Virginia", 6)], sharedStandards: [{ ...std("6.1", "Virginia", 6), subject: "ELA" }, std("6.1", "Virginia", 6)] };
  assert.deepEqual(catalogFor(w, 6, "Virginia", "ELA").map((s) => s.subject), ["ELA"]);
  assert.equal(catalogFor(w, 6, "Virginia", "Math").length, 1);
});

test("kindergarten, grade 0, counts as a grade", async () => {
  const k = std("TX.K.1", "Texas", 0);
  globalThis.__w = { ...classroom(), classes: [{ id: "k", name: "K", grade: 0, framework: "Texas" }], sharedStandards: [k, ...TX8] };
  const d = await (await open()).json();
  assert.ok(d.standardScopes.includes("Texas|0"));
  assert.deepEqual(codes(d.workspace.sharedStandards), ["TX.K.1"]);
  assert.deepEqual((await get({ framework: "Texas", grade: "0" })).body, { standards: [k] });
});

test("merging twice changes nothing, and merging nothing returns the same classroom", () => {
  const w = classroom();
  assert.equal(withFetchedStandards(w, new Map()), w);
  const fetched = new Map([["Texas|8", TX8]]);
  const once = withFetchedStandards(w, fetched);
  assert.deepEqual(withFetchedStandards(once, fetched), once);
});

test("it needs a sign-in, and a framework and grade", async () => {
  globalThis.__w = classroom();
  for (const bad of [{}, { framework: "Texas" }, { framework: "Texas", grade: "x" }, { framework: "", grade: "8" }])
    assert.equal((await get(bad)).status, 400);
  globalThis.__w = null;
  assert.equal((await get({ framework: "Texas", grade: "8" })).status, 401);
});
