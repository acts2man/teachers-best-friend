// Student work photos are kept 14 days after upload, then deleted (decided by
// both pilot founders in October 2026, PR #133; it was 30). Confirming grading deletes
// nothing early. This file proves the three things that have to agree:
//
//   1. the database: new uploads get 14 days, live ones are pulled in to 14
//      (the latest migration that sets the default is the one that counts);
//   2. the purge itself: run against uploads made 15 and 13 days ago, it
//      removes the 15-day-old file and keeps the 13-day-old one;
//   3. every published page and every in-app sentence says the same thing,
//      and none promises deletion on confirm any more.
//
// Nothing here touches a real database or bucket: the purge runs against an
// in-memory stand-in for the Supabase client.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";

const DAYS = 14;
const DAY_MS = 86_400_000;

// ---- 1. the database ------------------------------------------------------

const MIGRATIONS = "supabase/migrations";
const migrations = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();

/** Days in the last migration that sets `table.expires_at`'s default. */
function defaultDays(table) {
  let days = null;
  for (const f of migrations) {
    const sql = readFileSync(`${MIGRATIONS}/${f}`, "utf8");
    const set = new RegExp(
      `alter table public\\.${table}\\s+alter column expires_at set default \\(now\\(\\) \\+ interval '(\\d+) days'\\)`,
      "g",
    );
    const add = new RegExp(`public\\.${table}\\b[\\s\\S]{0,200}?expires_at\\s+timestamptz not null default \\(now\\(\\) \\+ interval '(\\d+) days'\\)`, "g");
    for (const m of sql.matchAll(add)) days = Number(m[1]);
    for (const m of sql.matchAll(set)) days = Number(m[1]);
  }
  return days;
}

test("new uploads are kept 14 days: the latest default on both upload tables", () => {
  assert.equal(defaultDays("teacher_uploads"), DAYS);
  assert.equal(defaultDays("uploads"), DAYS);
});

test("the 14-day migration pulls live uploads in to 14 days and never lengthens or touches purged rows", () => {
  const f = migrations.find((m) => m.includes("photo_retention_14_days"));
  assert.ok(f, "migration present");
  const sql = readFileSync(`${MIGRATIONS}/${f}`, "utf8");
  assert.match(sql, /^set lock_timeout = '5s';/);
  assert.doesNotMatch(sql, /\bdrop\b/i);
  // teacher_uploads: 14 days from the LAST upload (expires_at - 30 days under
  // the old rule, which the re-upload trigger renewed), never lengthened.
  assert.match(
    sql,
    /update public\.teacher_uploads\s+set expires_at = least\(expires_at, greatest\(created_at, expires_at - interval '30 days'\) \+ interval '14 days'\)\s+where purged_at is null\s+and expires_at > greatest\(created_at, expires_at - interval '30 days'\) \+ interval '14 days';/,
  );
  // The legacy table has no re-upload trigger: 14 days from its one upload.
  assert.match(
    sql,
    /update public\.uploads\s+set expires_at = created_at \+ interval '14 days'\s+where purged_at is null\s+and expires_at > created_at \+ interval '14 days';/,
  );
});

test("re-uploading the same file renews it to 14 days, not 30: the reuse trigger is patched", () => {
  // The one-row-per-hash trigger (20261027214638, on production) renewed a
  // reused row to 30 days. The 14-day migration patches that one fragment in
  // place (R9) and refuses to run if it is not found exactly once.
  const orig = readFileSync(`${MIGRATIONS}/20261027214638_teacher_uploads_one_live_row_per_hash.sql`, "utf8");
  assert.equal(orig.split("greatest(expires_at, now() + interval '30 days')").length - 1, 1, "the fragment the patch replaces");
  const f = migrations.find((m) => m.includes("photo_retention_14_days"));
  const sql = readFileSync(`${MIGRATIONS}/${f}`, "utf8");
  assert.match(sql, /pg_get_functiondef\('public\.teacher_uploads_reuse_live_row\(\)'::regprocedure\)/);
  const frag = (name) => {
    const m = sql.match(new RegExp(`${name} constant text := 'greatest\\(expires_at, now\\(\\) \\+ interval ''(\\d+) days''\\)';`));
    assert.ok(m, name);
    return Number(m[1]);
  };
  assert.equal(frag("old_frag"), 30);
  assert.equal(frag("new_frag"), DAYS);
  assert.match(sql, /if hits <> 1 then\s+raise exception/);
  assert.match(sql, /execute replace\(def, old_frag, new_frag\);/);
});

// ---- 2. the purge ---------------------------------------------------------

/** The edge function, bundled with its two jsr imports swapped for stand-ins. */
async function loadPurge(fake, env = {}) {
  const out = await build({
    entryPoints: ["supabase/functions/purge-expired-uploads/index.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    plugins: [{
      name: "jsr",
      setup(b) {
        b.onResolve({ filter: /^jsr:/ }, (a) => ({ path: a.path, namespace: "jsr" }));
        b.onLoad({ filter: /.*/, namespace: "jsr" }, (a) => ({
          contents: a.path.includes("supabase-js") ? "module.exports={createClient:(...x)=>globalThis.__fakeClient(...x)}" : "",
          loader: "js",
        }));
      },
    }],
  });
  let handler;
  globalThis.Deno = {
    env: { get: (k) => ({ SUPABASE_URL: "http://fake", SUPABASE_SERVICE_ROLE_KEY: "old", ...env })[k] },
    serve: (h) => { handler = h; },
  };
  globalThis.__fakeClient = (_url, key) => { fake.usedKey = key; return fake; };
  const shim = { exports: {} };
  new Function("module", "exports", "require", out.outputFiles[0].text)(shim, shim.exports, () => ({}));
  return handler;
}

/** The secret the nightly job sends, and the call it makes with it. */
const KEY = "made-up-cleanup-key";
const nightly = () => new Request("http://fake/", { method: "POST", headers: { "x-cleanup-key": KEY } });

/** Enough of the Supabase client for the purge: one filtered select, one
 * update by id, and Storage remove(). */
function fakeSupabase(tables, bucket) {
  return {
    // expired_documents_without_row (its SQL is proven by
    // scripts/db/isolation-checks.sql): the files a test names as lost.
    async rpc(name, { p_limit, p_key }) {
      if (name === "is_photo_cleanup_key") return { data: p_key === KEY, error: null };
      if (name !== "expired_documents_without_row") return { data: null, error: { message: "no such function " + name } };
      const lost = (tables.lost ?? []).filter((p) => bucket.has("teacher-documents/" + p));
      return { data: lost.slice(0, p_limit).map((object_path) => ({ object_path })), error: null };
    },
    from(table) {
      const rows = tables[table];
      const q = { filters: [], lim: Infinity };
      const api = {
        select() { return api; },
        is(col, v) { q.filters.push((r) => (r[col] ?? null) === v); return api; },
        lte(col, v) { q.filters.push((r) => r[col] <= v); return api; },
        limit(n) { q.lim = n; return Promise.resolve({ data: rows.filter((r) => q.filters.every((f) => f(r))).slice(0, n), error: null }); },
        update(patch) {
          return { in(col, ids) { for (const r of rows) if (ids.includes(r[col])) Object.assign(r, patch); return Promise.resolve({ error: null }); } };
        },
      };
      return api;
    },
    storage: {
      from(name) {
        return { remove(paths) { const gone = paths.filter((p) => bucket.delete(name + "/" + p)); return Promise.resolve({ data: gone.map((n) => ({ name: n })), error: null }); } };
      },
    },
  };
}

/** A row as the database writes it: expires_at is created_at plus whatever
 * default the migrations leave on teacher_uploads (read from the files, not
 * assumed), so a 30-day default makes the 15-day row survive and this fails. */
const upload = (id, ageDays, now) => {
  const created = now - ageDays * DAY_MS;
  const keep = defaultDays("teacher_uploads");
  return { id, object_path: "t/" + id, created_at: new Date(created).toISOString(), expires_at: new Date(created + keep * DAY_MS).toISOString(), purged_at: null };
};

test("the purge removes a 15-day-old upload and keeps a 13-day-old one", async () => {
  const now = Date.now();
  const tables = { teacher_uploads: [upload("u15", 15, now), upload("u13", 13, now)], uploads: [] };
  const bucket = new Set(["teacher-documents/t/u15", "teacher-documents/t/u13"]);
  const handler = await loadPurge(fakeSupabase(tables, bucket));
  const res = await handler(nightly());
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.teacher_uploads, { due: 1, deleted: 1 });
  assert.deepEqual([...bucket], ["teacher-documents/t/u13"], "only the 15-day file is gone");
  assert.ok(tables.teacher_uploads.find((r) => r.id === "u15").purged_at, "15-day row marked purged");
  assert.equal(tables.teacher_uploads.find((r) => r.id === "u13").purged_at, null, "13-day row untouched");
});

// 14 Dec 2026: one run used to purge one batch of 200 rows per table and stop,
// so a day with more than 200 due rows left the rest a day past 14 days.
test("one run purges every due row, however many batches that takes", async () => {
  const now = Date.now();
  const rows = Array.from({ length: 450 }, (_, i) => upload("old" + i, 15, now));
  rows.push(upload("new", 13, now));
  const tables = { teacher_uploads: rows, uploads: [] };
  const bucket = new Set(rows.map((r) => "teacher-documents/" + r.object_path));
  const handler = await loadPurge(fakeSupabase(tables, bucket));
  const res = await handler(nightly());
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.deepEqual(body.teacher_uploads, { due: 450, deleted: 450 });
  assert.deepEqual([...bucket], ["teacher-documents/t/new"]);
  assert.equal(tables.teacher_uploads.filter((r) => !r.purged_at).length, 1);
});

test("a storage failure leaves the rows for the next run, stops after one pass, and answers 500", async () => {
  const now = Date.now();
  const tables = { teacher_uploads: Array.from({ length: 250 }, (_, i) => upload("x" + i, 15, now)), uploads: [] };
  const fake = fakeSupabase(tables, new Set());
  let removes = 0;
  fake.storage.from = () => ({ remove: () => { removes++; return Promise.resolve({ error: { message: "503 from storage" } }); } });
  const handler = await loadPurge(fake);
  const res = await handler(nightly());
  const body = await res.json();
  assert.equal(res.status, 500, "pg_cron only logs 'succeeded'; the reply itself has to say it failed");
  assert.equal(body.ok, false);
  assert.equal(removes, 1, "one failed batch, not a loop over the same rows");
  assert.equal(body.teacher_uploads.deleted, 0);
  assert.equal(body.teacher_uploads.more, true);
  assert.deepEqual(body.teacher_uploads.failures, ["teacher-documents: 503 from storage"]);
  assert.ok(tables.teacher_uploads.every((r) => r.purged_at === null), "nothing marked purged that is still there");
});

// 22 Dec 2026 audit: a file whose row was lost was invisible to the purge.
test("the purge also removes old files that no upload row names, in as many batches as it takes", async () => {
  const lost = Array.from({ length: 450 }, (_, i) => "t/lost" + i);
  const tables = { teacher_uploads: [upload("u13", 13, Date.now())], uploads: [], lost };
  const bucket = new Set([...lost, "t/u13"].map((p) => "teacher-documents/" + p));
  const res = await (await loadPurge(fakeSupabase(tables, bucket)))(nightly());
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body.files_without_row, { due: 450, deleted: 450 });
  assert.deepEqual([...bucket], ["teacher-documents/t/u13"]);
});

test("a lost file that cannot be removed is reported, not looped on", async () => {
  const tables = { teacher_uploads: [], uploads: [], lost: ["t/a"] };
  const fake = fakeSupabase(tables, new Set(["teacher-documents/t/a"]));
  fake.storage.from = () => ({ remove: async () => ({ data: null, error: { message: "503 from storage" } }) });
  const res = await (await loadPurge(fake))(nightly());
  assert.equal(res.status, 500);
  assert.deepEqual((await res.json()).files_without_row.failures, ["503 from storage"]);
});

test("files Storage says nothing about, but did not remove, are a failed run", async () => {
  const tables = { teacher_uploads: [], uploads: [], lost: ["t/a"] };
  const fake = fakeSupabase(tables, new Set(["teacher-documents/t/a"]));
  fake.storage.from = () => ({ remove: async () => ({ data: [], error: null }) });
  const res = await (await loadPurge(fake))(nightly());
  assert.equal(res.status, 500);
});

test("one lost file that never goes does not keep the others past their time", async () => {
  const lost = Array.from({ length: 450 }, (_, i) => "t/l" + i);
  const bucket = new Set(lost.map((p) => "teacher-documents/" + p));
  const fake = fakeSupabase({ teacher_uploads: [], uploads: [], lost }, bucket);
  const real = fake.storage.from("teacher-documents");
  fake.storage.from = () => ({ remove: (paths) => real.remove(paths.filter((p) => p !== "t/l0")) });
  const res = await (await loadPurge(fake))(nightly());
  assert.equal(res.status, 500);
  assert.deepEqual([...bucket], ["teacher-documents/t/l0"]);
});

test("the purge never touches the regression-fixtures bucket", async () => {
  const now = Date.now();
  const fixture = { ...upload("f", 15, now), bucket_id: "regression-fixtures" };
  const tables = { teacher_uploads: [], uploads: [fixture] };
  const bucket = new Set(["regression-fixtures/t/f"]);
  const handler = await loadPurge(fakeSupabase(tables, bucket));
  await handler(nightly());
  assert.deepEqual([...bucket], ["regression-fixtures/t/f"]);
  assert.equal(fixture.purged_at, null);
});

// 22 Dec 2026: Supabase no longer checks who calls (its check only knows the old
// project keys), so the function has to.
test("the purge does nothing for a caller without the cleanup key", async () => {
  for (const [headers, checkFails, status] of [
    [{}, false, 401],
    [{ "x-cleanup-key": "" }, false, 401],
    [{ "x-cleanup-key": "wrong" }, false, 401],
    [{ authorization: `Bearer ${KEY}`, apikey: KEY }, false, 401],
    [{ "x-cleanup-key": KEY }, true, 500],
  ]) {
    const tables = { teacher_uploads: [upload("u15", 15, Date.now())], uploads: [], lost: ["t/lost"] };
    const bucket = new Set(["teacher-documents/t/u15", "teacher-documents/t/lost"]);
    const fake = fakeSupabase(tables, bucket);
    if (checkFails) fake.rpc = async () => ({ data: null, error: { message: "database away" } });
    const res = await (await loadPurge(fake))(new Request("http://fake/", { method: "POST", headers }));
    assert.equal(res.status, status, JSON.stringify(headers));
    assert.equal((await res.json()).ok, false);
    assert.equal(bucket.size, 2, "no file removed");
    assert.equal(tables.teacher_uploads[0].purged_at, null);
  }
});

test("the purge uses the new secret key, and the older variable only without it", async () => {
  for (const [SUPABASE_SECRET_KEYS, used] of [['{"default":"new","site":"other"}', "new"], [undefined, "old"], ["not json", "old"], ['{"site":"other"}', "old"], ["null", "old"]]) {
    const fake = fakeSupabase({ teacher_uploads: [], uploads: [] }, new Set());
    const res = await (await loadPurge(fake, { SUPABASE_SECRET_KEYS }))(nightly());
    assert.equal(res.status, 200);
    assert.equal(fake.usedKey, used, String(SUPABASE_SECRET_KEYS));
  }
});

test("the nightly job holds no key, only where to find its own", () => {
  const sql = readFileSync("supabase/migrations/20261222160000_photo_cleanup_has_its_own_key.sql", "utf8");
  assert.match(sql, /'x-cleanup-key', \(select decrypted_secret from vault\.decrypted_secrets where name = 'photo_cleanup_key'\)/);
  assert.doesNotMatch(sql, /eyJ|sb_secret_|'Authorization'/);
});

// ---- 3. what the pages and the app say -----------------------------------

const LEGAL = ["privacy", "how-we-use-ai", "student-data-privacy", "dpa"].map((p) => [p, readFileSync(`content/legal/${p}.md`, "utf8")]);
const IN_APP = ["components/teacher-planning.tsx", "lib/account-export.ts", "components/teacher-review.tsx"].map((p) => [p, readFileSync(p, "utf8")]);
const FLOW = readFileSync("docs/student-data-flow.md", "utf8");
const REPLAY = readFileSync("docs/regression-replay.md", "utf8");

test("every published page states 14 days after upload for student work photos", () => {
  for (const [name, md] of LEGAL) {
    assert.match(md, /deleted automatically 14 days after upload/i, name);
  }
  assert.match(FLOW, /\*\*14 days from upload\*\*/);
});

test("no page or screen still says 30 days for photos, or deletion on confirm", () => {
  const stale = [
    /30 days after upload/i,
    /30 days from upload/i,
    /(deleted|delete[sd]?)[^.|]{0,40}(as soon as|once|when) (you|the teacher) confirms?/i,
    /free up the photos/i,
    /deletion-on-confirm/i,
    /confirming[^.|]{0,60}\bdeletes\b(?!\s+(no|nothing)\b)/i,
    /30-day (image window|window|purge|clean-?up|retention)/i,
  ];
  for (const [name, text] of [...LEGAL, ...IN_APP, ["docs/student-data-flow.md", FLOW], ["docs/regression-replay.md", REPLAY]]) {
    for (const re of stale) assert.doesNotMatch(text, re, `${name}: ${re}`);
  }
});

test("the in-app download notes say 14 days", () => {
  for (const [name, text] of IN_APP.slice(0, 2)) assert.match(text, /14 days after upload/, name);
});

test("no page carries a made-up effective date", () => {
  // The pages are still drafts: their effective date is filled in when they are
  // published, not when this change was written (the October date #133 used
  // had gone stale by the time it merged). A real date here must be set on
  // purpose at publication, and still be marked as a draft until then.
  for (const [name, md] of LEGAL) {
    assert.match(md, /DRAFT/, name);
    assert.doesNotMatch(md, /(Effective date|Last updated): [A-Z][a-z]+ \d{1,2}, \d{4}/, name);
  }
});
