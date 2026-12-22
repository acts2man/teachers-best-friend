// Every route that changes something turns away a request sent by another
// website, before it looks at who is signed in or touches the database.
//
// lib/teacher-server.ts guardOrigin does the deciding (canonical-host tests);
// this checks each route actually asks it, first. Taking the call out of the
// workspace save left the whole suite green (22 Dec 2026 readiness audit).
// The list of routes is read from app/, so a new one is covered on arrival.
//
// Also here: the account-deletion route's typed email, which could be skipped
// with the suite green for the same reason.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

/** Not asked, and why. */
const EXEMPT = new Map([
  ["app/api/billing/webhook/route.ts", "Stripe's own servers call it; the signature is the proof"],
  ["app/api/scans/collect/route.ts", "our own database calls it; the one-use token is the proof, and it reads no session (tests/poll-route.test.mjs)"],
]);

/** Refuses with something other than 403: the event log never reports anything back. */
const REFUSES_WITH = new Map([["app/api/events/route.ts", 204]]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const apiError = (e) =>
  Response.json({ error: String(e?.message ?? e) }, { status: e instanceof HttpError ? e.status : 503 });

/** A module whose every function records that it was called, then fails. */
function tripwire(id, touched) {
  return new Proxy(
    {},
    {
      get: (_, name) =>
        typeof name === "symbol" || name === "__esModule"
          ? undefined
          : () => {
              touched.push(`${id} ${name}`);
              throw new Error(`${id} ${name} was reached`);
            },
    },
  );
}

const EDGES = [
  "@/lib/teacher-server",
  "@/lib/supabase/server",
  "@/lib/supabase/service",
  "@/lib/supabase-admin",
  "@/lib/admin-gate",
  "@/lib/admin-audit",
  "@/lib/regression/gate",
  "@/lib/analyze-server",
  "@/lib/account-deletion-server",
  "@/lib/billing/stripe",
  "@/lib/billing/server",
];

/** Ending a "view as" session reads the caller's own cookie first, and only that. */
const nextHeaders = { cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) };

function loadRoute(file, stubs, touched) {
  const r = buildSync({
    entryPoints: [file],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    absWorkingDir: ROOT,
    external: [...EDGES, "next/headers", "next/server"],
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  const req = (id) => stubs[id] ?? (id === "next/headers" ? nextHeaders : EDGES.includes(id) ? tripwire(id, touched) : require(id));
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, req);
  return m.exports;
}

function routeFiles(dir = "app", found = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) routeFiles(rel, found);
    else if (/^route\.[jt]sx?$/.test(e.name)) found.push(rel);
  }
  return found;
}

/** What a route really exports, however the export is written. */
function writeMethods(file) {
  const r = buildSync({
    entryPoints: [file],
    bundle: true,
    packages: "external",
    external: ["@/*"],
    format: "esm",
    write: false,
    metafile: true,
    absWorkingDir: ROOT,
    outdir: "out",
  });
  const names = Object.values(r.metafile.outputs).flatMap((o) => o.exports);
  return names.filter((n) => ["POST", "PUT", "PATCH", "DELETE"].includes(n));
}

const WRITES = routeFiles().flatMap((file) => writeMethods(file).map((method) => [file, method]));

test("the write routes were found, and every exemption still names one", () => {
  assert.ok(WRITES.length >= 20, `found ${WRITES.length}`);
  for (const file of EXEMPT.keys()) assert.ok(WRITES.some(([f]) => f === file), file);
});

for (const [file, method] of WRITES) {
  if (EXEMPT.has(file)) continue;
  test(`${method} ${file} refuses another website before doing anything`, async () => {
    const touched = [];
    const trip = tripwire("@/lib/teacher-server", touched);
    const teacherServer = new Proxy(
      {
        HttpError,
        apiError,
        guardOrigin: () => {
          throw new HttpError(403, "This request could not be verified.");
        },
      },
      { get: (own, name) => own[name] ?? trip[name] },
    );
    const route = loadRoute(file, { "@/lib/teacher-server": teacherServer }, touched);
    const request = new Request("https://example.test/x", { method, body: method === "DELETE" ? null : "{}" });
    const response = await route[method](request, { params: Promise.resolve({ id: "x" }) });
    assert.equal(response.status, REFUSES_WITH.get(file) ?? 403);
    assert.deepEqual(touched, []);
  });
}

function accountDeletion() {
  const deleted = [];
  const route = loadRoute(
    "app/api/account/delete/route.ts",
    {
      "@/lib/teacher-server": {
        HttpError,
        apiError,
        guardOrigin: () => {},
        writingTeacherId: async () => "teacher-1",
      },
      "@/lib/supabase/server": {
        hasSupabaseConfig: () => true,
        createClient: async () => ({ auth: { signOut: async () => {} } }),
      },
      "@/lib/account-deletion-server": {
        accountEmail: async () => "teacher@school.org",
        deleteTeacherAccount: async (id) => (deleted.push(id), { scansUnlinked: 0 }),
      },
    },
    [],
  );
  const send = (body) =>
    route.POST(new Request("https://example.test/x", { method: "POST", body: JSON.stringify(body) }));
  return { send, deleted };
}

test("an account is deleted only when its own email address was typed", async () => {
  for (const body of [{}, { email: "" }, { email: "someone@else.org" }, { email: true }]) {
    const { send, deleted } = accountDeletion();
    assert.equal((await send(body)).status, 400, JSON.stringify(body));
    assert.deepEqual(deleted, []);
  }
  const { send, deleted } = accountDeletion();
  assert.equal((await send({ email: "teacher@school.org" })).status, 200);
  assert.deepEqual(deleted, ["teacher-1"]);
});
