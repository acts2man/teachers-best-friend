// The page-header "+ Add student work" camera, driven against the running app
// (review of #222, THIRD review). When the class-set panel is mounted and ready
// the header opens the camera in one tap, through an opener the panel hands up;
// otherwise it switches to the student-work tab, brings the in-panel camera
// button into view, AND holds that one tap for at most 3 seconds (Michael,
// 14 Dec 2026: tapping the camera from the Questions/Rubric tab "drops it
// down" -- it only scrolled, so he had to tap twice; Troy chose the 3-second
// hold, 15 Dec). The hold is a ref, for that one test, spent on first use and
// dropped on leaving the tab, so a tap is still never replayed after a close,
// after a reload, onto a later screen, or inherited by the wrong test.
//
// These checks assert POSITION, not mere existence. That is the lesson from the
// off-screen note: an element that renders but sits at y=1071 on a 915px phone
// passed a 60/60 existence suite while being a silent no-op on Michael's screen.
// So where the teacher must tap something, we assert its box is inside the
// viewport, not just that the node is in the DOM.
//
// At 412x915 (Android-sized, touch, a Brave/Android UA -- Michael's phone) and
// 1366x768, with Chromium's fake camera and /api/* mocked (no AI spend, no real
// camera), on a WRITING test (ClassScanPanel rendered directly) and a MATH test
// (ClassScanPanel inside StudentResponseReview), this proves:
//   1. panel mounted + ready: on Student work there is ONE camera button (the
//      header's is hidden beside the panel's own, Michael 15 Dec), and header
//      taps #1/#2/#3 from the first tab each open it (no latch, no spent request);
//   2. slow (20s, past the 3s hold): the header switches to the student-work
//      tab AND the in-panel camera button lands inside the viewport (40px <=
//      top < innerHeight), and tapping THAT opens the camera; erroring (the
//      panel settles at once and can scan): the header tap opens the camera;
//   3. the reopen-after-close blocker: a 6s-delayed session, header tap, open
//      from the in-panel button, close -- and 15s later (session long since
//      resolved, several polls in) the camera STAYS closed; with a no-header-tap
//      control that also stays closed;
//   4. the cross-test blocker: a 20s-delayed session on test A, header tap,
//      leave for the list, open a different ready test B -- no camera opens on
//      B, then or later;
//   5. after a reload, and after Back, the camera does NOT auto-open and no
//      camera search param is ever left behind;
//   6. a NOT-ready test: the header button is disabled and a forced click is
//      inert (no navigation, no camera);
//   7. a saved matching screen ("blocked"): the header button is ENABLED (a
//      saved screen does NOT disable it) and NO "Start over" advice renders
//      anywhere; with the keep-the-matching fix "blocked" behaves like "ready"
//      -- from the Student-work tab (panel mounted) the header OPENS the camera
//      in one tap over the preserved matching screen, and from the Rubric tab
//      (panel not mounted) the held tap opens it too once the panel mounts;
//   8. Michael's "drops it down": from the Questions/Rubric tab, with the
//      session answering at once and after 1.5s, ONE header tap opens the
//      camera (writing and math) and it stays closed after closing; a 5s
//      session (past the hold) leaves the camera closed and the in-panel button
//      in view; switching back to the first tab during the hold drops the tap;
//   and in every scenario, no `camera=1` (or any camera-ish search param) is
//   ever present.
//
// Measured: on the branch this scores 148/148. On origin/main (0062552) it
// scores 54/68 -- there the header button only calls setTab("responses") and
// scrolls .assessment-tabs, it never opens the camera and never changes the URL
// tab param, so scenario 1 (one-tap open) times out, scenario 2 (navigate AND
// the camera button in the viewport) times out waiting on ?tab=responses, and
// scenario 5 can't open the camera before its reload. Scenarios 3, 4 and 6 pass
// on main because main's button can't open a camera to wrongly reopen, strand,
// or fire from a disabled state. (A scenario that stops short counts as one
// fail, which is why main's denominator is 68, not 148.)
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

// Brave on Android advertises a plain Chrome-on-Android UA (it does not name
// itself), which is what Michael's phone sends.
const BRAVE_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36";

const TRAITS = [
  { id: "t1", name: "Answer", max: 4, descriptor: "States a clear claim", standard: "W.4.1" },
  { id: "t2", name: "Cite Evidence", max: 4, descriptor: "Uses text evidence", standard: "RI.4.1" },
];

// The first roster student, used to seed a saved matching screen (scenario 7).
const FIXTURE = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
const STUDENT_ID = FIXTURE.students[0].id;
const STUDENT_NAME = FIXTURE.students[0].name;

// A saved matching session: one settled row, enough to put the panel on its
// matching screen (`.class-scan-groups`) rather than the scan step.
function savedMatchingSession() {
  return {
    v: 1,
    piles: [[{ key: "p1", label: "Page 1", bodyId: "u1", stripId: null, pages: 1 }]],
    progress: null,
    groups: [
      {
        key: "g1", group: 0, studentId: STUDENT_ID, name: STUDENT_NAME, detectedName: STUDENT_NAME,
        pageUploadIds: ["u1"], candidateIds: [], matchConfidence: 95, suggestedId: null,
        nameUploadId: null, nameBox: null, unassigned: false, responses: [], seenFits: [],
        newStudentId: "new-g1",
      },
    ],
    discarded: [],
    pageUploadIds: ["u1"],
    grading: null,
  };
}

// Build a context. `sessions` maps an assessment id to how its
// /api/scans/session GET behaves: { delayMs } (slow), { status } (an error
// code), { hang: true } (never answers), { state } (a saved session, e.g. a
// matching screen). The default is an immediate empty session. The fixture is
// patched so three tests are usable:
//   writing-demo / writing-demo-2 -- ready WRITING tests (rubric path);
//   math-ready                    -- a ready MATH test (question path);
//   math-demo                     -- left NOT ready (scenario 6).
function makeContext(browser, { W, H, mobile, ua }, sessions = {}) {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  base.classes = base.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const writingTest = (id, title) => ({
    id, classId: base.activeClassId, title, subject: "ELA", elaArea: "writing",
    grade: base.classes[0].grade, framework: base.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready",
    uploadIds: [], source: "manual", targetStandards: [], questions: [], genre: "informational", rubric: TRAITS, responses: [],
  });
  // A ready MATH test: clone the fixture's math-demo, put it in the active
  // class, confirm the key and make every question gradeable.
  const mathDemo = base.assessments.find((a) => a.id === "math-demo");
  const mathReady = {
    ...mathDemo,
    id: "math-ready",
    title: "Times tables quiz",
    classId: base.activeClassId,
    status: "Ready",
    answerKeyVerified: true,
    questions: mathDemo.questions.map((q, i) => ({
      ...q, excluded: false, verified: true, standard: q.standard || "4.NBT.B.5", answer: String(q.answer || i + 1),
    })),
  };
  base.assessments = [
    writingTest("writing-demo", "Opinion essay"),
    writingTest("writing-demo-2", "Book report"),
    mathReady,
    ...base.assessments,
  ];
  const state = { served: base, revision: 7 };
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
      await ctx.route("**/api/scans/session**", async (r) => {
        if (r.request().method() !== "GET") return r.fulfill(json({ revision: 4, ok: true }));
        const id = new URL(r.request().url()).searchParams.get("assessmentId");
        const cfg = sessions[id] || {};
        if (cfg.hang) return; // never fulfil -> the GET hangs
        if (cfg.delayMs) await sleep(cfg.delayMs);
        if (cfg.status && cfg.status >= 400) return r.fulfill(json({ error: "server error" }, cfg.status));
        return r.fulfill(json({ state: cfg.state ?? null, revision: cfg.state ? 3 : 0 }));
      });
      await ctx.route("**/api/uploads**", (r) =>
        r.request().method() === "POST" ? r.fulfill(json({ id: "upload-1", name: "page.jpg", size: 120000, mime: "image/jpeg", pages: 1 })) : r.fulfill(json({}, 404)),
      );
      await ctx.route("**/api/analyze", (r) => r.fulfill(json({ result: {} })));
      return { ctx };
    });
}

const cameraDialog = (page) => page.locator('[role="dialog"][aria-label="Scan student work"]');
const shutter = (page) => page.locator("button.scan-camera-shutter");
// The in-panel "Scan student work" button (step 1 of the class-set panel).
const inPanelScan = (page) => page.locator(".class-scan-panel").getByRole("button", { name: /Scan student work/ });
const headerAdd = (page) => page.getByRole("button", { name: /Add student work/ });

// No camera-ish key is ever in the URL (the old `camera=1` flag and its kin).
function noCamParam(page) {
  const u = new URL(page.url());
  for (const k of u.searchParams.keys()) if (/camera/i.test(k)) return false;
  return true;
}
async function tapHeader(page) {
  await headerAdd(page).click();
}
// Back to the test's first tab (Rubric / Assessment review) through the tab strip.
// Since 15 Dec the header button is hidden on Student work whenever the panel
// shows its own camera button (Michael: "why do we need both buttons?"), so a
// header tap is made from the first tab.
async function toFirstTab(page) {
  await page.getByRole("tab", { name: /Rubric|Assessment review/ }).first().click();
  await headerAdd(page).waitFor({ timeout: 10000 });
}
async function waitCameraUp(page) {
  await page.waitForFunction(
    () => { const b = document.querySelector("button.scan-camera-shutter"); return b && !b.disabled; },
    null,
    { timeout: 30000 },
  );
}
// The camera is not just mounted -- its shutter is INSIDE the viewport, so the
// teacher can actually tap it (position, not existence).
async function cameraOnScreen(page, H) {
  if (!(await cameraDialog(page).isVisible())) return false;
  const box = await shutter(page).boundingBox();
  return !!box && box.y >= 0 && box.y < H;
}
async function closeCamera(page) {
  await page.getByRole("button", { name: "Close camera" }).click();
  await cameraDialog(page).waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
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

  // 1. Panel mounted + ready: the header tap opens the camera, and taps #1/#2/#3
  //    each open it. On writing AND math.
  for (const [kind, id] of [["writing", "writing-demo"], ["math", "math-ready"]]) {
    try {
      const { ctx } = await makeContext(browser, view);
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
      await page.goto(`${BASE}/assessments?id=${id}&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
      // The panel is mounted and reports ready: its in-panel camera button is up.
      await inPanelScan(page).first().waitFor({ timeout: 15000 });
      // Nothing opened on load.
      await sleep(400);
      check(!(await shutter(page).count()), `${tag} 1 ${kind}: landing ready does NOT auto-open the camera`);
      // ONE camera button on this tab: the panel's; the header's is hidden.
      check((await headerAdd(page).count()) === 0, `${tag} 1 ${kind}: no header camera button beside the panel's own`);
      for (const n of [1, 2, 3]) {
        await toFirstTab(page);
        await tapHeader(page);
        await waitCameraUp(page);
        check(await cameraOnScreen(page, H), `${tag} 1 ${kind}: header tap #${n} opens the camera on screen`);
        check(noCamParam(page), `${tag} 1 ${kind}: no camera param after tap #${n} (${page.url()})`);
        await closeCamera(page);
        check(!(await cameraDialog(page).isVisible()), `${tag} 1 ${kind}: camera closed after tap #${n}`);
      }
      check(errors.length === 0, `${tag} 1 ${kind}: no page errors${errors.length ? " -- " + errors[0] : ""}`);
      await ctx.close();
    } catch (e) {
      fail.push(`${tag} 1 ${kind}/ready-open: stopped -- ${String(e.message || e).split("\n")[0]}`);
    }
  }

  // 2. Slow/erroring + not-ready-yet: the header switches to the student-work
  //    tab AND the in-panel camera button lands inside the viewport; tapping it
  //    opens the camera. From the QUESTIONS tab, where the panel is not mounted,
  //    so the header has no opener and must navigate. On writing AND math, slow
  //    and erroring.
  for (const [kind, id] of [["writing", "writing-demo"], ["math", "math-ready"]]) {
    for (const [why, cfg] of [["slow", { delayMs: 20000 }], ["erroring", { status: 500 }]]) {
      try {
        const { ctx } = await makeContext(browser, view, { [id]: cfg });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
        // Land on the test's default (questions) tab: the responses panel is not
        // mounted, so the header cannot open and must navigate.
        await page.goto(`${BASE}/assessments?id=${id}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await headerAdd(page).waitFor({ timeout: 15000 });
        check(!(await inPanelScan(page).count()), `${tag} 2 ${kind} ${why}: the panel is not mounted on the questions tab`);
        await tapHeader(page);
        // The header switched us to the student-work tab...
        await page.waitForFunction(() => new URL(location.href).searchParams.get("tab") === "responses", null, { timeout: 10000 });
        // ...and the in-panel camera button is in the viewport (not off-screen).
        const btn = inPanelScan(page).first();
        await btn.waitFor({ timeout: 15000 });
        // The page scrolls there smoothly: measure where the button comes to
        // rest (two equal readings, up to 5s), not wherever it was mid-scroll.
        let box = await btn.boundingBox();
        for (let i = 0; i < 25 && why === "slow"; i++) {
          await sleep(200);
          const next = await btn.boundingBox();
          const still = box && next && Math.abs(next.y - box.y) < 1;
          box = next;
          if (still && i > 2) break;
        }
        if (why === "erroring") {
          // A session read that fails settles the panel at once (it can still
          // scan -- its own button opens the camera), so the held tap opens
          // the camera with no second tap.
          await waitCameraUp(page);
          check(await cameraOnScreen(page, H), `${tag} 2 ${kind} ${why}: the held header tap opened the camera`);
          check(noCamParam(page), `${tag} 2 ${kind} ${why}: no camera param (${page.url()})`);
          check(errors.length === 0, `${tag} 2 ${kind} ${why}: no page errors${errors.length ? " -- " + errors[0] : ""}`);
          await ctx.close();
          continue;
        }
        check(!!box && box.y >= 40 && box.y < H, `${tag} 2 ${kind} ${why}: the camera button is in the viewport (top=${box ? Math.round(box.y) : "none"}, h=${H})`);
        // The header did not open the camera itself (it navigated instead).
        check(!(await shutter(page).count()), `${tag} 2 ${kind} ${why}: the header did NOT open the camera over an unready panel`);
        // Past the 3s hold, the session is still loading: the tap is spent.
        await sleep(3500);
        check(!(await shutter(page).count()), `${tag} 2 ${kind} ${why}: still closed after the 3s hold ran out`);
        // Tapping the in-panel button opens it.
        await btn.click();
        await waitCameraUp(page);
        check(await cameraOnScreen(page, H), `${tag} 2 ${kind} ${why}: tapping the in-panel button opens the camera`);
        check(noCamParam(page), `${tag} 2 ${kind} ${why}: no camera param (${page.url()})`);
        check(errors.length === 0, `${tag} 2 ${kind} ${why}: no page errors${errors.length ? " -- " + errors[0] : ""}`);
        await ctx.close();
      } catch (e) {
        fail.push(`${tag} 2 ${kind} ${why}/navigate: stopped -- ${String(e.message || e).split("\n")[0]}`);
      }
    }
  }

  // 3. The reopen-after-close blocker. A 6s-delayed session; tap the header
  //    (navigates, nothing stored); open from the in-panel button; close; wait
  //    15s (session resolved at 6s, several polls since). The camera must STAY
  //    closed -- no stored tap reopens it. A no-header-tap control proves the
  //    delay/poll alone does not reopen either.
  for (const [label, withHeaderTap] of [["after a header tap", true], ["control (no header tap)", false]]) {
    try {
      const { ctx } = await makeContext(browser, view, { "writing-demo": { delayMs: 6000 } });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
      await page.goto(`${BASE}/assessments?id=writing-demo${withHeaderTap ? "" : "&tab=responses"}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      if (withHeaderTap) {
        await headerAdd(page).waitFor({ timeout: 15000 });
        await tapHeader(page); // panel mounting, session still loading -> held 3s, then spent
        await sleep(300);
        check(!(await shutter(page).count()), `${tag} 3 ${label}: the header tap did not open (session still loading)`);
      }
      await inPanelScan(page).first().waitFor({ timeout: 15000 });
      await inPanelScan(page).first().click();
      await waitCameraUp(page);
      check(await cameraOnScreen(page, H), `${tag} 3 ${label}: the in-panel button opened the camera`);
      await closeCamera(page);
      check(!(await cameraDialog(page).isVisible()), `${tag} 3 ${label}: camera closed`);
      // Past the 6s session resolve and several 15s-floor polls.
      await sleep(15000);
      check(!(await shutter(page).count()), `${tag} 3 ${label}: the camera STAYED closed (no reopen when the session resolved)`);
      check(noCamParam(page), `${tag} 3 ${label}: no camera param (${page.url()})`);
      check(errors.length === 0, `${tag} 3 ${label}: no page errors${errors.length ? " -- " + errors[0] : ""}`);
      await ctx.close();
    } catch (e) {
      fail.push(`${tag} 3 ${label}/reopen: stopped -- ${String(e.message || e).split("\n")[0]}`);
    }
  }

  // 4. The cross-test blocker. A 20s-delayed session on test A; tap the header
  //    (navigates, nothing stored); leave for the list; open a ready test B. No
  //    camera opens on B, then or later.
  try {
    const { ctx } = await makeContext(browser, view, { "writing-demo": { delayMs: 20000 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await headerAdd(page).waitFor({ timeout: 15000 });
    await tapHeader(page); // A still loading -> navigates, holds the tap for A only
    await sleep(500);
    check(!(await shutter(page).count()), `${tag} 4: the camera did not open while test A's session loads`);
    await page.getByRole("button", { name: "All assessments" }).click();
    await page.getByRole("button", { name: /Book report/ }).click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("id") === "writing-demo-2", null, { timeout: 10000 });
    await sleep(1500); // give any stranded intent time to (wrongly) fire
    check(!(await shutter(page).count()), `${tag} 4: test A's tap did NOT open the camera on test B`);
    check(new URL(page.url()).searchParams.get("id") === "writing-demo-2", `${tag} 4: landed on test B (${page.url()})`);
    check(noCamParam(page), `${tag} 4: no camera param on test B (${page.url()})`);
    check(errors.length === 0, `${tag} 4: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 4/cross-test: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 5. After a reload, and after Back, the camera does NOT auto-open and no
  //    camera param is left behind.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "networkidle", timeout: 30000 });
    await headerAdd(page).waitFor({ timeout: 15000 });
    await tapHeader(page);
    await waitCameraUp(page);
    check(await cameraDialog(page).isVisible(), `${tag} 5: camera opened before reload`);
    check(noCamParam(page), `${tag} 5: opening left no camera param (${page.url()})`);
    // Reload: must NOT auto-reopen.
    await page.reload({ waitUntil: "networkidle", timeout: 30000 });
    await sleep(800);
    check(!(await shutter(page).count()), `${tag} 5: a reload does NOT auto-open the camera`);
    check(noCamParam(page), `${tag} 5: no camera param after reload (${page.url()})`);
    // Open again, CLOSE it, go to the list, then Back: must NOT auto-reopen.
    // (Close first -- the camera overlay sits over the whole screen, so the
    // teacher leaves by closing it, not by reaching a button behind it.)
    await inPanelScan(page).first().waitFor({ timeout: 15000 });
    await toFirstTab(page);
    await tapHeader(page);
    await waitCameraUp(page);
    await closeCamera(page);
    await page.getByRole("button", { name: "All assessments" }).click();
    await page.waitForFunction(() => !new URL(location.href).searchParams.get("id"), null, { timeout: 10000 }).catch(() => {});
    await page.goBack({ waitUntil: "networkidle", timeout: 30000 });
    await sleep(800);
    check(!(await shutter(page).count()), `${tag} 5: Back does NOT auto-open the camera`);
    check(noCamParam(page), `${tag} 5: no camera param after Back (${page.url()})`);
    check(errors.length === 0, `${tag} 5: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 5/reload-back: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 6. A NOT-ready test: the header button is disabled and a forced click is
  //    inert (no navigation, no camera). math-demo is left not ready.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=math-demo`, { waitUntil: "networkidle", timeout: 30000 });
    const add = headerAdd(page);
    await add.waitFor({ timeout: 15000 });
    check(await add.isDisabled(), `${tag} 6: the header button is disabled on a not-ready test`);
    const before = page.url();
    await add.click({ force: true }).catch(() => {});
    await sleep(500);
    check(page.url() === before, `${tag} 6: a forced click did not navigate (${page.url()})`);
    check(!(await shutter(page).count()), `${tag} 6: a forced click did not open the camera`);
    check(noCamParam(page), `${tag} 6: no camera param (${page.url()})`);
    check(errors.length === 0, `${tag} 6: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 6/not-ready: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 7. A SAVED MATCHING SCREEN ("blocked"): the header stays ENABLED, and NO
  //    destructive "Start over" advice renders anywhere. An earlier draft
  //    disabled the button and showed a line telling the teacher to tap "Start
  //    over" first -- which calls reset() and wipes her saved matching screen
  //    (and her other devices' via sync.clear()). With the keep-the-matching
  //    fix a matching screen no longer costs her work when she adds more pages,
  //    so "blocked" now behaves exactly like "ready": where the panel is
  //    mounted the header OPENS the camera in one tap (over the matching
  //    screen, which is preserved -- it is not reset); where it is not mounted
  //    the header NAVIGATES to the student-work tab and brings the matching
  //    screen into the viewport. Driven from both tabs (on a phone the old
  //    draft's advice rendered above the viewport, top=-127).
  for (const [from, url, mounted] of [
    ["the student-work tab", `${BASE}/assessments?id=writing-demo&tab=responses`, true],
    ["the Rubric tab", `${BASE}/assessments?id=writing-demo`, false],
  ]) {
    try {
      const { ctx } = await makeContext(browser, view, { "writing-demo": { state: savedMatchingSession() } });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
      await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
      const add = headerAdd(page);
      await add.waitFor({ timeout: 15000 });
      // Enabled even though a matching screen is (or will be) up for this class.
      check(!(await add.isDisabled()), `${tag} 7 from ${from}: the header stays ENABLED with a matching screen`);
      await add.click({ timeout: 8000 });
      if (mounted) {
        // The panel is mounted here, so a saved matching screen opens the camera
        // in ONE tap, exactly like a ready scan step.
        await waitCameraUp(page);
        check(await cameraOnScreen(page, H), `${tag} 7 from ${from}: a saved matching opens the camera in one tap`);
        check(noCamParam(page), `${tag} 7 from ${from}: no camera param (${page.url()})`);
        await closeCamera(page);
        // Closing returns to the matching screen -- it was preserved, not reset.
        const groups = page.locator(".class-scan-groups").first();
        await groups.waitFor({ timeout: 15000 });
        check(await groups.isVisible(), `${tag} 7 from ${from}: the matching screen is still there after closing the camera`);
      } else {
        // The panel is not mounted on this tab, so the header navigates and
        // holds the tap; the panel mounts, reads the saved matching, and the
        // held tap opens the camera over it (no second tap).
        await page.waitForFunction(() => new URL(location.href).searchParams.get("tab") === "responses", null, { timeout: 10000 });
        await waitCameraUp(page);
        check(await cameraOnScreen(page, H), `${tag} 7 from ${from}: one tap opens the camera over a saved matching`);
        check(noCamParam(page), `${tag} 7 from ${from}: no camera param (${page.url()})`);
        await closeCamera(page);
        const groups = page.locator(".class-scan-groups").first();
        await groups.waitFor({ timeout: 15000 });
        check(await groups.isVisible(), `${tag} 7 from ${from}: the matching screen is still there after closing the camera`);
        await sleep(3500);
        check(!(await shutter(page).count()), `${tag} 7 from ${from}: the camera stays closed after closing`);
      }
      // No destructive advice anywhere -- neither the element nor its sentence.
      check((await page.locator(".add-work-reason").count()) === 0, `${tag} 7 from ${from}: no .add-work-reason advice element`);
      const body = await page.locator("body").innerText();
      check(!/before adding more student work/i.test(body), `${tag} 7 from ${from}: no "Start over … before adding more" advice text`);
      check(errors.length === 0, `${tag} 7 from ${from}: no page errors${errors.length ? " -- " + errors[0] : ""}`);
      await ctx.close();
    } catch (e) {
      fail.push(`${tag} 7 from ${from}/blocked: stopped -- ${String(e.message || e).split("\n")[0]}`);
    }
  }

  // 7b. A matching emptied to [] (its only page undone): the panel shows no
  //     scan-step camera button (it renders only while there is no matching),
  //     so the header's must stay on Student work -- never no camera button at
  //     all (review of the one-button change, 15 Dec 2026).
  try {
    const empty = { ...savedMatchingSession(), groups: [], piles: [[]], pageUploadIds: [] };
    const { ctx } = await makeContext(browser, view, { "writing-demo": { state: empty } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    await page.locator(".class-scan-panel").first().waitFor({ timeout: 15000 });
    await sleep(800);
    const panelBtn = await inPanelScan(page).count();
    const header = headerAdd(page);
    check(panelBtn > 0 || ((await header.count()) > 0 && !(await header.isDisabled())), `${tag} 7b: an emptied matching still leaves a camera button (panel ${panelBtn}, header ${await header.count()})`);
    if (!panelBtn) {
      await header.click();
      await waitCameraUp(page);
      check(await cameraOnScreen(page, H), `${tag} 7b: and it opens the camera`);
    }
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 7b/empty-matching: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 8. Michael's "drops it down" (14 Dec 2026). A test opens on its first tab
  //    (Questions, or Rubric for writing), where the panel is not mounted. One
  //    header tap must open the camera -- not just scroll to the in-panel
  //    button -- once the panel mounts and its session answers within the hold.
  for (const [kind, id] of [["writing", "writing-demo"], ["math", "math-ready"]]) {
    for (const [why, cfg] of [["at once", {}], ["after 1.5s", { delayMs: 1500 }]]) {
      try {
        const { ctx } = await makeContext(browser, view, { [id]: cfg });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
        await page.goto(`${BASE}/assessments?id=${id}`, { waitUntil: "networkidle", timeout: 30000 });
        await headerAdd(page).waitFor({ timeout: 15000 });
        check(!(await inPanelScan(page).count()), `${tag} 8 ${kind} ${why}: the panel is not mounted on the first tab`);
        await tapHeader(page);
        await waitCameraUp(page);
        check(await cameraOnScreen(page, H), `${tag} 8 ${kind} ${why}: ONE header tap from the first tab opens the camera`);
        check(new URL(page.url()).searchParams.get("tab") === "responses", `${tag} 8 ${kind} ${why}: behind the camera, the page is on Student work (${page.url()})`);
        check(noCamParam(page), `${tag} 8 ${kind} ${why}: no camera param (${page.url()})`);
        await closeCamera(page);
        // Michael, 15 Dec: the top button "still scrolls down, but now opens
        // it" -- the scroll ran under the camera. Closing must leave the page
        // where it was, near the top.
        const y8 = await page.evaluate(() => window.scrollY);
        check(y8 < 200, `${tag} 8 ${kind} ${why}: closing the camera does not leave the page scrolled down (scrollY=${y8})`);
        await sleep(3500);
        check(!(await shutter(page).count()), `${tag} 8 ${kind} ${why}: the camera stays closed after closing`);
        const y8b = await page.evaluate(() => window.scrollY);
        check(y8b < 200, `${tag} 8 ${kind} ${why}: and nothing scrolls it down once the hold is over (scrollY=${y8b})`);
        check(errors.length === 0, `${tag} 8 ${kind} ${why}: no page errors${errors.length ? " -- " + errors[0] : ""}`);
        await ctx.close();
      } catch (e) {
        fail.push(`${tag} 8 ${kind} ${why}/one-tap: stopped -- ${String(e.message || e).split("\n")[0]}`);
      }
    }
  }
  // 8b. A session slower than the hold (5s): the tap is spent at 3s, the camera
  //     never opens on its own, and the in-panel button is in view to tap.
  try {
    const { ctx } = await makeContext(browser, view, { "writing-demo": { delayMs: 5000 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "networkidle", timeout: 30000 });
    await headerAdd(page).waitFor({ timeout: 15000 });
    await tapHeader(page);
    await sleep(7000);
    check(!(await shutter(page).count()), `${tag} 8b: a session slower than the hold does NOT open the camera later`);
    const btn = inPanelScan(page).first();
    await btn.waitFor({ timeout: 15000 });
    await btn.scrollIntoViewIfNeeded();
    check(await btn.isVisible(), `${tag} 8b: the in-panel camera button is there to tap`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 8b/hold-expires: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
  // 8c. Leaving the Student-work tab during the hold drops the tap: a 2s
  //     session, header tap, straight back to the first tab -- no camera.
  try {
    const { ctx } = await makeContext(browser, view, { "writing-demo": { delayMs: 2000 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "networkidle", timeout: 30000 });
    await headerAdd(page).waitFor({ timeout: 15000 });
    await tapHeader(page);
    await page.waitForFunction(() => new URL(location.href).searchParams.get("tab") === "responses", null, { timeout: 10000 });
    await page.getByRole("tab", { name: /Rubric/ }).click();
    await sleep(4000);
    check(!(await shutter(page).count()), `${tag} 8c: leaving the tab during the hold drops the tap`);
    // And coming back later does not fire it either.
    await page.getByRole("tab", { name: /Student writing/ }).click();
    await inPanelScan(page).first().waitFor({ timeout: 15000 });
    await sleep(2500);
    check(!(await shutter(page).count()), `${tag} 8c: returning to Student work later does not open the camera`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 8c/leave-tab: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
  // 8d. The reopen-after-close family, inside the window (independent review):
  //     a 2s session, header tap, then the teacher taps the in-panel camera
  //     button herself, closes the camera, and the session answers after that.
  //     The held tap must NOT reopen it.
  try {
    const { ctx } = await makeContext(browser, view, { "writing-demo": { delayMs: 2000 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "networkidle", timeout: 30000 });
    await headerAdd(page).waitFor({ timeout: 15000 });
    await tapHeader(page);
    const btn = inPanelScan(page).first();
    await btn.waitFor({ timeout: 15000 });
    await btn.click();
    await waitCameraUp(page);
    await closeCamera(page);
    check(!(await cameraDialog(page).isVisible()), `${tag} 8d: closed the camera she opened herself`);
    await sleep(3500); // past the 2s session and the 3s hold
    check(!(await shutter(page).count()), `${tag} 8d: the held tap did NOT reopen the camera after she closed it`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 8d/no-reopen: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
  // 8e. URL already says tab=responses but the teacher clicked the Rubric tab
  //     (the tab strip is local state): one header tap still opens the camera.
  try {
    const { ctx } = await makeContext(browser, view);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    await inPanelScan(page).first().waitFor({ timeout: 15000 });
    await page.getByRole("tab", { name: /Rubric/ }).click();
    await page.waitForFunction(() => !document.querySelector(".class-scan-panel"), null, { timeout: 10000 });
    await tapHeader(page);
    await waitCameraUp(page);
    check(await cameraOnScreen(page, H), `${tag} 8e: from Rubric with tab=responses in the URL, one tap opens the camera`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} 8e/local-tab: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
}

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
