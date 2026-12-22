// The database answers the server key only when the request comes from a
// current release of the app. Runs the real migration on a scratch Postgres,
// and the app's two server clients against a stand-in for fetch.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const MIGRATION = "supabase/migrations/20261222130000_only_the_current_app_uses_the_server_key.sql";
const VIEWS = ["accounts", "platform_stats", "daily_usage", "tickets", "cost_breakdown", "model_costs", "reteaching", "standards_coverage", "audit_log"].map((n) => `admin_${n}`);

const pg = startScratchPg();
test.after(() => pg.stop());
const run = (text) => {
  const r = pg.sql(text);
  assert.ok(r.ok, r.err);
  return r.out;
};
run(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
  ${VIEWS.map((v) => `create table public.${v} (id int);`).join("\n")}
`);
pg.file(MIGRATION);

/** What the data API does: take the caller's role, hand over the headers, run the check. */
const ask = (role, headers) =>
  pg.sql(`begin; set local role ${role};
    ${headers === undefined ? "" : `select set_config('request.headers', '${typeof headers === "string" ? headers : JSON.stringify(headers)}', true);`}
    select public.require_current_app_release(); commit;`);

test("the server key is refused without a current release", () => {
  for (const headers of [undefined, "", {}, { "x-app-release": "0" }, { "x-app-release": "" }, { "x-app-release": "one" }, { "x-app-release": "-1" }, { "x-app-release": "99999999999999" }]) {
    const r = ask("service_role", headers);
    assert.equal(r.ok, false, JSON.stringify(headers));
    assert.match(r.err, /OLD_APP_COPY/);
  }
});

test("the server key works with the release the app sends, and a later one", async () => {
  const { releaseHeaders } = load("lib/app-release.ts");
  assert.ok(ask("service_role", releaseHeaders).ok);
  assert.ok(ask("service_role", { "x-app-release": "2" }).ok);
});

test("teachers and visitors are never asked", () => {
  for (const role of ["anon", "authenticated"]) assert.ok(ask(role, {}).ok, role);
});

test("the check is registered with the data API, and the admin views can be read again", () => {
  assert.match(run("select rolconfig::text from pg_roles where rolname = 'authenticator'"), /pgrst\.db_pre_request=public\.require_current_app_release/);
  for (const v of VIEWS) assert.equal(run(`select has_table_privilege('service_role', 'public.${v}', 'select')`), "t", v);
});

function load(entry) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false,
    alias: { "server-only": path.resolve("tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, createRequire(import.meta.url));
  return m.exports;
}

test("both of the app's server clients send it", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://db.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key-not-real";
  const real = globalThis.fetch;
  try {
    for (const client of [() => load("lib/supabase-admin.ts").supabaseAdmin(), () => load("lib/supabase/service.ts").createServiceClient()]) {
      const seen = [];
      globalThis.fetch = async (_url, init) => {
        seen.push(new Headers(init.headers).get("x-app-release"));
        return new Response("[]", { headers: { "content-type": "application/json" } });
      };
      const c = client();
      await c.from("t").select("*");
      await c.rpc("f", {});
      assert.deepEqual(seen, ["1", "1"]);
    }
  } finally {
    globalThis.fetch = real;
  }
});

test("nothing else in the project uses the server key without sending it", () => {
  const files = (dir) => readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mjs|js)$/.test(n) ? [p] : [];
  });
  const users = ["app", "lib", "components", "scripts", "supabase/functions"].flatMap(files)
    .filter((f) => /SERVICE_ROLE_KEY/.test(readFileSync(f, "utf8")) && /createClient\(|\/rest\/v1/.test(readFileSync(f, "utf8")));
  assert.ok(users.length >= 5, users.join(", "));
  const { APP_RELEASE } = load("lib/app-release.ts");
  for (const f of users) {
    const text = readFileSync(f, "utf8");
    if (!/headers: releaseHeaders/.test(text)) assert.ok(text.includes(`"x-app-release": "${APP_RELEASE}"`), f);
  }
});
