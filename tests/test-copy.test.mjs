// A Netlify build that is not the live site never gets the live database's
// address. Loads the real next.config.ts, once per kind of build.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const LIVE = "https://live.supabase.invalid";
const code = buildSync({ entryPoints: ["next.config.ts"], bundle: true, platform: "node", format: "cjs", write: false, external: ["next"] }).outputFiles[0].text;

function build(env) {
  const before = { ...process.env };
  try {
    for (const k of ["NETLIFY", "CONTEXT"]) delete process.env[k];
    Object.assign(process.env, env, { NEXT_PUBLIC_SUPABASE_URL: LIVE });
    const m = { exports: {} };
    new Function("module", "exports", "require", code)(m, m.exports, createRequire(import.meta.url));
    return { url: process.env.NEXT_PUBLIC_SUPABASE_URL, notice: m.exports.default.env.TEST_COPY };
  } finally {
    process.env = before;
  }
}

test("a preview, a branch build or an unnamed Netlify build is cut off, and says so", () => {
  for (const CONTEXT of ["deploy-preview", "branch-deploy", "dev", "staging", undefined]) {
    const b = build({ NETLIFY: "true", ...(CONTEXT && { CONTEXT }) });
    assert.notEqual(b.url, LIVE, String(CONTEXT));
    assert.match(b.url, /\.invalid$/);
    assert.equal(b.notice, "1");
  }
});

test("the live site and a developer's own build keep theirs", () => {
  for (const env of [{ NETLIFY: "true", CONTEXT: "production" }, {}]) assert.deepEqual(build(env), { url: LIVE, notice: "" });
});
