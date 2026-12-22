// /api/scans/session against a table with the real one's key and revision
// rules (SCAN-10, LEAD-14): a save on its way never brings back a scan that was
// saved or started over, and never lands on the scan that came after it.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";

const db = (globalThis.__scanTable = { rows: [], before: {} });
const stub = `
  const db = globalThis.__scanTable;
  export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  export const guardOrigin = () => {};
  export const owningTeacherId = async () => "t1";
  export const writingTeacherId = async () => "t1";
  export const apiError = (e) => Response.json({ error: e.message }, { status: e.status ?? 500 });
  export const hasSupabaseConfig = () => true;
  export const createServiceClient = () => ({ from: () => {
    let act = "select", values = null;
    const tests = [];
    const run = () => {
      db.before[act]?.();
      const hit = db.rows.filter((r) => tests.every((t) => t(r)));
      if (act === "delete") db.rows = db.rows.filter((r) => !hit.includes(r));
      if (act === "update") hit.forEach((r) => Object.assign(r, values));
      if (act === "insert") {
        if (db.rows.some((r) => r.teacher_id === values.teacher_id && r.assessment_id === values.assessment_id))
          return { data: null, error: { code: "23505", message: "duplicate key" } };
        db.rows.push(values);
        return { data: [values], error: null };
      }
      return { data: hit, error: null };
    };
    const one = () => { const r = run(); return { ...r, data: r.data?.[0] ?? null }; };
    const q = {
      select: () => q,
      insert: (v) => (act = "insert", values = v, q),
      update: (v) => (act = "update", values = v, q),
      delete: () => (act = "delete", q),
      eq: (k, v) => (tests.push((r) => r[k] === v), q),
      lt: (k, v) => (tests.push((r) => r[k] < v), q),
      maybeSingle: async () => one(),
      single: async () => one(),
      then: (ok, no) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  } });
`;
const built = await build({
  entryPoints: ["app/api/scans/session/route.ts"], bundle: true, platform: "node", format: "cjs", write: false,
  plugins: [{ name: "stub", setup(b) {
    b.onResolve({ filter: /^@\/lib\/(teacher-server|supabase\/server|supabase\/service)$/ }, () => ({ path: "stub", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: stub, loader: "js" }));
  } }],
});
const m = { exports: {} };
new Function("module", "exports", "require", built.outputFiles[0].text)(m, m.exports, createRequire(import.meta.url));

const url = "https://x/api/scans/session?assessmentId=a1";
const put = async (state, baseRevision) => {
  const r = await m.exports.PUT(new Request(url, { method: "PUT", body: JSON.stringify({ assessmentId: "a1", state, baseRevision }) }));
  return [r.status, seen(await r.json())];
};
/** An answer, with the scan's name taken out of the state it is kept in. */
const names = {};
const seen = ({ scan: name, state, ...rest }) => {
  names.last = name;
  if (state) delete state.scan;
  return { ...rest, ...(state === undefined ? {} : { state }) };
};
const states = () => db.rows.map(({ state }) => ({ v: state.v, piles: state.piles }));
/** `pages`: what the device clearing it had on screen. */
const clear = async (name, ...pages) =>
  (await m.exports.DELETE(new Request(url + (name ? "&scan=" + name : "") + (pages.length ? "&pages=" + pages : ""), { method: "DELETE" }))).status;
const scan = (n) => ({ v: 1, piles: [[{ key: "k", bodyId: "b" + n }]] });
test.beforeEach(() => Object.assign(db, { rows: [], before: {} }));

test("a save on its way does not bring back a scan that was cleared", async () => {
  const [, { revision }] = await put(scan(1), 0);
  await clear();
  assert.deepEqual(await put(scan(2), revision), [409, { state: null, revision: 0 }]);
  assert.equal(db.rows.length, 0);
});

test("nor land on the scan started after it, though both are first saves", async () => {
  const [, old] = await put(scan(1), 0);
  await clear();
  const later = Date.now() + 5000;
  const now = Date.now;
  Date.now = () => later;
  const [, fresh] = await put(scan(2), 0).finally(() => (Date.now = now));
  assert.ok(fresh.revision > old.revision);
  assert.deepEqual(await put(scan(3), old.revision), [409, { state: scan(2), revision: fresh.revision }]);
  assert.deepEqual(states(), [scan(2)]);
});

test("two first saves at one moment: one lands, the other is told", async () => {
  // The other device's row appears between this one's read and its write.
  db.before.insert = () => {
    db.before = {};
    db.rows.push({ teacher_id: "t1", assessment_id: "a1", state: scan(1), revision: 7, expires_at: new Date(Date.now() + 1e6).toISOString() });
  };
  assert.deepEqual(await put(scan(2), 0), [409, { state: scan(1), revision: 7 }]);
  assert.deepEqual(states(), [scan(1)]);
});

test("an expired scan gives way to a new one", async () => {
  db.rows = [{ teacher_id: "t1", assessment_id: "a1", state: scan(1), revision: 4, expires_at: new Date(Date.now() - 1000).toISOString() }];
  assert.equal((await put(scan(2), 0))[0], 200);
  assert.deepEqual(states(), [scan(2)]);
});

test("saves from one revision: the second is refused with the first's scan", async () => {
  const [, { revision }] = await put(scan(1), 0);
  assert.deepEqual(await put(scan(2), revision), [200, { revision: revision + 1 }]);
  assert.deepEqual(await put(scan(3), revision), [409, { state: scan(2), revision: revision + 1 }]);
});

test("a clear deletes the scan it names, and never the one started after it", async () => {
  const [, { revision }] = await put(scan(1), 0);
  const first = names.last;
  await put({ ...scan(2), scan: "made-up" }, revision);
  assert.equal(names.last, first, "one name for the life of a scan");
  await clear(first, "b1", "b2");
  assert.equal(db.rows.length, 0);
  await put(scan(3), 0);
  assert.equal(await clear(first, "b1", "b2", "b3"), 200);
  assert.deepEqual(states(), [scan(3)], "a late clear leaves it");
  // The other device saves between the look and the delete: looked at again.
  db.before.delete = () => {
    db.before = {};
    db.rows[0].revision++;
  };
  await clear(names.last, "b3");
  assert.equal(db.rows.length, 0);
});

test("a clear takes only the pages that were on screen when it was tapped", async () => {
  const two = { v: 1, piles: [scan(1).piles[0], scan(2).piles[0]], groups: [{ key: "group-0", pageUploadIds: ["b1"] }], pageUploadIds: ["b1"] };
  const [, { revision }] = await put(two, 0);
  const name = names.last;
  await clear(name, "b1");
  const [left] = db.rows;
  assert.deepEqual([left.state.piles.flat().map((p) => p.bodyId), left.state.groups], [["b2"], null], "the other device's page waits to be graded");
  assert.ok(left.revision > revision && left.state.scan !== name, "as a new scan");
  await clear(name, "b1", "b2");
  assert.equal(db.rows.length, 1, "which a second copy of the clear leaves alone");
});

test("a scan from before scans were named is cleared by any name, and named at its next save", async () => {
  const old = () => ({ teacher_id: "t1", assessment_id: "a1", state: scan(1), revision: 4, expires_at: new Date(Date.now() + 1e6).toISOString() });
  db.rows = [old()];
  await clear("any", "b1");
  assert.equal(db.rows.length, 0);
  db.rows = [old()];
  await put(scan(2), 4);
  assert.equal(names.last, null, "an older tab does not send one");
});
