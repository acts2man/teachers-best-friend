// Forgot password, and an email link that fails. Before this there was no way
// back into an account whose password was forgotten, and /auth/callback's
// ?error=confirmation was read by nothing, so a teacher whose link had expired
// landed on a blank sign-in form. Proven when, at 390x844 and 1366x768:
//   - "Forgot your password?" on sign-in shows an email-only form, and sending
//     it asks Supabase for a recovery email whose link returns through
//     /auth/callback to /reset-password, then says to open it in this browser;
//   - /login?error=confirmation explains the link failed;
//   - /reset-password with no session says the link is no good and offers a
//     new one (no form that would fail);
//   - the browser keeps its half of the link (the PKCE verifier cookie), and
//     the button rests on "Link sent" so a second click can't replace it and
//     break the first email's link; asking again is a deliberate tap;
//   - /auth/callback with a code that can't be exchanged lands on the reset
//     page's "expired" state for a reset link, otherwise on sign-in's
//     explained error (the exchange runs on the server, which these mocks
//     can't reach: it fails however example.supabase.co answers, or doesn't);
//   - the admin variant's version points to a "Forgot your password?" that is
//     on that card;
//   - /reset-password with a session (a cookie made here, standing in for the
//     one /auth/callback sets -- the server's own code exchange can't be
//     mocked from the browser) refuses two different passwords, puts
//     Supabase's "same password" error in plain English, then saves the new
//     one and opens the app;
//   - /reset-password when Supabase can't be reached says so, not "expired".
// Needs a build made with NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co
// (any key). Every Supabase call the BROWSER makes is answered here; the one
// the server makes in /auth/callback goes out and fails.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = chromiumPath();
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" };
const session = () => ({ access_token: "fake-access", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "fake-refresh", user });

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const calls = [];
  let samePassword = false;
  let offline = false;
  await ctx.route("https://example.supabase.co/**", (r) => {
    const u = new URL(r.request().url());
    calls.push({ method: r.request().method(), path: u.pathname, search: u.search, body: r.request().postData() });
    if (u.pathname === "/auth/v1/user" && offline) return r.abort("failed");
    if (u.pathname === "/auth/v1/recover") return r.fulfill(json({}));
    if (u.pathname === "/auth/v1/user" && r.request().method() === "GET") {
      const auth = r.request().headers()["authorization"] || "";
      return auth.includes("fake-access") ? r.fulfill(json(user)) : r.fulfill(json({ msg: "no session" }, 401));
    }
    if (u.pathname === "/auth/v1/user" && r.request().method() === "PUT")
      return samePassword
        ? r.fulfill(json({ code: 422, error_code: "same_password", msg: "New password should be different from the old password." }, 422))
        : r.fulfill(json(user));
    return r.fulfill(json({}, 404));
  });
  await ctx.route("**/api/**", (r) => r.fulfill(json({ error: "not in this check" }, 401)));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    // 1. Forgot password.
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Forgot your password?" }).click();
    await page.getByRole("heading", { name: "Reset your password" }).waitFor({ timeout: 5000 });
    check((await page.locator('input[type="password"]').count()) === 0, `${tag}: the reset form asks for the email only`);
    await page.getByLabel("Email").fill("teacher@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await page.getByText(/a link to choose a new password is on its way/).waitFor({ timeout: 5000 });
    const rec = calls.find((c) => c.path === "/auth/v1/recover");
    const redirect = rec ? new URL("http://x" + rec.path + rec.search).searchParams.get("redirect_to") : "";
    check(!!rec && JSON.parse(rec.body || "{}").email === "teacher@example.com", `${tag}: it asks Supabase for a recovery email`);
    check(redirect === `${BASE}/auth/callback?next=%2Freset-password`, `${tag}: whose link returns through /auth/callback to /reset-password (${redirect})`);
    check(await page.getByText(/Open it in this same browser/).isVisible(), `${tag}: and says to open it in this same browser`);
    const verifier = (await ctx.cookies()).find((c) => c.name === "sb-example-auth-token-code-verifier");
    check(!!verifier, `${tag}: the browser keeps its half of the link (verifier cookie)`);
    const send = page.getByRole("button", { name: "Link sent" });
    check(await send.isDisabled(), `${tag}: the button rests on "Link sent" (a second click can't break the first link)`);
    await page.getByRole("button", { name: "Didn’t get it? Send another link" }).click();
    check(await page.getByRole("button", { name: "Send reset link" }).isEnabled(), `${tag}: asking again is a deliberate tap`);
    await page.getByRole("button", { name: "Remembered it? Sign in" }).click();
    check((await page.locator('input[type="password"]').count()) === 1, `${tag}: "Remembered it? Sign in" goes back to sign-in`);
    // 2. A link that failed at /auth/callback.
    await page.goto(`${BASE}/login?error=confirmation`, { waitUntil: "networkidle" });
    check(await page.getByText(/That email link didn’t work/).isVisible(), `${tag}: ?error=confirmation explains the link failed`);
    // A reset link that can't be used opens the reset page's "expired" state
    // (22 Dec 2026, lib/password-recovery.ts); any other link, sign-in's explanation.
    await page.goto(`${BASE}/auth/callback?code=not-a-real-code&next=%2Freset-password`, { waitUntil: "networkidle" });
    check(/\/reset-password\?link=invalid$/.test(page.url()), `${tag}: /auth/callback with an unusable reset code lands on /reset-password?link=invalid (${page.url().replace(BASE, "")})`);
    await page.getByText(/This reset link has expired/).waitFor({ timeout: 8000 });
    check(true, `${tag}: which says the link expired`);
    await page.goto(`${BASE}/auth/callback?code=not-a-real-code&next=%2Fapp`, { waitUntil: "networkidle" });
    check(/\/login\?error=confirmation$/.test(page.url()), `${tag}: /auth/callback with any other unusable code lands on /login?error=confirmation (${page.url().replace(BASE, "")})`);
    await page.goto(`${BASE}/login?next=/admin&error=confirmation`, { waitUntil: "networkidle" });
    const adminMsg = (await page.locator(".auth-message.error").innerText()).replace(/\s+/g, " ");
    check(/Forgot your password\?/.test(adminMsg), `${tag}: the admin variant's message points to "Forgot your password?"`);
    await page.getByRole("button", { name: "Forgot your password?" }).click();
    await page.getByRole("heading", { name: "Reset your password" }).waitFor({ timeout: 5000 });
    check(page.url().endsWith("/login?mode=reset"), `${tag}: which is on the admin card and opens the reset form`);
    // 3. /reset-password with no session.
    await page.goto(`${BASE}/reset-password`, { waitUntil: "networkidle" });
    await page.getByText(/This reset link has expired/).waitFor({ timeout: 8000 });
    check((await page.locator('input[type="password"]').count()) === 0, `${tag}: no session: no form`);
    const again = page.getByRole("link", { name: "Send a new link" });
    check((await again.getAttribute("href")) === "/login?mode=reset", `${tag}: and a link to a new reset email`);
    await again.click();
    await page.getByRole("heading", { name: "Reset your password" }).waitFor({ timeout: 5000 });
    check(true, `${tag}: which opens the reset form`);
    // 4. With the session the email link gives.
    const value = "base64-" + Buffer.from(JSON.stringify(session())).toString("base64url");
    await ctx.addCookies([{ name: "sb-example-auth-token", value, url: BASE }]);
    // A failed reset link says so even in a browser that is signed in.
    await page.goto(`${BASE}/reset-password?link=invalid`, { waitUntil: "networkidle" });
    await page.getByText(/This reset link has expired/).waitFor({ timeout: 8000 });
    check((await page.locator('input[type="password"]').count()) === 0, `${tag}: a failed link shows "expired" even when signed in`);
    await page.goto(`${BASE}/reset-password`, { waitUntil: "networkidle" });
    await page.getByLabel("New password", { exact: true }).waitFor({ timeout: 8000 });
    await page.getByLabel("New password", { exact: true }).fill("a-new-password-1");
    await page.getByLabel("New password again").fill("a-new-password-2");
    await page.getByRole("button", { name: "Save new password" }).click();
    check(await page.getByText(/two passwords don’t match/).isVisible(), `${tag}: two different passwords are refused`);
    check(!calls.some((c) => c.path === "/auth/v1/user" && c.method === "PUT"), `${tag}: and nothing is sent`);
    samePassword = true;
    await page.getByLabel("New password again").fill("a-new-password-1");
    await page.getByRole("button", { name: "Save new password" }).click();
    await page.getByText(/That’s the password you already have/).waitFor({ timeout: 5000 });
    check(true, `${tag}: Supabase's "same password" error reads in plain English`);
    samePassword = false;
    await page.getByRole("button", { name: "Save new password" }).click();
    await page.waitForURL(/\/app/, { timeout: 8000 });
    const put = calls.find((c) => c.path === "/auth/v1/user" && c.method === "PUT");
    check(!!put && JSON.parse(put.body || "{}").password === "a-new-password-1", `${tag}: the new password is saved`);
    check(true, `${tag}: and the app opens`);
    // 5. Supabase out of reach: not an "expired link".
    offline = true;
    await page.goto(`${BASE}/reset-password`, { waitUntil: "domcontentloaded" });
    await page.getByText(/couldn’t check your reset link/).waitFor({ timeout: 20000 });
    check((await page.getByText(/This reset link has expired/).count()) === 0, `${tag}: Supabase out of reach says so, not "expired"`);
    offline = false;
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await page.screenshot({ path: `scripts/browser-check/out/password-reset-FAILED-${W}.png` });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
