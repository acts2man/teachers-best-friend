// The class-scan screen asks the account for changes every few seconds while it
// also saves its own. An answer that left the account BEFORE a save landed but
// arrives AFTER it is out of date, and must change nothing (22 Dec 2026).
//
// Two ways it used to go wrong, both with the account answering truthfully:
//  (a) asked before the first save, answered after: "nothing here" was taken as
//      "the other device cleared this", and the pages vanished from the screen;
//  (b) asked before "Start over", answered after: the cleared pages came back.
// The account here is a small in-memory one that keeps what it is sent; only
// the timing of one answer is held back.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (ok, m) => (ok ? pass : fail).push(m);

const browser = await chromium.launch({ executablePath: chromiumPath() });
const maker = await browser.newPage();
const files = (
  await maker.evaluate(() =>
    [1, 2, 3, 4].map((n) => {
      const c = document.createElement("canvas");
      c.width = 850;
      c.height = 1100;
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 850, 1100);
      g.fillStyle = "#111";
      g.font = "40px sans-serif";
      g.fillText("Demo worksheet page " + n, 60, 120);
      return c.toDataURL("image/jpeg", 0.85);
    }))
).map((u, i) => ({ name: `page-${i}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from(u.split(",")[1], "base64") }));
await maker.close();

const workspace = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
workspace.classes = workspace.classes.map((c) => ({ ...c, demo: false }));

for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  let account = { state: null, revision: 0 };
  /** Set to hold the next read's answer; it carries what the account held when asked. */
  let hold = null;
  const waitFor = async (test, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      if (await test()) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  };
  await ctx.route("**/api/workspace", (r) =>
    r.fulfill(json(r.request().method() === "GET"
      ? { workspace, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }
      : { revision: 8 })));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  let uploads = 0;
  await ctx.route("**/api/uploads**", (r) =>
    r.request().method() === "POST"
      ? r.fulfill(json({ id: "upload-" + ++uploads, name: "page.jpg", size: 90000, mime: "image/jpeg", pages: 1 }))
      : r.fulfill(json({}, 404)));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", async (r) => {
    const method = r.request().method();
    if (method === "PUT") {
      const { state, baseRevision } = JSON.parse(r.request().postData());
      if (account.revision !== baseRevision) return r.fulfill(json(account, 409));
      account = { state, revision: baseRevision + 1 };
      return r.fulfill(json({ revision: account.revision }));
    }
    if (method === "DELETE") {
      account = { state: null, revision: 0 };
      return r.fulfill(json({ ok: true }));
    }
    const answer = json(account);
    if (hold && !hold.asked) {
      hold.asked = true;
      await hold.until;
    }
    return r.fulfill(answer).catch(() => {});
  });
  const page = await ctx.newPage();
  const askNow = async () => {
    let release;
    hold = { asked: false, until: new Promise((r) => (release = r)) };
    const mine = hold;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    if (!(await waitFor(() => mine.asked))) throw new Error("the screen never asked the account");
    return release;
  };
  const grade = page.getByRole("button", { name: /^Grade/i }).first();
  try {
    await page.goto(`${BASE}/assessments?id=ela-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });

    // (a) Asked while the account is empty; the pages are saved; then the answer.
    await page.locator('input[aria-label="Import a roll of photos of the whole class"]').setInputFiles(files);
    const importButton = page.getByRole("button", { name: /Import 2 students/i });
    await importButton.waitFor({ timeout: 20000 });
    let release = await askNow();
    await importButton.click();
    await grade.waitFor({ timeout: 20000 });
    check(await waitFor(() => account.revision > 0), `${tag}: the pages are saved to the account`);
    await page.waitForTimeout(500);
    let vanished = 0;
    release();
    for (let i = 0; i < 30; i++) {
      if (!(await grade.isVisible())) vanished++;
      await page.waitForTimeout(100);
    }
    check(vanished === 0, `${tag}: an answer older than the save does not take the pages off the screen (missing in ${vanished} of 30 looks)`);

    // (b) Asked while the account holds the pages; started over; then the answer.
    hold = null;
    if (!(await grade.isVisible())) await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await grade.waitFor({ timeout: 20000 });
    release = await askNow();
    await page.locator("summary", { hasText: /^More options$/ }).first().click();
    await page.getByRole("button", { name: "Start over", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Start over", exact: true }).click();
    check(await waitFor(async () => account.revision === 0 && !(await grade.isVisible())), `${tag}: Start over clears the screen and the account`);
    await page.waitForTimeout(300);
    release();
    await page.waitForTimeout(2500);
    check(!(await grade.isVisible()), `${tag}: an answer older than Start over does not bring the pages back`);
    check(account.state === null, `${tag}: and nothing is put back on the account`);
  } catch (e) {
    fail.push(`${tag}: could not drive the flow: ${String(e).split("\n")[0]}`);
    await page.screenshot({ path: join(OUT, `scan-stale-read-FAILED-${tag}.png`), fullPage: true });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
