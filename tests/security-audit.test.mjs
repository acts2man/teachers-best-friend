// The December 2026 readiness audit's app-side findings, each run through the
// real module with only its edges (cookies, database, storage) stood in for.
// The database half is scripts/db/isolation-checks.sql (CI job `migrations`).
// Made-up ids only.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
const TEACHER = "11111111-1111-4111-8111-111111111111";
const MANAGER = "22222222-2222-4222-8222-222222222222";

function bundle(entry, stubs = {}) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT,
    external: ["pdfjs-dist/legacy/build/pdf.mjs", ...Object.keys(stubs)],
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  const req = (id) => (id in stubs ? stubs[id] : require(id));
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, req);
  return m.exports;
}

/** A browser's cookie jar that drops a cookie when its maxAge passes. */
function cookieJar() {
  const kept = new Map();
  return {
    now: 0,
    get(name) {
      const c = kept.get(name);
      return c && (c.until === undefined || c.until > this.now) ? { value: c.value } : undefined;
    },
    set(name, value, options = {}) {
      kept.set(name, { value, until: options.maxAge === undefined ? undefined : this.now + options.maxAge });
    },
    delete(name) { kept.delete(name); },
  };
}

/** Next, Supabase and the clock around a manager who is signed in. */
function world({ resolveError = null } = {}) {
  const jar = cookieJar();
  let session = null;
  const rpc = async (name, args) => {
    if (name === "can_impersonate") return { data: args.p_user === MANAGER, error: null };
    if (name === "start_impersonation") { session = { id: "s" + jar.now, until: jar.now + 1800 }; return { data: session.id, error: null }; }
    if (name === "resolve_impersonation") {
      if (w.resolveError) return { data: null, error: w.resolveError };
      return { data: session && args.p_session === session.id && session.until > jar.now ? TEACHER : null, error: null };
    }
    if (name === "get_workspace_json" && w.loadFails) return { data: null, error: { message: "database unavailable" } };
    if (name === "get_workspace_json") return { data: { classes: [{ id: "c", name: "of " + args.p_teacher }], students: [], assessments: [] }, error: null };
    return { data: null, error: null };
  };
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { data: {}, revision: 1 }, error: null }) };
  const svc = { rpc, from: () => q, auth: { admin: { getUserById: async () => ({ data: { user: { email: "teacher@example.invalid" } } }) } } };
  const w = { jar, resolveError, stubs: {
    "next/headers": { cookies: async () => jar, headers: async () => new Map() },
    "next/navigation": { redirect: (to) => { throw Object.assign(new Error("NEXT_REDIRECT"), { to }); } },
    "@/lib/supabase/server": { hasSupabaseConfig: () => true, createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: MANAGER } }, error: null }) } }) },
    "@/lib/supabase/service": { createServiceClient: () => svc },
    "@/lib/supabase-admin": { supabaseAdmin: () => svc },
    "./supabase-admin": { supabaseAdmin: () => svc },
  } };
  return w;
}
const start = (body = { teacherId: TEACHER }) => new Request("http://localhost/api/impersonation", { method: "POST", body: JSON.stringify(body) });

test("view-as: writes stay refused after the 30 minutes run out, until the manager's own classroom loads", async () => {
  const w = world();
  const imp = bundle("app/api/impersonation/route.ts", w.stubs);
  const server = bundle("lib/teacher-server.ts", w.stubs);
  const workspace = bundle("app/api/workspace/route.ts", w.stubs);
  assert.equal((await imp.POST(start())).status, 200);
  assert.equal(await server.owningTeacherId(), TEACHER, "reads show the teacher");
  await assert.rejects(server.writingTeacherId(), /changes are turned off/);

  // 31 minutes later the tab still holds the teacher's classroom.
  w.jar.now = 31 * 60;
  assert.equal(await server.owningTeacherId(), MANAGER, "reads have fallen back to the manager");
  await assert.rejects(server.writingTeacherId(), /changes are turned off/, "a write must still be refused: it would land in the manager's account");

  // A load that fails leaves the teacher's classroom on screen, so nothing opens.
  w.loadFails = true;
  assert.ok((await workspace.GET()).status >= 500);
  await assert.rejects(server.writingTeacherId(), /changes are turned off/);
  w.loadFails = false;

  // Loading the classroom answers with the manager's own, and ends it.
  const loaded = await (await workspace.GET()).json();
  assert.equal(loaded.impersonating, null);
  assert.equal(await server.writingTeacherId(), MANAGER, "not stranded: the manager can work again");
});

test("view-as: loading a classroom mid-session, or when the check itself fails, does not lift the refusal", async () => {
  const w = world();
  const imp = bundle("app/api/impersonation/route.ts", w.stubs);
  const server = bundle("lib/teacher-server.ts", w.stubs);
  const workspace = bundle("app/api/workspace/route.ts", w.stubs);
  await imp.POST(start());
  await workspace.GET();
  await assert.rejects(server.writingTeacherId(), /changes are turned off/);
  w.resolveError = { message: "database unavailable" };
  await workspace.GET();
  await assert.rejects(server.writingTeacherId(), /changes are turned off/);
});

test("view-as: a second session is refused inside a live one, allowed after a lapsed one", async () => {
  const w = world();
  const imp = bundle("app/api/impersonation/route.ts", w.stubs);
  await imp.POST(start());
  assert.equal((await imp.POST(start())).status, 409);
  w.jar.now = 31 * 60;
  assert.equal((await imp.POST(start())).status, 200);
});

test("view-as: starting from an admin page sets the same lasting cookie", async () => {
  const w = world();
  const gate = { requireAppManager: async () => ({ id: MANAGER, email: "" }) };
  const { startImpersonation } = bundle("lib/impersonation-actions.ts", { ...w.stubs, "@/lib/admin-gate": gate });
  const fd = new FormData();
  fd.set("teacher_id", TEACHER);
  await assert.rejects(startImpersonation(fd), /NEXT_REDIRECT/);
  w.jar.now = 24 * 3600;
  assert.ok(w.jar.get("tbf_impersonate"));
});

// ---- old addresses ---------------------------------------------------------

async function throughProxy(url, { method = "GET", context = "production" } = {}) {
  const saved = { c: process.env.CONTEXT, h: process.env.CANONICAL_HOST };
  process.env.CONTEXT = context;
  process.env.CANONICAL_HOST = "teachersbestfriend.netlify.app";
  try {
    const { NextRequest, NextResponse } = require("next/server");
    const { proxy, config } = bundle("proxy.ts", { "next/server": require("next/server"), "@/lib/supabase/proxy": { updateSession: async () => NextResponse.next() } });
    const u = new URL(url);
    const matched = config.matcher.some((m) => new RegExp("^" + m.replace("/:path*", "(/.*)?") + "$").test(u.pathname));
    if (!matched) return null;
    return await proxy(new NextRequest(url, { method, headers: { host: u.host } }));
  } finally {
    for (const [k, v] of [["CONTEXT", saved.c], ["CANONICAL_HOST", saved.h]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}
const OLD = "https://6aa86be8b9484a000816ae63--teachersbestfriend.netlify.app";

test("an old deploy address serves no admin page and runs no admin form", async () => {
  for (const page of ["/admin", "/admin/accounts/x?tab=1", "/regression"]) {
    const get = await throughProxy(OLD + page);
    assert.equal(get?.status, 307, page);
    assert.equal(get.headers.get("location"), "https://teachersbestfriend.netlify.app" + page);
    assert.equal((await throughProxy(OLD + page, { method: "POST" }))?.status, 421, page + " form");
  }
  assert.equal((await throughProxy(OLD + "/api/workspace"))?.status, 421);
});

test("the real address and a preview are not turned away", async () => {
  for (const method of ["GET", "POST"])
    assert.equal((await throughProxy("https://teachersbestfriend.netlify.app/admin", { method })).status, 200);
  assert.equal((await throughProxy("https://deploy-preview-9--teachersbestfriend.netlify.app/admin", { method: "POST", context: "deploy-preview" })).status, 200);
});

test("every API answer tells the browser and every hop not to keep it", async () => {
  // The proxy's header replaces the route's own, so it has to say this itself.
  const r = await throughProxy("https://teachersbestfriend.netlify.app/api/uploads/x");
  for (const word of ["private", "no-store", "no-transform"]) assert.match(r.headers.get("cache-control"), new RegExp("\\b" + word + "\\b"));
});

test("on Netlify every page refuses to be framed by another site", async () => {
  const saved = process.env.NETLIFY;
  const config = bundle("next.config.ts").default;
  process.env.NETLIFY = "true";
  const [rule] = await config.headers();
  delete process.env.NETLIFY;
  assert.deepEqual(await config.headers(), [], "the ChatGPT Sites build is left as it was");
  if (saved !== undefined) process.env.NETLIFY = saved;
  const value = Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
  assert.equal(rule.source, "/:path*");
  assert.match(value["Content-Security-Policy"], /frame-ancestors 'self'/);
  assert.equal(value["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(value["X-Content-Type-Options"], "nosniff");
});

// ---- deleting a teacher's files -------------------------------------------

test("every file in the teacher's folder goes, past 1,000 rows and with no row at all, and nobody else's", async () => {
  const { removeTeacherFiles } = bundle("lib/teacher-files.ts");
  const files = new Set([...Array.from({ length: 2300 }, (_, i) => `${TEACHER}/f${i}`), `${MANAGER}/keep`]);
  const calls = [];
  const bucket = {
    list: async (prefix, { limit, offset }) => ({ data: [...files].filter((f) => f.startsWith(prefix + "/")).slice(offset, offset + limit).map((f) => ({ name: f.slice(prefix.length + 1) })), error: null }),
    remove: async (paths) => { calls.push(paths.length); for (const p of paths) files.delete(p); return { error: null }; },
  };
  assert.equal(await removeTeacherFiles(bucket, TEACHER), 2300);
  assert.deepEqual([...files], [`${MANAGER}/keep`]);
  assert.ok(Math.max(...calls) <= 500);
  await assert.rejects(removeTeacherFiles(bucket, ""), /no teacher id/);
  await assert.rejects(removeTeacherFiles({ ...bucket, list: async () => ({ data: null, error: { message: "503" } }) }, TEACHER), /503/);
});

// ---- admin actions ---------------------------------------------------------

function adminActions({ auditFails = false, filesFail = false } = {}) {
  const log = [];
  const db = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "teacher@example.invalid" } } }) } },
    rpc: async (name, args) => {
      if (name === "admin_log") {
        if (auditFails) return { data: null, error: { message: "down" } };
        log.push(["audit", args.p_action]);
        return { data: 1, error: null };
      }
      log.push([name, args]);
      return { data: true, error: null };
    },
    from: (t) => ({ update: () => ({ eq: async () => { log.push(["update", t]); return { error: null }; } }) }),
  };
  const actions = bundle("app/admin/actions.ts", {
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect() {} },
    "next/headers": { headers: async () => new Headers() },
    "@/lib/admin-gate": { requireAdmin: async () => ({ id: MANAGER }), requireAppManager: async () => ({ id: MANAGER }) },
    "@/lib/supabase-admin": { supabaseAdmin: () => db },
    "@/lib/supabase/service": { createServiceClient: () => db },
    "@/lib/account-deletion-server": {
      deleteTeacherAccount: async (id) => { log.push(["delete", id]); },
      purgeTeacherDocuments: async (_svc, id, opts) => { if (filesFail) throw new Error("storage down"); log.push(["files", id, opts]); return 0; },
    },
  });
  return { actions, log };
}
const form = (o) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.set(k, v); return fd; };

test("admin reset removes the files first, then the rows; an unticked box does not keep scan history", async () => {
  const { actions, log } = adminActions();
  await actions.resetTeacher(form({ teacher_id: TEACHER, confirm: "RESET", keep_scans: "true" }));
  assert.deepEqual(log[0], ["audit", "reset_started"]);
  assert.deepEqual(log[1], ["files", TEACHER, { revokeConsent: true }]);
  assert.equal(log[2][0], "admin_reset_teacher");
  assert.equal(log[2][1].p_keep_scans, true);
  log.length = 0;
  await actions.resetTeacher(form({ teacher_id: TEACHER, confirm: "RESET" }));
  assert.equal(log[2][1].p_keep_scans, false);
  log.length = 0;
  await assert.rejects(actions.resetTeacher(form({ teacher_id: TEACHER, confirm: "no" })));
  assert.deepEqual(log, []);
});

test("admin reset keeps the rows when the files could not be removed, so it can be run again", async () => {
  const { actions, log } = adminActions({ filesFail: true });
  await assert.rejects(actions.resetTeacher(form({ teacher_id: TEACHER, confirm: "RESET" })), /storage down/);
  assert.deepEqual(log, [["audit", "reset_started"]]);
  const down = adminActions({ auditFails: true });
  await assert.rejects(down.actions.resetTeacher(form({ teacher_id: TEACHER, confirm: "RESET" })), /audit log/);
  assert.deepEqual(down.log, [], "no file goes without a record of who asked");
});

test("an admin deleting an account is recorded before anything goes, or it does not go", async () => {
  const fd = () => form({ teacher_id: TEACHER, confirm: "teacher@example.invalid" });
  const ok = adminActions();
  await ok.actions.deleteAccount(fd());
  assert.deepEqual(ok.log, [["audit", "delete_account_started"], ["delete", TEACHER]]);
  const down = adminActions({ auditFails: true });
  await assert.rejects(down.actions.deleteAccount(fd()), /audit log/);
  assert.deepEqual(down.log, []);
});

test("dismissing an alert and saving a note are audited, and do not happen when they cannot be", async () => {
  const ok = adminActions();
  await ok.actions.acknowledgeAlert(form({ alert_id: TEACHER }));
  await ok.actions.addInternalNote(form({ teacher_id: TEACHER, notes: "n" }));
  assert.deepEqual(ok.log.map((l) => l.filter((x) => typeof x === "string").join(" ")), ["audit acknowledge_alert", "acknowledge_platform_alert", "audit internal_note", "update profiles"]);
  const down = adminActions({ auditFails: true });
  await assert.rejects(down.actions.acknowledgeAlert(form({ alert_id: TEACHER })), /audit log/);
  await assert.rejects(down.actions.addInternalNote(form({ teacher_id: TEACHER, notes: "n" })), /audit log/);
  assert.deepEqual(down.log, []);
});

test("every action the app or the database writes to the audit log reads as a sentence", () => {
  const { describeAudit } = bundle("components/admin/format.ts");
  const found = new Set();
  for (const f of readdirSync("supabase/migrations").filter((n) => n.endsWith(".sql")))
    for (const m of readFileSync("supabase/migrations/" + f, "utf8").matchAll(/admin_log\(\s*p_actor,\s*'([a-z_]+)'/g)) found.add(m[1]);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + "/" + e.name) : [d + "/" + e.name]));
  for (const f of [...walk("app"), ...walk("lib")].filter((n) => /\.tsx?$/.test(n)))
    for (const m of readFileSync(f, "utf8").matchAll(/auditAdmin\(\s*admin(?:\.id)?,\s*"([a-z_]+)"(?!\s*\+)|p_action: "([a-z_]+)"/g)) found.add(m[1] ?? m[2]);
  for (const a of ["copy_fixtures", "create_cases", "revoke"]) found.add("regression_" + a);
  found.add("delete_account").add("grant_admin").add("revoke_admin");
  assert.ok(found.size > 15, [...found].join());
  const bare = [...found].filter((a) => describeAudit(a, {}) === a.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()));
  assert.deepEqual(bare, [], "these show their internal name on the audit page");
});

test("a standards lookup refuses documents before anything is read, charged or saved for everyone", () => {
  const src = readFileSync("app/api/analyze/route.ts", "utf8");
  const guard = src.indexOf('if (p.mode === "catalog" && p.uploadIds.length)');
  assert.ok(guard > 0);
  for (const later of ["await readWorkspace(user)", "readDocument(user, fid)", "startScan(\n", "shareCatalog(svc"])
    assert.ok(src.indexOf(later) > guard, later);
});
