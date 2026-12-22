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
// Every "still matched" assertion pins each page to its student BY UPLOAD ID,
// on screen (each row's data-upload-ids / data-student-id) AND in the account
// copy the client saved -- never a search of the matching box for names. The
// first version of this check searched for names, and three students could
// have swapped pages completely without failing it.
//
// Both kinds of class set: writing (an added page becomes a new row, scored on
// save) and a questions set (an added page gets NO row -- a row there means
// graded answers, and the name pass does not grade -- so it waits outside the
// matching, named by the "not in a row that will be saved" notice, and no
// name read is spent on it; an undone page takes its whole row with it,
// because that row's answers were read off the undone page too).
//
// Measured: on the branch this scores PASS/PASS. On origin/main the four add/
// undo paths call setGroups(null), so every "the matching is still up / the
// other students stay matched" assertion fails, and scenario 7's one-tap open
// fails (main's header only navigates over a saved matching). Scenarios 6
// (Start over asks first) and 8 (history) PASS on main: #226 shipped both, and
// they stay here as regression cover.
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
function savedMatchingSession({ graded = false, lastHasTwo = false } = {}) {
  const s = {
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
      // A questions-set row is graded: it carries answers. A writing row has
      // none until it is scored on save.
      responses: graded ? [{ questionId: "PLACEHOLDER", answer: "4", verdict: "match" }] : [],
      seenFits: [],
    })),
    discarded: [],
    pageUploadIds: MATCHED.map((_, i) => "u" + i),
    grading: null,
  };
  if (lastHasTwo) {
    // The last student wrote two pages: u2 then u3, one pile, one row.
    s.piles[2].push({ key: "pk3", label: "Page 4", bodyId: "u3", stripId: null, pages: 1 });
    s.groups[2].pageUploadIds = ["u2", "u3"];
    s.groups[2].pageIndexes = [2, 3];
    s.pageUploadIds.push("u3");
  }
  return s;
}

// A context whose scan session is stateful, seeded with the matching above.
function makeContext(browser, { W, H, mobile, ua }, { hang = false, math = false, lastHasTwo = false, uploadDelay = 0, misaligned = false, ctl = {} } = {}) {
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
  // A ready QUESTIONS set (math): the fixture's math-demo in the active class,
  // key confirmed, every question gradeable.
  const mathDemo = base.assessments.find((a) => a.id === "math-demo");
  const mathReady = {
    ...mathDemo,
    id: "math-ready",
    title: "Times tables quiz",
    classId: base.activeClassId,
    status: "Ready",
    answerKeyVerified: true,
    responses: [],
    questions: mathDemo.questions.map((q, i) => ({
      ...q, excluded: false, verified: true, standard: q.standard || "4.NBT.B.5", answer: String(q.answer || i + 1),
    })),
  };
  base.assessments = [mathReady, ...base.assessments];
  const state = { served: base, revision: 7 };
  // The account copy, exactly as the real endpoint keeps it.
  const seeded = savedMatchingSession({ graded: math, lastHasTwo });
  if (math)
    for (const g of seeded.groups) g.responses = g.responses.map((r) => ({ ...r, questionId: mathReady.questions[0].id }));
  // An older app's (or half-written) row: no pageIndexes, so it cannot line
  // up with the page list and no run is rebuilt behind the matching.
  if (misaligned) delete seeded.groups[2].pageIndexes;
  const remote = { state: hang ? null : seeded, revision: hang ? 0 : 3 };
  const calls = { nameStrip: 0 };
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
      await ctx.route("**/api/uploads**", async (r) => {
        if (r.request().method() !== "POST") return r.fulfill(json({}, 404));
        if (uploadDelay) await sleep(uploadDelay);
        if (ctl.failUploads) return r.fulfill(json({ error: "storage unavailable" }, 500));
        return r.fulfill(json({ id: "new-" + ++uploads, name: "page.jpg", size: 90000, mime: "image/jpeg", pages: 1 }));
      });
      await ctx.route("**/api/analyze", (r) => {
        const p = JSON.parse(r.request().postData() || "{}");
        if (p.mode === "name_strip") calls.nameStrip++;
        if (p.mode === "name_strip")
          // A name off the roster: the added page becomes a new, unmatched row.
          return r.fulfill(json({ model: "mock", result: { pages: (p.uploadIds || []).map((_, i) => ({ page: i, name: "Zzz Newpage", confidence: 80, box: null })) } }));
        return r.fulfill(json({ result: {} }));
      });
      return { ctx, remote, calls };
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
// What each row on screen holds: its pages (upload ids) and its student.
async function screenRows(page) {
  return page.locator(".class-scan-row.name-match-row").evaluateAll((els) =>
    els.map((el) => ({
      ids: (el.getAttribute("data-upload-ids") || "").split(" ").filter(Boolean),
      student: el.getAttribute("data-student-id") || "",
    })),
  );
}
// The same, from the matching the client last wrote to the account.
function accountRows(remote) {
  return (remote.state?.groups ?? []).map((g) => ({ ids: g.pageUploadIds ?? [], student: g.studentId ?? "" }));
}
// Every page "u<i>" in `keep` is in exactly ONE row, that row holds only it,
// and the row is matched to MATCHED[i]. Returns "" when it holds, otherwise
// what is wrong -- shown in the check's message.
function pinned(rowsNow, keep = [0, 1, 2]) {
  for (const i of keep) {
    const id = "u" + i;
    const holding = rowsNow.filter((r) => r.ids.includes(id));
    if (holding.length !== 1) return id + " is in " + holding.length + " rows";
    const r = holding[0];
    if (r.ids.length !== 1) return id + "'s row also holds " + r.ids.filter((x) => x !== id).join(",");
    if (r.student !== MATCHED[i].id) return id + " is on " + (r.student || "no student") + ", not " + MATCHED[i].id;
  }
  return "";
}
const show = (why) => (why ? " -- " + why : "");
// The account copy's piles, as upload ids.
const accountPiles = (remote) => (remote.state?.piles ?? []).map((p) => p.map((x) => x.bodyId));
// Every added page sits in a pile with no original page in it: a page added
// over a matching is a new student, never one more page of the last one.
function addedInOwnPile(piles) {
  const added = piles.filter((p) => p.some((id) => !/^u\d$/.test(id)));
  if (!added.length) return "no added page in any pile";
  const mixed = added.find((p) => p.some((id) => /^u\d$/.test(id)));
  return mixed ? "added page shares a pile with " + mixed.filter((id) => /^u\d$/.test(id)).join(",") : "";
}
// Waits for the account copy to have been written with `pred` true of it.
async function accountSettles(remote, pred, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (remote.state && pred(accountRows(remote))) return true;
    await sleep(200);
  }
  return false;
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
    const { ctx, remote } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check(await matchingUp(page), `${tag} 1 file: the saved matching screen is up on load`);
    const before = await rows(page).count();
    const onLoad = pinned(await screenRows(page));
    check(before === 3 && !onLoad, `${tag} 1 file: three students on load, each page on its own student (${before})${show(onLoad)}`);
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    await page.waitForFunction((b) => document.querySelectorAll(".class-scan-row.name-match-row").length > b, before, { timeout: 20000 });
    check(await matchingUp(page), `${tag} 1 file: the matching screen is STILL up after adding (not thrown away)`);
    check((await rows(page).count()) === before + 1, `${tag} 1 file: exactly one new row for the added page (${await rows(page).count()})`);
    // POSITION: the new row is reachable on screen (not a zero-size/off-screen
    // no-op) once scrolled to, as the teacher would.
    await rows(page).last().scrollIntoViewIfNeeded();
    const box = await rows(page).last().boundingBox();
    check(!!box && box.height > 0 && box.y >= 0 && box.y < H, `${tag} 1 file: the new row can be brought on screen (top=${box ? Math.round(box.y) : "none"}, h=${box ? Math.round(box.height) : 0})`);
    const after1 = await screenRows(page);
    const why1 = pinned(after1);
    check(!why1, `${tag} 1 file: on screen, every matched page is still on its own student${show(why1)}`);
    const added1 = after1.filter((r) => r.ids.some((id) => !/^u\d$/.test(id)));
    check(added1.length === 1 && added1[0].ids.length === 1 && added1[0].student === "", `${tag} 1 file: the added page is alone in one new, unmatched row (${JSON.stringify(added1)})`);
    const saved1 = await accountSettles(remote, (r) => r.length === 4);
    const acc1 = pinned(accountRows(remote));
    check(saved1 && !acc1, `${tag} 1 file: in the account copy too, every matched page is on its own student${show(acc1 || (saved1 ? "" : "account never got 4 rows"))}`);
    const pile1 = addedInOwnPile(accountPiles(remote));
    check(!pile1, `${tag} 1 file: the added page is in a pile of its own, not the last student's${show(pile1)}`);
    await ctx.close();
    check(errors.length === 0, `${tag} 1 file: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 1 file/add: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 2. PHOTO-ROLL import (addCameraGroups). One imported student -> one new row,
  //    matched students preserved.
  try {
    const { ctx, remote } = await makeContext(browser, view);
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
    const why2 = pinned(await screenRows(page));
    check(!why2, `${tag} 2 roll: on screen, every matched page is still on its own student${show(why2)}`);
    const saved2 = await accountSettles(remote, (r) => r.length === 4);
    const acc2 = pinned(accountRows(remote));
    check(saved2 && !acc2, `${tag} 2 roll: in the account copy too${show(acc2 || (saved2 ? "" : "account never got 4 rows"))}`);
    await ctx.close();
    check(errors.length === 0, `${tag} 2 roll: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 2 roll/add: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 3. CAMERA HANDOFF (landCameraStudent). Header opens the camera in one tap
  //    over the matching screen; shoot one student; Finished -> a new row, every
  //    matched student preserved.
  try {
    const { ctx, remote: remote3 } = await makeContext(browser, view);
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
    const why3 = pinned(await screenRows(page));
    check(!why3, `${tag} 3 camera: on screen, every matched page is still on its own student${show(why3)}`);
    const saved3 = await accountSettles(remote3, (r) => r.length === 4);
    const acc3 = pinned(accountRows(remote3));
    check(saved3 && !acc3, `${tag} 3 camera: in the account copy too${show(acc3 || (saved3 ? "" : "account never got 4 rows"))}`);
    const pile3 = addedInOwnPile(accountPiles(remote3));
    check(!pile3, `${tag} 3 camera: the camera student is in a pile of its own, not the last student's${show(pile3)}`);
    await ctx.close();
    check(errors.length === 0, `${tag} 3 camera: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 3 camera/add: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 4. UNDO one page. Removing a page removes that page, nothing else: every
  //    other student keeps its match.
  try {
    const { ctx, remote: remote4 } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check((await rows(page).count()) === 3, `${tag} 4 undo: three matched students on load`);
    await openMoreOptions(page);
    await page.getByRole("button", { name: /Undo last/ }).click();
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 2, null, { timeout: 15000 });
    check(await matchingUp(page), `${tag} 4 undo: the matching screen is STILL up after undo`);
    const after4 = await screenRows(page);
    const why4 = pinned(after4, [0, 1]);
    check(!why4, `${tag} 4 undo: the other two pages are still each on their own student${show(why4)}`);
    check(!after4.some((r) => r.ids.includes("u2")), `${tag} 4 undo: the undone page is in no row`);
    const saved4 = await accountSettles(remote4, (r) => r.length === 2);
    const acc4 = pinned(accountRows(remote4), [0, 1]);
    check(saved4 && !acc4 && !accountRows(remote4).some((r) => r.ids.includes("u2")), `${tag} 4 undo: the account copy agrees${show(acc4 || (saved4 ? "" : "account never got 2 rows"))}`);
    await ctx.close();
    check(errors.length === 0, `${tag} 4 undo: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 4 undo: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 5. SURVIVES A RELOAD. Do a file-picker add, let it save, reload: the
  //    preserved matching (now four students) comes back from the server.
  try {
    const { ctx, remote: remote5 } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    await matchingUp(page);
    const savePut = page.waitForRequest((r) => r.url().includes("/api/scans/session") && r.method() === "PUT", { timeout: 20000 });
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 4, null, { timeout: 20000 });
    await savePut;
    // Reload only once the account holds the four-row matching: the first PUT
    // can be the pages alone, before the added row is written.
    const saved5 = await accountSettles(remote5, (r) => r.length === 4);
    check(saved5, `${tag} 5 reload: the four-row matching reached the account before the reload`);
    await page.reload({ waitUntil: "networkidle", timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 4, null, { timeout: 20000 });
    check(await matchingUp(page), `${tag} 5 reload: the matching screen comes back after a reload`);
    check((await rows(page).count()) === 4, `${tag} 5 reload: all four students survive the reload (not just in memory)`);
    const why5 = pinned(await screenRows(page));
    check(!why5, `${tag} 5 reload: after the reload every matched page is still on its own student${show(why5)}`);
    // The run behind the matching is rebuilt from the account copy on a
    // reload; undo must still work on it, and take only the added page.
    await openMoreOptions(page);
    await page.getByRole("button", { name: /Undo last/ }).click();
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 3, null, { timeout: 15000 }).catch(() => {});
    const after5 = await screenRows(page);
    const why5b = pinned(after5);
    check(after5.length === 3 && !why5b, `${tag} 5 reload: undo after the reload takes only the added page (${after5.length} rows)${show(why5b)}`);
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
  //    never resolving, the header can only navigate; a tap that targets the
  //    URL we are already on must not push a history entry. Since 15 Dec the
  //    header is hidden on the Student-work tab while the panel shows its own
  //    camera button (Michael: "why do we need both buttons?") -- including
  //    while the session loads -- so the same-URL tap is made from the Rubric
  //    tab, which the tab strip switches to without changing the URL.
  try {
    const { ctx } = await makeContext(browser, view, { hang: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.locator(".class-scan-panel").first().waitFor({ timeout: 15000 });
    check((await headerAdd(page).count()) === 0, `${tag} 8 history: no header camera button on Student work while the session loads`);
    const before = await page.evaluate(() => history.length);
    for (let n = 0; n < 4; n++) {
      await page.getByRole("tab", { name: /Rubric/ }).click();
      await headerAdd(page).click();
      await sleep(300);
    }
    const after = await page.evaluate(() => history.length);
    check(after === before, `${tag} 8 history: four same-URL taps on a stuck session do not grow history (${before} -> ${after})`);
    check(new URL(page.url()).searchParams.get("tab") === "responses", `${tag} 8 history: still on the student-work tab (${page.url()})`);
    check(await page.locator(".class-scan-panel").first().isVisible(), `${tag} 8 history: each tap brought the Student-work panel up`);
    await sleep(3500);
    check(!(await shutter(page).count()), `${tag} 8 history: no camera opened (session never resolved)`);
    await ctx.close();
    check(errors.length === 0, `${tag} 8 history: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 8 history: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 9. QUESTIONS SET, file-picker add. A row on a questions set means graded
  //    answers, and the name pass does not grade -- so the added page gets NO
  //    row (one would make the teacher pick a student that the save then drops
  //    with the answerless row). The matching stays up with every page on its
  //    student, the notice names the page waiting outside it, and no name read
  //    is spent on it.
  try {
    const { ctx, remote, calls } = await makeContext(browser, view, { math: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=math-ready&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check(await matchingUp(page), `${tag} 9 math add: the saved matching screen is up on load`);
    const on9 = pinned(await screenRows(page));
    check((await rows(page).count()) === 3 && !on9, `${tag} 9 math add: three students on load, each page on its own student${show(on9)}`);
    const put9 = page.waitForRequest((r) => r.url().includes("/api/scans/session") && r.method() === "PUT", { timeout: 20000 }).catch(() => null);
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    const notice = page.locator(".key-notice", { hasText: /not in a row that will be saved/ });
    await notice.waitFor({ timeout: 20000 });
    check(await matchingUp(page), `${tag} 9 math add: the matching screen is STILL up after adding`);
    const after9 = await screenRows(page);
    const why9 = pinned(after9);
    check(after9.length === 3 && !why9, `${tag} 9 math add: still three rows, every page on its own student${show(why9)}`);
    check(!after9.some((r) => r.ids.some((id) => !/^u\d$/.test(id))), `${tag} 9 math add: the added page is in no row`);
    const nt = (await notice.innerText()).replace(/\s+/g, " ");
    check(/^1 scanned page is not in a row/.test(nt) && /added after grading/.test(nt), `${tag} 9 math add: the notice counts the one page and says why ("${nt.slice(0, 70)}…")`);
    await notice.scrollIntoViewIfNeeded();
    const nb = await notice.boundingBox();
    check(!!nb && nb.height > 0 && nb.y >= 0 && nb.y + nb.height <= H, `${tag} 9 math add: the notice can be brought fully on screen (top=${nb ? Math.round(nb.y) : "none"})`);
    check(calls.nameStrip === 0, `${tag} 9 math add: no name read was spent on the added page (${calls.nameStrip})`);
    await put9;
    await sleep(1200);
    const acc9 = pinned(accountRows(remote));
    const pileIds = (remote.state?.piles ?? []).flat().map((p) => p.bodyId);
    check(!acc9 && accountRows(remote).length === 3 && pileIds.some((id) => !/^u\d$/.test(id)), `${tag} 9 math add: the account keeps the three matched rows AND the added page${show(acc9)}`);
    await ctx.close();
    check(errors.length === 0, `${tag} 9 math add: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 9 math add: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 10. QUESTIONS SET, undo. The last student wrote two pages (u2, u3) and
  //     the row's answers were read off both, so undoing u3 takes the whole
  //     row: u2 waits outside the matching for the next grade rather than
  //     carrying u3's answers. The other students keep their match.
  try {
    const { ctx, remote } = await makeContext(browser, view, { math: true, lastHasTwo: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=math-ready&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check((await rows(page).count()) === 3, `${tag} 10 math undo: three matched students on load`);
    await openMoreOptions(page);
    await page.getByRole("button", { name: /Undo last/ }).click();
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 2, null, { timeout: 15000 });
    const after10 = await screenRows(page);
    const why10 = pinned(after10, [0, 1]);
    check((await matchingUp(page)) && !why10 && !after10.some((r) => r.ids.includes("u2") || r.ids.includes("u3")), `${tag} 10 math undo: the undone page's whole row is gone, the other two stay on their students${show(why10)}`);
    const n10 = page.locator(".key-notice", { hasText: /not in a row that will be saved/ });
    const nt10 = (await n10.innerText({ timeout: 5000 }).catch(() => "")).replace(/\s+/g, " ");
    check(/^1 scanned page is not in a row/.test(nt10), `${tag} 10 math undo: u2 is named as waiting for the next grade ("${nt10.slice(0, 50)}")`);
    const saved10 = await accountSettles(remote, (r) => r.length === 2);
    const acc10 = accountRows(remote);
    check(saved10 && !pinned(acc10, [0, 1]) && !acc10.some((r) => r.ids.includes("u2") || r.ids.includes("u3")), `${tag} 10 math undo: the account copy agrees`);
    const piles10 = (remote.state?.piles ?? []).flat().map((p) => p.bodyId);
    check(piles10.includes("u2") && !piles10.includes("u3"), `${tag} 10 math undo: u2 is still in the scan, u3 is not (${piles10.join(",")})`);
    // The teacher retakes the undone page: it joins u2's pile (u2 is outside
    // the matching, so this may be more of the same student), not a pile of
    // its own that the next grade would read as another student.
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "retake.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    const joined = await accountSettles(remote, () => accountPiles(remote).some((p) => p.includes("u2") && p.some((id) => !/^u\d$/.test(id))));
    check(joined, `${tag} 10 math undo: the retaken page joins u2's pile (${JSON.stringify(accountPiles(remote))})`);
    await ctx.close();
    check(errors.length === 0, `${tag} 10 math undo: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 10 math undo: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 11. SAVE WAITS FOR A PAGE STILL LANDING. Uploads take 2.5 s. While the
  //     added page is uploading, the Score button is disabled (a save then
  //     replaced the piles with what it read at its start, and the page
  //     vanished); once it has landed, Score is enabled again and the page is
  //     on screen and in the account.
  try {
    const { ctx, remote } = await makeContext(browser, view, { uploadDelay: 2500 });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    await matchingUp(page);
    const score = page.getByRole("button", { name: /^Score \d+ student/ });
    check(!(await score.isDisabled()), `${tag} 11 save-wait: Score is enabled before anything is added`);
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    await sleep(600);
    check(await score.isDisabled(), `${tag} 11 save-wait: Score is disabled while the added page is still uploading`);
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 4, null, { timeout: 20000 });
    // No name was read on it, so it is the teacher's to match first (it used to
    // be filed as an invented new student, 22 Dec 2026).
    const added = page.locator(".class-scan-row.name-match-row").nth(3);
    check(/couldn.t be read/.test(await added.innerText()) && (await score.isDisabled()), `${tag} 11 save-wait: the landed page has no name, so its student is asked`);
    await added.locator("[role=combobox]").first().click();
    await page.getByRole("option", { name: "Add as a new student" }).click();
    for (let t = 0; t < 50 && (await score.isDisabled()); t++) await sleep(200);
    check(!(await score.isDisabled()), `${tag} 11 save-wait: Score is enabled again once the page has landed and is matched`);
    const saved11 = await accountSettles(remote, (r) => r.length === 4);
    check(saved11 && accountPiles(remote).flat().some((id) => !/^u\d$/.test(id)), `${tag} 11 save-wait: the added page reached the account`);
    await ctx.close();
    check(errors.length === 0, `${tag} 11 save-wait: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 11 save-wait: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 12. UNDO ON A MATCHING THAT DOES NOT LINE UP. The restored row for u2 has
  //     no pageIndexes (an older or half-written row), so no run is rebuilt.
  //     Undo still takes u2 out of the scan -- it must not stay on that row
  //     and be saved to that student. The other two keep their match.
  try {
    const { ctx, remote } = await makeContext(browser, view, { misaligned: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    check((await rows(page).count()) === 3, `${tag} 12 misaligned undo: three rows on load`);
    await openMoreOptions(page);
    await page.getByRole("button", { name: /Undo last/ }).click();
    await page.waitForFunction(() => document.querySelectorAll(".class-scan-row.name-match-row").length === 2, null, { timeout: 15000 }).catch(() => {});
    const after12 = await screenRows(page);
    const why12 = pinned(after12, [0, 1]);
    check(!why12 && !after12.some((r) => r.ids.includes("u2")), `${tag} 12 misaligned undo: u2 is in no row on screen, the other two stay on their students (${after12.length} rows)${show(why12)}`);
    const saved12 = await accountSettles(remote, (r) => r.length === 2);
    check(saved12 && !accountRows(remote).some((r) => r.ids.includes("u2")), `${tag} 12 misaligned undo: u2 is in no row in the account copy`);
    await ctx.close();
    check(errors.length === 0, `${tag} 12 misaligned undo: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 12 misaligned undo: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 13. NO SAVE WHILE A PAGE WAITS TO BE RETRIED. An added page fails to
  //     upload and waits with Retry. Score is refused with a message, the page
  //     stays listed, and nothing is scored or cleared. (Saving used to start
  //     the next scan fresh, which cleared the failed page and its camera copy.)
  try {
    const ctl = { failUploads: true };
    const { ctx, remote } = await makeContext(browser, view, { ctl });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    page.on("request", (r) => { if (r.url().includes("/api/analyze") && /"mode":"writing/.test(r.postData() || "")) ctl.scored = (ctl.scored || 0) + 1; });
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    await matchingUp(page);
    await page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name: "extra.jpg", mimeType: "image/jpeg", buffer: ONE_PX_JPEG });
    const failedBox = page.locator(".failed-pages");
    await failedBox.waitFor({ timeout: 60000 });
    ctl.failUploads = false;
    const score = page.getByRole("button", { name: /^Score \d+ student/ });
    for (let t = 0; t < 50 && (await score.isDisabled()); t++) await sleep(200);
    await score.click();
    const toastSeen = await page.getByText(/not uploaded yet\. Tap Retry, or Leave it out/).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
    check(toastSeen, `${tag} 13 failed-page save: Score says to Retry or Leave it out first`);
    await sleep(1500);
    check(await failedBox.isVisible(), `${tag} 13 failed-page save: the failed page is still listed`);
    check(!ctl.scored && (await matchingUp(page)) && accountRows(remote).length === 3, `${tag} 13 failed-page save: nothing was scored or cleared (scored=${ctl.scored || 0}, rows=${accountRows(remote).length})`);
    await ctx.close();
    check(errors.length === 0, `${tag} 13 failed-page save: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  } catch (e) {
    fail.push(`${tag} 13 failed-page save: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
}

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
