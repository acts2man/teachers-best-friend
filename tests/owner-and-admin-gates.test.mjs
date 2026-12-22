// Found by breaking the app on purpose (22 Dec 2026 readiness audit).
//
// Three checks could be deleted with the whole suite still green: the gate on
// an admin action, the owner filter on reading a stored file, and the teacher
// filter on a class scan in progress. The database refuses most of what they
// refuse too, but app/api/scans/session uses the service role, where row-level
// security does not apply and the filter is the only thing there is.
//
// These run the real modules. Only the edges are replaced, and the fake
// database really filters its rows: a query that forgets `owner_id` gets the
// other teacher's row back, as it would from Postgres with no policy in force.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function bundle(entry, stubs) {
  const r = buildSync({
    entryPoints: [entry],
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
  return m.exports;
}

/** Tables whose filters work. `files` are the stored objects, by path. */
function fakeClient(tables, files = {}) {
  const removed = [];
  const from = (table) => {
    const rows = (tables[table] ??= []);
    let match = () => true;
    let verb = "select";
    let change = {};
    const and = (next) => {
      const prev = match;
      match = (row) => prev(row) && next(row);
      return q;
    };
    const run = () => {
      const hit = rows.filter(match);
      if (verb === "delete") tables[table] = rows.filter((r) => !hit.includes(r));
      if (verb === "update") for (const row of hit) Object.assign(row, change);
      return hit;
    };
    const q = {
      select: () => q,
      order: () => q,
      limit: () => q,
      delete: () => ((verb = "delete"), q),
      update: (values) => ((verb = "update"), (change = values), q),
      eq: (k, v) => and((r) => r[k] === v),
      lt: (k, v) => and((r) => r[k] < v),
      is: (k, v) => and((r) => (r[k] ?? null) === v),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (ok, fail) => Promise.resolve({ data: run(), error: null }).then(ok, fail),
    };
    return q;
  };
  return {
    from,
    removed,
    storage: {
      from: () => ({
        download: async (p) => ({ data: files[p] ? new Blob([files[p]]) : null, error: null }),
        remove: async (paths) => (removed.push(...paths), { error: null }),
      }),
    },
  };
}

// ---------------------------------------------------------------
// Admin actions
// ---------------------------------------------------------------

/** Stands for the redirect the real gate throws at someone who is not allowed. */
const refused = new Error("NEXT_REDIRECT");

function adminActions({ admin = false, appManager = false } = {}) {
  const touched = [];
  // Records any use of the service-role client, however it is used.
  const db = new Proxy(
    {},
    {
      get: (_, name) => {
        touched.push(String(name));
        throw new Error("the database was reached");
      },
    },
  );
  const client = () => db;
  const gate = (ok) => async () => {
    if (!ok) throw refused;
    return { id: "admin-1", email: "admin@school.org" };
  };
  const actions = bundle("app/admin/actions.ts", {
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: () => {} },
    "next/headers": { headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) },
    "@/lib/admin-gate": { requireAdmin: gate(admin), requireAppManager: gate(appManager) },
    "@/lib/supabase-admin": { supabaseAdmin: client },
    "@/lib/supabase/service": { createServiceClient: client },
    "@/lib/account-deletion-server": {
      deleteTeacherAccount: async () => touched.push("deleteTeacherAccount"),
      purgeTeacherDocuments: async () => touched.push("purgeTeacherDocuments"),
    },
  });
  return { actions, touched };
}

function form() {
  const fd = new FormData();
  fd.set("teacher_id", "teacher-1");
  fd.set("confirm", "RESET");
  return fd;
}

// Read from the file, so an action added later is covered without being listed.
const ACTIONS = Object.keys(adminActions().actions);

test("there are admin actions to check", () => {
  assert.ok(ACTIONS.length >= 13, `found ${ACTIONS.length}`);
});

for (const name of ACTIONS) {
  test(`admin action ${name}: refused to a non-admin before the database is touched`, async () => {
    const { actions, touched } = adminActions();
    await assert.rejects(() => actions[name](form()), (e) => e === refused);
    assert.deepEqual(touched, []);
  });

  test(`admin action ${name}: the refusal is the gate's doing, an allowed caller gets through`, async () => {
    const { actions, touched } = adminActions({ admin: true, appManager: true });
    await assert.rejects(() => actions[name](form()), /the database was reached/);
    assert.ok(touched.length > 0);
  });
}

test("making someone an app manager takes an app manager, not just an admin", async () => {
  const { actions, touched } = adminActions({ admin: true, appManager: false });
  await assert.rejects(() => actions.setAppManagerRole(form()), (e) => e === refused);
  assert.deepEqual(touched, []);
});

// ---------------------------------------------------------------
// Stored files
// ---------------------------------------------------------------

function fileServer() {
  const tables = {
    teacher_uploads: [
      {
        id: "file-b",
        owner_id: "teacher-b",
        name: "page.jpg",
        object_path: "teacher-b/file-b.jpg",
        mime: "image/jpeg",
        size: 3,
        content_sha256: "hash-b",
        page_count: 1,
      },
    ],
  };
  const client = fakeClient(tables, { "teacher-b/file-b.jpg": "abc" });
  const server = bundle("lib/teacher-server.ts", {
    "next/headers": { cookies: async () => ({ get: () => undefined }), headers: async () => new Map() },
    "@/lib/supabase/server": { createClient: async () => client, hasSupabaseConfig: () => true },
    "@/lib/supabase/service": { createServiceClient: () => client },
    "@/lib/page-count": { countPages: async () => 1, contentHash: async () => "" },
    "@/lib/impersonation-guard": { impersonationRefusal: () => null },
  });
  return { server, tables, client };
}

test("a stored file opens for its owner and not for another teacher who has its id", async () => {
  const { server } = fileServer();
  assert.equal((await server.readDocument("teacher-b", "file-b")).ownerId, "teacher-b");
  assert.equal(await server.readDocument("teacher-a", "file-b"), null);
});

test("another teacher's file is not deleted, neither the photo nor its record", async () => {
  const { server, tables, client } = fileServer();
  assert.equal(await server.deleteDocument("teacher-a", "file-b"), false);
  assert.deepEqual(client.removed, []);
  assert.equal(tables.teacher_uploads.length, 1);

  assert.equal(await server.deleteDocument("teacher-b", "file-b"), true);
  assert.deepEqual(client.removed, ["teacher-b/file-b.jpg"]);
  assert.equal(tables.teacher_uploads.length, 0);
});

test("the same photo uploaded by two teachers is never matched across them", async () => {
  const { server } = fileServer();
  assert.equal((await server.findUploadByHash("teacher-b", "hash-b")).id, "file-b");
  assert.equal(await server.findUploadByHash("teacher-a", "hash-b"), null);
});

// ---------------------------------------------------------------
// A class scan in progress
// ---------------------------------------------------------------

function scanSession(teacher) {
  const tables = {
    class_scan_sessions: [
      {
        teacher_id: "teacher-b",
        assessment_id: "test-1",
        state: { groups: ["a student's page"] },
        revision: 4,
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
    ],
  };
  class HttpError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  const route = bundle("app/api/scans/session/route.ts", {
    "@/lib/teacher-server": {
      HttpError,
      guardOrigin: () => {},
      owningTeacherId: async () => teacher,
      writingTeacherId: async () => teacher,
      apiError: (e) => Response.json({ error: e.message }, { status: e.status ?? 503 }),
    },
    "@/lib/supabase/server": { hasSupabaseConfig: () => true },
    "@/lib/supabase/service": { createServiceClient: () => fakeClient(tables) },
  });
  return { route, tables };
}

const SESSION_URL = "https://example.test/api/scans/session?assessmentId=test-1";

test("a scan in progress is returned to its own teacher only", async () => {
  const own = await scanSession("teacher-b").route.GET(new Request(SESSION_URL));
  assert.deepEqual(await own.json(), { state: { groups: ["a student's page"] }, revision: 4, scan: null });

  const other = await scanSession("teacher-a").route.GET(new Request(SESSION_URL));
  assert.equal(other.status, 200);
  assert.deepEqual(await other.json(), { state: null, revision: 0, scan: null });
});

test("clearing a scan in progress leaves another teacher's alone", async () => {
  const other = scanSession("teacher-a");
  assert.equal((await other.route.DELETE(new Request(SESSION_URL, { method: "DELETE" }))).status, 200);
  assert.equal(other.tables.class_scan_sessions.length, 1);
  // Naming the scan (its row has no name yet, so any name would do) is no way in.
  await other.route.DELETE(new Request(SESSION_URL + "&scan=x", { method: "DELETE" }));
  assert.equal(other.tables.class_scan_sessions.length, 1);

  const own = scanSession("teacher-b");
  assert.equal((await own.route.DELETE(new Request(SESSION_URL, { method: "DELETE" }))).status, 200);
  assert.equal(own.tables.class_scan_sessions.length, 0);
});

test("saving a scan in progress never writes over another teacher's scan of the same test", async () => {
  // Two teachers, the same test id, the same revision: only the teacher filter
  // tells the rows apart.
  const { route, tables } = scanSession("teacher-a");
  const theirs = tables.class_scan_sessions[0];
  const mine = { ...theirs, teacher_id: "teacher-a", state: { groups: [] } };
  tables.class_scan_sessions.push(mine);

  const response = await route.PUT(
    new Request("https://example.test/api/scans/session", {
      method: "PUT",
      body: JSON.stringify({ assessmentId: "test-1", state: { groups: ["mine"] }, baseRevision: 4 }),
    }),
  );
  assert.deepEqual(await response.json(), { revision: 5, scan: null });
  assert.deepEqual(mine.state, { groups: ["mine"] });
  assert.deepEqual(theirs.state, { groups: ["a student's page"] });
  assert.equal(theirs.revision, 4);
});
