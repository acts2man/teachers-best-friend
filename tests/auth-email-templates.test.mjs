// Branded account emails (send-auth-email, Supabase's Send Email hook) and the
// reset-link routing around them. The edge function itself runs on Deno and is
// proven live (docs/system-map.md, "Account emails"); what it renders and who it
// sends as are plain TypeScript and checked here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

function load(entry) {
  const r = buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: process.cwd() });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  return m.exports;
}

const T = load("supabase/functions/_shared/email-templates.ts");
const R = load("supabase/functions/_shared/resend.ts");
const P = load("lib/password-recovery.ts");

const SUPA = "https://mmzbgmquhfdfqaootrvh.supabase.co";
const REDIRECT = "https://gradelume.com/auth/callback?next=%2Freset-password";

test("the button is Supabase's verify address, carrying the token, type and redirect", () => {
  const link = T.confirmationUrl(SUPA + "/", "pkce_abc", "recovery", REDIRECT);
  const u = new URL(link);
  assert.equal(u.origin + u.pathname, SUPA + "/auth/v1/verify");
  assert.equal(u.searchParams.get("token"), "pkce_abc");
  assert.equal(u.searchParams.get("type"), "recovery");
  assert.equal(u.searchParams.get("redirect_to"), REDIRECT);
  assert.equal(new URL(T.confirmationUrl(SUPA, "h", "signup", "")).searchParams.has("redirect_to"), false);
});

test("every account email type renders branded, with its link, the reply note and footer", () => {
  const link = T.confirmationUrl(SUPA, "hash123", "x", REDIRECT);
  for (const type of T.AUTH_EMAIL_TYPES) {
    const e = T.renderAuthEmail(type, type === "reauthentication" ? "" : link, "123456", { newEmail: "new@example.com" });
    assert.match(e.subject, /GradeLume/, type);
    assert.ok(e.html.includes(T.LOGO_URL), `${type}: logo`);
    assert.ok(e.html.includes("This inbox isn&#39;t monitored. Just hit reply and it reaches us."), `${type}: reply note (html)`);
    assert.ok(e.text.includes(T.REPLY_NOTE), `${type}: reply note (text)`);
    assert.ok(e.text.includes("gradelume.com"), `${type}: footer`);
    if (type === "reauthentication") {
      assert.ok(e.html.includes("123456") && e.text.includes("123456"), "reauthentication shows the code");
      assert.ok(!e.html.includes("/auth/v1/verify"), "reauthentication has no link");
    } else {
      // The href is HTML-escaped (& -> &amp;); the text part carries the raw link.
      assert.ok(e.html.includes(`href="${T.escapeHtml(link)}"`), `${type}: button href`);
      assert.ok(e.text.includes(link), `${type}: text link`);
    }
  }
  assert.match(T.renderAuthEmail("recovery", "https://x", "").subject, /Reset your GradeLume password/);
  assert.match(T.renderAuthEmail("signup", "https://x", "").subject, /Confirm your GradeLume account/);
});

test("email change words both directions and escapes the new address", () => {
  const evil = '"><script>x</script>@example.com';
  const toCurrent = T.renderAuthEmail("email_change", "https://x", "1", { newEmail: evil, toCurrent: true });
  const toNew = T.renderAuthEmail("email_change", "https://x", "1", { newEmail: evil });
  assert.match(toCurrent.html, /Someone asked to change the email/);
  assert.match(toNew.html, /as the new email/);
  for (const e of [toCurrent, toNew]) assert.ok(!e.html.includes("<script>"), "address escaped in HTML");
  assert.ok(toNew.text.includes(evil), "plain text shows the address as typed");
});

test("an unknown type still sends something usable rather than failing the hook", () => {
  const e = T.renderAuthEmail("something_new", "https://x/verify", "");
  assert.ok(e.html.includes("https://x/verify") && e.text.includes("https://x/verify"));
  const c = T.renderAuthEmail("something_new", "", "999");
  assert.ok(c.html.includes("999") && c.text.includes("999"));
  // A security notice carries neither: no dead button, no empty code box.
  const n = T.renderAuthEmail("password_changed_notification", "", "");
  assert.ok(!n.html.includes("href=\"\"") && !n.html.includes("letter-spacing:6px"), "no empty button or code");
  assert.match(n.subject, /change to your GradeLume account/);
  const src = readFileSync("supabase/functions/send-auth-email/index.ts", "utf8");
  assert.match(src, /action\.endsWith\("_notification"\) \|\| !data\.token_hash/);
});

test("From and Reply-To follow the standing email rules", async () => {
  assert.equal(R.FROM_ADDRESS, "GradeLume <noreply@mailappsender.com>");
  assert.equal(R.REPLY_TO, "support@gradelume.com");
  assert.equal(R.OWNER_INBOX, "support@gradelume.com");
  let sent;
  const fake = async (url, init) => {
    sent = { url, init };
    return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
  };
  const id = await R.sendEmail("re_test", { to: "t@example.com", subject: "s", html: "<p>h</p>", text: "t" }, fake);
  assert.equal(id, "em_1");
  assert.equal(sent.url, "https://api.resend.com/emails");
  assert.equal(sent.init.headers.Authorization, "Bearer re_test");
  const body = JSON.parse(sent.init.body);
  assert.deepEqual(body.to, ["t@example.com"]);
  assert.equal(body.from, R.FROM_ADDRESS);
  assert.equal(body.reply_to, "support@gradelume.com");
  const refusing = async () => new Response('{"message":"domain not verified"}', { status: 403 });
  await assert.rejects(R.sendEmail("k", { to: "a@b.c", subject: "s", html: "h", text: "t" }, refusing), /resend 403: .*domain not verified/);
});

test("the hook function verifies the signature, uses no Supabase key, and is wired to the shared files", () => {
  const src = readFileSync("supabase/functions/send-auth-email/index.ts", "utf8");
  assert.match(src, /standardwebhooks/);
  assert.match(src, /SEND_EMAIL_HOOK_SECRET/);
  assert.match(src, /hookError\(401, "invalid signature"\)/);
  assert.doesNotMatch(src, /SERVICE_ROLE|SECRET_KEYS|ANON_KEY|PUBLISHABLE/);
  assert.match(src, /from "\.\.\/_shared\/email-templates\.ts"/);
  assert.match(src, /from "\.\.\/_shared\/resend\.ts"/);
  // No address in the logs.
  for (const line of src.split("\n").filter((l) => /console\.(log|error)/.test(l))) assert.doesNotMatch(line, /user\.\w+|new_email/, line);
});

function jwt(payload) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "ES256" })}.${b(payload)}.sig`;
}

test("a session made by a reset link is recognised from its amr claim", () => {
  assert.equal(P.isRecoverySession(jwt({ amr: [{ method: "recovery", timestamp: 1 }] })), true);
  assert.equal(P.isRecoverySession(jwt({ amr: [{ method: "password", timestamp: 1 }] })), false);
  assert.equal(P.isRecoverySession(jwt({ amr: [{ method: "otp" }], name: "Zoë" })), false);
  for (const bad of [null, undefined, "", "nope", "a.!!!.c", jwt({})]) assert.equal(P.isRecoverySession(bad), false, String(bad));
});

test("a failed link goes to the reset page's expired state only when it was a reset", () => {
  assert.equal(P.failedLinkTarget("/reset-password"), "/reset-password?link=invalid");
  assert.equal(P.failedLinkTarget("/app"), "/login?error=confirmation");
});

test("an email link's code that landed on the home page is sent to the callback", () => {
  const code = "3f2b8c1e-1a2b-4c3d-9e8f-0123456789ab";
  assert.equal(P.strayAuthLinkTarget({ pathname: "/", search: `?code=${code}` }), `/auth/callback?code=${code}&next=%2Fapp`);
  assert.equal(P.strayAuthLinkTarget({ pathname: "/", search: `?x=1&code=${code}` }), `/auth/callback?code=${code}&next=%2Fapp`);
  // Every other page is left alone: the live callback's redirect keeps the
  // (already traded) code in the URL, e.g. /reset-password?code=...&next=...
  for (const pathname of ["/auth/callback", "/reset-password", "/app", "/login"])
    assert.equal(P.strayAuthLinkTarget({ pathname, search: `?code=${code}&next=%2Freset-password` }), null, pathname);
  for (const search of ["", "?code=", "?code=ABC123", "?code=<script>", "?mode=reset"]) assert.equal(P.strayAuthLinkTarget({ pathname: "/", search }), null, search);
});

test("the callback, the reset page and the root layout use these helpers", () => {
  const cb = readFileSync("app/auth/callback/route.ts", "utf8");
  assert.match(cb, /isRecoverySession\(data\.session\?\.access_token\) \? "\/reset-password" : next/);
  assert.match(cb, /failedLinkTarget\(next\)/);
  assert.match(readFileSync("app/layout.tsx", "utf8"), /<RecoveryRedirect \/>/);
  assert.match(readFileSync("app/reset-password/page.tsx", "utf8"), /get\("link"\) === "invalid"/);
  // The reset form still asks Supabase to come back through the callback.
  assert.match(readFileSync("app/login/page.tsx", "utf8"), /resetPasswordForEmail\(email, \{\s*redirectTo: `\$\{window\.location\.origin\}\/auth\/callback\?next=\$\{encodeURIComponent\("\/reset-password"\)\}`/);
});
