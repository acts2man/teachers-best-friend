// Keep the matching (Michael Zotzman, Dec 2026). A teacher scans a whole class,
// matches every page to a student, and then adds or removes a page. Four page
// operations used to throw her whole matching away, silently: the file picker,
// the photo-roll import, the in-app camera handoff, and "Undo last". This drives
// the running app and proves each one now PRESERVES the matching -- every
// already-matched student stays matched, only the touched page changes -- and
// that the preserved matching survives a reload; that "Start over" now asks
// first; and that the header "+ Add student work" opens the camera in one tap
// over a saved matching without growing the history on a stuck session.
//
// Assertions are about POSITION where the teacher must see something (the
// matching screen's box inside the viewport), not mere existence -- the lesson
// from the off-screen note: a node at y=1071 on a 915px phone passed existence
// suites while being invisible to Michael.
//
// At 412x915 (Android-sized, touch, Brave/Android UA -- Michael's phone) and
// 1366x768, with Chromium's fake camera and /api/* mocked (no AI spend, no real
// camera). The scan session is STATEFUL here: what the client saves (PUT) is
// served back (GET), so a reload restores exactly what the teacher left.
//
// Measured: on the branch this scores PASS/PASS. On origin/main the four add/
// undo paths call setGroups(null), so every "the matching is still up / the
// other students stay matched" assertion fails, and scenario 6's "Start over
// asks first" fails (main resets with no dialog). Scenario 7's one-tap-open also
// fails on main (main's header only scrolls on a saved matching).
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const BRAVE_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36";
const TRAITS = [
  { id: "t1", name: "Answer", max: 4, descriptor: "States a clear claim", standard: "W.4.1" },
  { id: "t2", name: "Cite Evidence", max: 4, descriptor: "Uses text evidence", standard: "RI.4.1" },
];

const FIXTURE = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
// Three roster students, matched: the ones that must stay matched.
const MATCHED = FIXTURE.students.slice(0, 3).map((s) => ({ id: s.id, name: s.name }));

// A 1x1 JPEG that actually decodes -- the file picker feeds preparePage, which
// decodes the image (unlike the EXIF-only JPEGs the photo-roll import reads).
const ONE_PX_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////" +
    "////////////////////////////////////////////////////2wBDAf//////////////" +
    "//////////////////////////////////////////////////////////////////////////" +
    "wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAA" +
    "AAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQAC" +
    "EQMRAD8AvwA//9k=",
  "base64",
);

// An EXIF-only JPEG (DateTimeOriginal) for the photo-roll import, which orders
// by capture time and never decodes the pixels.
function exifJpeg(dt) {
  const le = true;
  const strCursor = 8 + (2 + 12 + 4) + (2 + 12 + 4);
  const bytes = [...dt].map((c) => c.charCodeAt(0));
  bytes.push(0);
  while (bytes.length < 20) bytes.push(0);
  const total = strCursor + bytes.length;
  const dv = new DataView(new ArrayBuffer(total));
  dv.setUint16(0, 0x4949);
  dv.setUint16(2, 0x002a, le);
  dv.setUint32(4, 8, le);
  dv.setUint16(8, 1, le);
  dv.setUint16(10, 0x8769, le);
  dv.setUint16(12, 4, le);
  dv.setUint32(14, 1, le);
  dv.setUint32(18, 26, le);
  dv.setUint32(22, 0, le);
  dv.setUint16(26, 1, le);
  dv.setUint16(28, 0x9003, le);
  dv.setUint16(30, 2, le);
  dv.setUint32(32, bytes.length, le);
  dv.setUint32(36, strCursor, le);
  dv.setUint32(40, 0, le);
  for (let i = 0; i < bytes.length; i++) dv.setUint8(strCursor + i, bytes[i]);
  const tiff = new Uint8Array(dv.buffer);
  const header = [0x45, 0x78, 0x69, 0x66, 0, 0];
  const app1 = 2 + header.length + tiff.length;
  return Buffer.from([0xff, 0xd8, 0xff, 0xe1, (app1 >> 8) & 0xff, app1 & 0xff, ...header, ...tiff]);
}

// A saved matching session with the three students matched, one page each.
function savedMatchingSession() {
  return {
    v: 1,
    piles: MATCHED.map((s, i) => [{ key: "pk" + i, label: "Page " + (i + 1), bodyId: "u" + i, stripId: null, pages: 1 }]),
    progress: null,
    groups: MATCHED.map((s, i) => ({
      key: "g" + i,
      group: i,
      studentId: s.id,
      name: s.name,
      detectedName: s.name,
      pageUploadIds: ["u" + i],
      pageIndexes: [i],
      candidateIds: [],
      matchConfidence: 95,
      suggestedId: null,
      nameUploadId: null,
      nameBox: null,
      unassigned: false,
      responses: [],
      seenFits: [],
    })),
    discarded: [],
    pageUploadIds: MATCHED.map((_, i) => "u" + i),
    grading: null,
  };
}

// A context whose scan session is stateful, seeded with the matching above.
function makeContext(browser, { W, H, mobile, ua }, { hang = false } = {}) {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  base.classes = base.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  base.assessments = [
    {
      id: "writing-demo", classId: base.activeClassId, title: "Opinion essay", subject: "ELA", elaArea: "writing",
      grade: base.classes[0].grade, framework: base.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready",
      uploadIds: [], source: "manual", targetStandards: [], questions: [], genre: "informational", rubric: TRAITS, responses: [],
    },
    ...base.assessments,
  ];
  const state = { served: base, revision: 7 };
  // The account copy, exactly as the real endpoint keeps it.
  const remote = { state: hang ? null : savedMatchingSession(), revision: hang ? 0 : 3 };
  let uploads = 0;
  return browser
    .newContext({
      viewport: { width: W, height: H },
      isMobile: mobile,
      hasTouch: mobile,
      permissions: ["camera"],
      ...(ua ? { userAgent: ua } : {}),
    })
    .then(async (ctx) => {
      await ctx.route("**/api/workspace", (r) =>
        r.request().method() === "GET"
          ? r.fulfill(json({ workspace: state.served, revision: state.revision, aiReady: true, authProvider: "supabase", impersonating: null }))
          : r.fulfill(json({ revision: ++state.revision })),
      );
      await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
      await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
      await ctx.route("**/api/scans/reserve", (r) => r.fulfill(json({ charged: 0, alreadyPaid: 1, remaining: 400 })));
      await ctx.route("**/api/scans/release", (r) => r.fulfill(json({ ok: true })));
      await ctx.route("**/api/scans/session**", (r) => {
        const m = r.request().method();
        if (m === "GET") {
          if (hang) return; // never answers -> the session stays "loading"
          return r.fulfill(json(remote));
        }
        if (m === "PUT") {
          remote.state = JSON.parse(r.request().postData() || "{}").state ?? null;
          remote.revision++;
          return r.fulfill(json({ revision: remote.revision, ok: true }));
        }
        remote.state = null;
        remote.revision = 0;
        return r.fulfill(json({ ok: true }));
      });
      await ctx.route("**/api/uploads**", (r) =>
        r.request().method() === "POST"
          ? r.fulfill(json({ id: "new-" + ++uploads, name: "page.jpg", size: 90000, mime: "image/jpeg", pages: 1 }))
          : r.fulfill(json({}, 404)),
      );
      await ctx.route("**/api/analyze", (r) => {
        const p = JSON.parse(r.request().postData() || "{}");
        if (p.mode === "name_strip")
          // A name off the roster: the added page becomes a new, unmatched row.
          return r.fulfill(json({ model: "mock", result: { pages: (p.uploadIds || []).map((_, i) => ({ page: i, name: "Zzz Newpage", confidence: 80, box: null })) } }));
        return r.fulfill(json({ result: {} }));
      });
      return { ctx, remote };
    });
}

const groupsBox = (page) => page.locator(".class-scan-groups").first();
const rows = (page) => page.locator(".class-scan-row.name-match-row");
const headerAdd = (page) => page.getByRole("button", { name: /Add student work/ });
const shutter = (page) => page.locator("button.scan-camera-shutter");
const cameraDialog = (page) => page.locator('[role="dialog"][aria-label="Scan student work"]');

async function matchingUp(page) {
  await groupsBox(page).waitFor({ timeout: 15000 });
  return groupsBox(page).isVisible();
}
async function groupsText(page) {
  return (await groupsBox(page).innerText()).replace(/\s+/g, " ");
}
async function matchedNamesPresent(page) {
  const t = await groupsText(page);
  return MATCHED.every((s) => t.includes(s.name));
}
async function openMoreOptions(page) {
  const summary = page.locator("details.more-options > summary").first();
  if (await summary.isVisible().catch(() => false)) {
    const open = await page.locator("details.more-options").first().evaluate((d) => d.open).catch(() => false);
    if (!open) await summary.click();
  }
}
async function waitCameraUp(page) {
  await page.waitForFunction(() => { const b = document.querySelector("button.scan-camera-shutter"); return b && !b.disabled; }, null, { timeout: 30000 });
}
async function shoot(page, n) {
  for (let i = 0; i < n; i++) {
    const before = await page.locator(".scan-camera-thumb").count();
    const more = () => page.waitForFunction((b) => document.querySelectorAll(".scan-camera-thumb").length > b, before, { timeout: 4000 }).then(() => true, () => false);
    for (let t = 0; t < 5; t++) {
      await shutter(page).click({ timeout: 20000 });
      const keep = page.getByRole("button", { name: "Keep", exact: true });
      if (await keep.waitFor({ timeout: 1500 }).then(() => true, () => false)) await keep.click();
      if (await more()) break;
    }
    await sleep(250);
  }
}

const browser = await chromium.launch({
  executablePath: CHROMIUM,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});

for (const [W, H, mobile, ua] of [
  [412, 915, true, BRAVE_ANDROID],
  [1366, 768, false, null],
]) {
  const tag = `${W}x${H}`;
  const view = { W, H, mobile, ua };

  // 1. FILE PICKER add. Every matched student stays; a new row appears; the
  //    matching screen is still up (not reset to the scan step).
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check(await matchingUp(page), `${tag} 1 file: the saved matching screen is up on load`);
    const before = await rows(page).count();
    check(before === 3 && (await matchedNamesPresent(page)), `${tag} 1 file: three matched students on load (${before})`);
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    await page.waitForFunction((b) => document.querySelectorAll(".class-scan-row.name-match-row").length > b, before, { timeout: 20000 });
    check(await matchingUp(page), `${tag} 1 file: the matching screen is STILL up after adding (not thrown away)`);
    check((await rows(page).count()) === before + 1, `${tag} 1 file: exactly one new row for the added page (${await rows(page).count()})`);
    // POSITION: the new row is reachable on screen (not a zero-size/off-screen
    // no-op) once scrolled to, as the teacher would.
    await rows(page).last().scrollIntoViewIfNeeded();
    const box = await rows(page).last().boundingBox();
    check(!!box && box.height > 0 && box.y >= 0 && box.y < H, `${tag} 1 file: the new row can be brought on screen (top=${box ? Math.round(box.y) : "none"}, h=${box ? Math.round(box.height) : 0})`);
    check(await matchedNamesPresent(page), `${tag} 1 file: every already-matched student is still matched`);
    await ctx.close();
    check(errors.length === 0, `${tag} 1 file: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 1 file/add: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 2. PHOTO-ROLL import (addCameraGroups). One imported student -> one new row,
  //    matched students preserved.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    page.on("console", (m) => { if (m.type() === "error" && !/decode|Failed to load resource|net::|401|503/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    const before = await rows(page).count();
    check(before === 3, `${tag} 2 roll: three matched students on load (${before})`);
    await page.locator('input[aria-label="Import a roll of photos of the whole class"]').setInputFiles([{ name: "roll.jpg", mimeType: "image/jpeg", buffer: exifJpeg("2026:05:01 09:00:01") }]);
    await page.locator(".photo-import").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /Import \d+ student/i }).first().click();
    await page.waitForFunction((b) => document.querySelectorAll(".class-scan-row.name-match-row").length > b, before, { timeout: 20000 });
    check(await matchingUp(page), `${tag} 2 roll: the matching screen is STILL up after importing`);
    check((await rows(page).count()) === before + 1, `${tag} 2 roll: one new row for the imported student (${await rows(page).count()})`);
    check(await matchedNamesPresent(page), `${tag} 2 roll: every already-matched student is still matched`);
    await ctx.close();
    check(errors.length === 0, `${tag} 2 roll: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 2 roll/add: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 3. CAMERA HANDOFF (landCameraStudent). Header opens the camera in one tap
  //    over the matching screen; shoot one student; Finished -> a new row, every
  //    matched student preserved.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    const before = await rows(page).count();
    check(before === 3, `${tag} 3 camera: three matched students on load (${before})`);
    await headerAdd(page).click();
    await waitCameraUp(page);
    check(await cameraDialog(page).isVisible(), `${tag} 3 camera: the header opened the camera in one tap over the matching`);
    const auto = page.locator("button[aria-pressed]", { hasText: "Auto" }).first();
    if ((await auto.getAttribute("aria-pressed").catch(() => null)) === "true") await auto.click();
    await shoot(page, 1);
    await page.getByRole("button", { name: /^Finished$/ }).click();
    await page.waitForFunction((b) => document.querySelectorAll(".class-scan-row.name-match-row").length > b, before, { timeout: 30000 });
    check(await matchingUp(page), `${tag} 3 camera: the matching screen is STILL up after the handoff`);
    check((await rows(page).count()) === before + 1, `${tag} 3 camera: one new row for the scanned student (${await rows(page).count()})`);
    check(await matchedNamesPresent(page), `${tag} 3 camera: every already-matched student is still matched`);
    await ctx.close();
    check(errors.length === 0, `${tag} 3 camera: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 3 camera/add: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 4. UNDO one page. Removing a page removes that page, nothing else: every
  //    other student keeps its match.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check((await rows(page).count()) === 3, `${tag} 4 undo: three matched students on load`);
    await openMoreOptions(page);
    await page.getByRole("button", { name: /Undo last/ }).click();
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 2, null, { timeout: 15000 });
    check(await matchingUp(page), `${tag} 4 undo: the matching screen is STILL up after undo`);
    const t = await groupsText(page);
    check(t.includes(MATCHED[0].name) && t.includes(MATCHED[1].name), `${tag} 4 undo: the other two students keep their match`);
    check(!t.includes(MATCHED[2].name), `${tag} 4 undo: only the undone student's row is gone`);
    await ctx.close();
    check(errors.length === 0, `${tag} 4 undo: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 4 undo: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 5. SURVIVES A RELOAD. Do a file-picker add, let it save, reload: the
  //    preserved matching (now four students) comes back from the server.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    await matchingUp(page);
    const savePut = page.waitForRequest((r) => r.url().includes("/api/scans/session") && r.method() === "PUT", { timeout: 20000 });
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 4, null, { timeout: 20000 });
    await savePut; // the new matching has been written to the account
    await sleep(600);
    await page.reload({ waitUntil: "networkidle", timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 4, null, { timeout: 20000 });
    check(await matchingUp(page), `${tag} 5 reload: the matching screen comes back after a reload`);
    check((await rows(page).count()) === 4, `${tag} 5 reload: all four students survive the reload (not just in memory)`);
    check(await matchedNamesPresent(page), `${tag} 5 reload: the originally matched students survive the reload`);
    await ctx.close();
    check(errors.length === 0, `${tag} 5 reload: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 5 reload: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 6. START OVER asks first. More options -> Start over shows a confirmation;
  //    cancel leaves the pages + matching intact; confirm clears them.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check((await rows(page).count()) === 3, `${tag} 6 start-over: three matched students on load`);
    await openMoreOptions(page);
    await page.locator("details.more-options").getByRole("button", { name: /Start over/ }).click();
    const dialog = page.locator('[role="alertdialog"]');
    await dialog.waitFor({ timeout: 10000 });
    const dlgText = (await dialog.innerText()).replace(/\s+/g, " ");
    check(/Start over and clear/i.test(dlgText), `${tag} 6 start-over: the confirmation names what is lost ("${dlgText.slice(0, 60)}…")`);
    check(/other phone or computer|clears there too/i.test(dlgText), `${tag} 6 start-over: it warns the other devices clear too`);
    // Cancel: nothing lost.
    await page.getByRole("button", { name: /Keep my pages/ }).click();
    await sleep(400);
    check(await matchingUp(page), `${tag} 6 start-over: cancelling leaves the matching screen intact`);
    check((await rows(page).count()) === 3, `${tag} 6 start-over: cancelling keeps all three students`);
    // Confirm: cleared.
    await openMoreOptions(page);
    await page.locator("details.more-options").getByRole("button", { name: /Start over/ }).click();
    await dialog.waitFor({ timeout: 10000 });
    await dialog.getByRole("button", { name: /^Start over$/ }).click();
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 0, null, { timeout: 15000 });
    check(!(await groupsBox(page).isVisible().catch(() => false)), `${tag} 6 start-over: confirming clears the matching screen`);
    await ctx.close();
    check(errors.length === 0, `${tag} 6 start-over: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 6 start-over: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 7. HEADER ONE-TAP over a saved matching, and the rows survive pages added
  //    that way. (The open-in-one-tap itself; the survival is proven in 3.)
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    const add = headerAdd(page);
    await add.waitFor({ timeout: 15000 });
    check(!(await add.isDisabled()), `${tag} 7 one-tap: the header stays enabled over a saved matching`);
    await add.click();
    await waitCameraUp(page);
    const box = await shutter(page).boundingBox();
    check(await cameraDialog(page).isVisible() && !!box && box.y >= 0 && box.y < H, `${tag} 7 one-tap: one tap opens the camera, shutter on screen (top=${box ? Math.round(box.y) : "none"})`);
    await ctx.close();
    check(errors.length === 0, `${tag} 7 one-tap: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 7 one-tap: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 8. HISTORY does not grow on a stuck (hanging) session. With the session
  //    never resolving, the header can only navigate; four taps that target the
  //    URL we are already on must not push four history entries.
  try {
    const { ctx } = await makeContext(browser, view, { hang: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await headerAdd(page).waitFor({ timeout: 15000 });
    const before = await page.evaluate(() => history.length);
    for (let n = 0; n < 4; n++) { await headerAdd(page).click(); await sleep(300); }
    const after = await page.evaluate(() => history.length);
    check(after === before, `${tag} 8 history: four taps on a stuck session do not grow history (${before} -> ${after})`);
    check(new URL(page.url()).searchParams.get("tab") === "responses", `${tag} 8 history: still on the student-work tab (${page.url()})`);
    check(!(await shutter(page).count()), `${tag} 8 history: no camera opened (session never resolved)`);
    await ctx.close();
    check(errors.length === 0, `${tag} 8 history: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 8 history: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
}

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
