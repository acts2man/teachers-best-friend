// The one-student writing upload on a phone (Michael, 4 Nov 2026, Android/Brave),
// at 412x915 (his screen) and 1366x768. This restores the four behaviour checks
// that writing-phone.mjs carried before it was removed -- the two it ALSO had
// (scroll-into-view) are gone on purpose, superseded by the camera opening in
// add-student-work{,-camera}.mjs. What stays is the per-student file picker,
// which the module tests cannot see:
//   - its accept list is the named image/pdf types, NOT "image/*" (on Android
//     "image/*" jumps straight to the phone camera, past the app camera's
//     framing guide and blur check);
//   - it does NOT set capture=, so it never forces the phone camera;
//   - "Add writing" opens that file picker;
//   - "Take a photo" opens the app camera (the shutter), not the phone's.
//
// Since PR #218 the writing tab opens on the CLASS SET, and "One student at a
// time" moved under the panel's More options (one primary camera action;
// 2 Dec 2026). So this reaches the one-student view the way writing-replace.mjs
// does: open More options, tap "One student at a time". That disclosure click
// is exactly the step whose absence made the old file time out on a stale
// (class-set) screen. Chromium's fake camera stands in; /api/* mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = chromiumPath();
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const browser = await chromium.launch({
  executablePath: CHROMIUM,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});

for (const [W, H, mobile] of [[412, 915, true], [1366, 768, false]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const a = w.assessments.find((x) => x.id === "math-demo");
  const rubric = Array.from({ length: 7 }, (_, i) => ({ id: "t" + i, name: "Trait " + (i + 1), max: 4, descriptor: "Demo", standard: i % 2 ? "W.4.9" : "" }));
  // Michael's test as recorded: a "response" writing test, 7 traits, nothing
  // scored yet -- so the buttons read "Add writing" / "Take a photo".
  Object.assign(a, { subject: "ELA", elaArea: "writing", genre: "response", rubric, questions: [], responses: [], assignmentUploadIds: [], uploadIds: [] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: mobile, hasTouch: mobile, permissions: ["camera"] });
  await ctx.route("**/api/workspace", (r) =>
    r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 })),
  );
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/scans/session**", (r) =>
    r.request().method() === "GET" ? r.fulfill(json({ state: null, revision: 0 })) : r.fulfill(json({ revision: 4, ok: true })),
  );
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(BASE + "/assessments?id=math-demo", { waitUntil: "networkidle", timeout: 30000 });
    await page.getByRole("tab", { name: "2. Student writing" }).click();
    // Into the one-student view: More options -> "One student at a time".
    await page.locator("details.more-options > summary", { hasText: "More options" }).first().click().catch(() => {});
    const single = page.getByRole("button", { name: /One student at a time/ });
    await single.waitFor({ timeout: 15000 });
    await single.click();
    // The upload picker: named types, no straight-to-camera.
    const picker = page.locator('input[type="file"][aria-label^="Upload writing for"]');
    await picker.waitFor({ state: "attached", timeout: 15000 });
    check((await picker.getAttribute("accept")) === "application/pdf,image/jpeg,image/png,image/webp", `${tag}: the file picker names its types (not image/*)`);
    check((await picker.getAttribute("capture")) === null, `${tag}: and does not ask for the phone camera`);
    const chooser = page.waitForEvent("filechooser", { timeout: 4000 }).then(() => true, () => false);
    await page.getByRole("button", { name: "Add writing" }).click();
    check(await chooser, `${tag}: "Add writing" opens the file picker`);
    // The app camera.
    await page.getByRole("button", { name: "Take a photo" }).click();
    const cam = page.locator(".scan-camera-shutter");
    const opened = await cam.waitFor({ timeout: 8000 }).then(() => true, () => false);
    check(opened, `${tag}: "Take a photo" opens the app camera, not the phone's`);
    await page.screenshot({ path: join(OUT, `writing-one-student-${W}.png`) });
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await page.screenshot({ path: join(OUT, `writing-one-student-FAILED-${W}.png`) }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
