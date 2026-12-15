// Sign-in helpers (forgot-password PR). safeNext keeps every post-sign-in and
// email-link redirect on this site: "//evil" and "/\evil" are both read by
// browsers and `new URL` as another host, and the old check let the second
// through (`/login?next=/%5Cevil.example` sent a teacher off-site after
// signing in). authMessage turns the Supabase errors a teacher can meet into
// plain English and keeps unknown ones as they are.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const r = buildSync({ entryPoints: ["lib/auth-messages.ts"], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: process.cwd() });
const m = { exports: {} };
new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
const { safeNext, authMessage } = m.exports;

test("safeNext keeps same-site paths and refuses every off-site form", () => {
  assert.equal(safeNext("/reset-password"), "/reset-password");
  assert.equal(safeNext("/billing?plan=pro"), "/billing?plan=pro");
  // Tabs and line breaks are stripped by the parser first ("/\t/x" is "//x"):
  // the second review's bypass of a string-only check.
  for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/\\/evil.example", "evil", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example"])
    assert.equal(safeNext(bad), "/app", String(bad));
  // The reason for the backslash rule, shown on the URL parser itself.
  assert.equal(new URL("/\\evil.example", "https://app.example").host, "evil.example");
  assert.equal(new URL(safeNext("/\\evil.example"), "https://app.example").host, "app.example");
  assert.equal(new URL("/\t/evil.example", "https://app.example").host, "evil.example");
  for (const v of ["/\t/evil.example", "/\n/evil.example", "/%2F/evil.example", "/\\evil.example"])
    assert.equal(new URL(safeNext(v), "https://app.example").host, "app.example", JSON.stringify(v));
  assert.equal(safeNext("/billing?plan=pro#top"), "/billing?plan=pro#top");
});

test("authMessage: known codes in plain English, unknown kept, non-errors fall back", () => {
  const err = (message, code) => Object.assign(new Error(message), code ? { code } : {});
  assert.match(authMessage(err("New password should be different from the old password.", "same_password"), "x"), /already have/);
  assert.match(authMessage(err("Password is known to be weak", "weak_password"), "x"), /too easy to guess/);
  assert.match(authMessage(err("Password update requires reauthentication.", "reauthentication_needed"), "x"), /fresh reset link/);
  assert.match(authMessage(err("For security purposes, you can only request this after 42 seconds."), "x"), /Wait a minute/);
  assert.match(authMessage(err("Failed to fetch"), "x"), /internet connection/);
  assert.match(authMessage(Object.assign(new Error("Load failed"), { name: "AuthRetryableFetchError" }), "x"), /internet connection/);
  assert.match(authMessage(Object.assign(new Error("Auth session missing!"), { name: "AuthSessionMissingError" }), "x"), /reset link has expired/);
  assert.equal(authMessage(err("Something new from Supabase"), "x"), "Something new from Supabase");
  assert.equal(authMessage("not an error", "fallback"), "fallback");
});
