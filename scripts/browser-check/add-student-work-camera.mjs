// The page-header "+ Add student work" camera, driven against the running app
// (review of #222, blockers 1 and 2). The open is a request {id,n} passed as a
// prop -- stamped with the test it was for -- not a URL flag, so it must work
// every time, never open on the wrong test, and never be a silent dead button.
// At 412x915 (Android-sized, touch) and 1366x768, with Chromium's fake camera
// and /api/* mocked (no AI spend, no real camera), this proves:
//   a. a SECOND tap opens the camera again (the old per-mount latch blocked it);
//   b. a first tap while ALREADY on ?tab=responses opens it;
//   c. a SAVED matching screen is NOT covered by the camera -- the shutter does
//      not open over it and the row stays on screen;
//   d. no camera query flag is ever left in the URL after any of these;
//   e. a request on test A, left unacked because its session is still loading,
//      does NOT open the camera on test B the teacher moves to (blocker 1 --
//      how pages were photographed into the wrong test);
//   f. an errored (500) or hanging /api/scans/session leaves the teacher a
//      visible, plain-English message, not a silent no-op (blocker 2).
//
// What fails on origin/main: on main the header button only switches tab and
// scrolls -- it never opens the camera -- so a, b and e's "camera opened" step
// time out there (main scores 16/20). Main's matching-screen (c) and no-flag
// (d) assertions PASS on main precisely because its button never opens a camera
// to cover anything or to stamp a flag; those were commit 9ab9f74's behaviours,
// not main's. So against main this check guards the open paths and blocker 1;
// the blocker-2 message (f) is new behaviour this PR adds and is covered here
// against the branch (its fail-before-fix proof is the pre-fix branch head,
// where the button is silent on a 500/hang).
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

const TRAITS = [
  { id: "t1", name: "Answer", max: 4, descriptor: "States a clear claim", standard: "W.4.1" },
  { id: "t2", name: "Cite Evidence", max: 4, descriptor: "Uses text evidence", standard: "RI.4.1" },
];

// The first roster student, used to seed a saved matching screen (scenario c).
const FIXTURE = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
const STUDENT_ID = FIXTURE.students[0].id;
const STUDENT_NAME = FIXTURE.students[0].name;

// A saved matching screen: one settled row (a student already matched), enough
// to put the panel on step 2 so .class-scan-groups renders.
function savedMatchingSession(studentId, studentName) {
  return {
    v: 1,
    piles: [[{ key: "p1", label: "Page 1", bodyId: "u1", stripId: null, pages: 1 }]],
    progress: null,
    groups: [
      {
        key: "g1", group: 0, studentId, name: studentName, detectedName: studentName,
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
// /api/scans/session GET behaves: { state } (a saved session, else empty),
// { delayMs } (slow), { status } (an error code), { hang: true } (never
// answers). The default (no entry) is an immediate empty session.
function makeContext(browser, { W, H }, sessions = {}) {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  base.classes = base.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const writingTest = (id, title) => ({
    id, classId: base.activeClassId, title, subject: "ELA", elaArea: "writing",
    grade: base.classes[0].grade, framework: base.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready",
    uploadIds: [], source: "manual", targetStandards: [], questions: [], genre: "informational", rubric: TRAITS, responses: [],
  });
  base.assessments = [
    writingTest("writing-demo", "Opinion essay"),
    writingTest("writing-demo-2", "Book report"),
    ...base.assessments,
  ];
  const state = { served: base, revision: 7 };
  return browser
    .newContext({ viewport: { width: W, height: H }, isMobile: W < 800, hasTouch: true, permissions: ["camera"] })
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
        if (cfg.hang) return; // never fulfil -> the GET hangs, as in the report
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

const cameraOpen = (page) => page.locator('[role="dialog"][aria-label="Scan student work"]');
const shutter = (page) => page.locator("button.scan-camera-shutter");
const noCameraFlag = (page) => !new URL(page.url()).searchParams.get("camera");

async function tapAdd(page) {
  await page.getByRole("button", { name: /Add student work/ }).click();
}
async function waitCameraUp(page) {
  await page.waitForFunction(() => { const b = document.querySelector("button.scan-camera-shutter"); return b && !b.disabled; }, null, { timeout: 30000 });
}
async function closeCamera(page) {
  await page.getByRole("button", { name: "Close camera" }).click();
  await cameraOpen(page).waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
}

const browser = await chromium.launch({
  executablePath: CHROMIUM,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});

for (const [W, H] of [[412, 915], [1366, 768]]) {
  const tag = `${W}x${H}`;

  // a + d: a second tap opens the camera again, no flag left behind.
  try {
    const { ctx } = await makeContext(browser, { W, H });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "networkidle", timeout: 30000 });

    await tapAdd(page);
    await waitCameraUp(page);
    check(await cameraOpen(page).isVisible(), `${tag} a: first tap opens the camera`);
    check(noCameraFlag(page), `${tag} d: no camera flag after the first tap (${page.url()})`);
    await closeCamera(page);
    check(!(await cameraOpen(page).isVisible()), `${tag} a: camera closed`);

    await tapAdd(page);
    await waitCameraUp(page);
    check(await cameraOpen(page).isVisible(), `${tag} a: SECOND tap opens the camera again`);
    check(noCameraFlag(page), `${tag} d: no camera flag after the second tap (${page.url()})`);
    check(errors.length === 0, `${tag} a: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} a/second-tap: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // b + d: a first tap while ALREADY on ?tab=responses opens the camera.
  try {
    const { ctx } = await makeContext(browser, { W, H });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    // Nothing opened on load (blocker 2): the shutter is not up until asked.
    await sleep(600);
    check(!(await shutter(page).count()), `${tag} b: landing on ?tab=responses does NOT auto-open the camera`);
    await tapAdd(page);
    await waitCameraUp(page);
    check(await cameraOpen(page).isVisible(), `${tag} b: a tap while already on ?tab=responses opens the camera`);
    check(noCameraFlag(page), `${tag} d: no camera flag after the ?tab=responses tap (${page.url()})`);
    check(errors.length === 0, `${tag} b: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} b/on-responses: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // c: a saved matching screen is NOT covered by the camera.
  try {
    const { ctx } = await makeContext(browser, { W, H }, { "writing-demo": { state: savedMatchingSession(STUDENT_ID, STUDENT_NAME) } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    const groupsUp = page.locator(".class-scan-groups");
    await groupsUp.waitFor({ timeout: 15000 });
    check(await groupsUp.isVisible(), `${tag} c: the saved matching screen is shown`);
    // Give any stray auto-open a chance to fire (it must not).
    await sleep(800);
    check(!(await shutter(page).count()), `${tag} c: the camera did NOT open over the matching screen on load`);
    // Tapping Add student work with a matching screen up must not cover it.
    await tapAdd(page);
    await sleep(800);
    check(!(await shutter(page).count()), `${tag} c: a tap does NOT open the camera over the matching screen`);
    check(await groupsUp.isVisible(), `${tag} c: the matching screen is still on screen`);
    const rowCount = await page.locator(".class-scan-row").count();
    const groupsText = await groupsUp.innerText();
    check(rowCount >= 1 && groupsText.includes(STUDENT_NAME), `${tag} c: the matched row (${STUDENT_NAME}) is still present`);
    // And it says WHY the tap did nothing, rather than nothing at all (blocker 2).
    const note = await page.locator(".add-work-note").innerText().catch(() => "");
    check(/already matched/i.test(note), `${tag} c: the tap explains the matching screen is up (${note.slice(0, 60)})`);
    check(noCameraFlag(page), `${tag} d: no camera flag with a matching screen up (${page.url()})`);
    check(errors.length === 0, `${tag} c: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} c/matching-screen: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // e: BLOCKER 1 -- a request on test A, left unacked because A's session is
  // still loading, must NOT open the camera on test B the teacher moves to.
  try {
    const { ctx } = await makeContext(browser, { W, H }, {
      "writing-demo": { delayMs: 20000 }, // A: session never resolves in time
      "writing-demo-2": {}, // B: loads immediately
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "networkidle", timeout: 30000 });
    await tapAdd(page); // request stamped for writing-demo; session still loading
    await sleep(600);
    check(!(await shutter(page).count()), `${tag} e: the camera waits while test A's session loads (does not open yet)`);
    // Leave test A for the list, then open test B -- the SPA way (no reload, so
    // the parent's request state is NOT reset by a fresh page).
    await page.getByRole("button", { name: "All assessments" }).click();
    await page.getByRole("button", { name: /Book report/ }).click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("id") === "writing-demo-2", null, { timeout: 10000 });
    await sleep(1200); // give any stranded request time to (wrongly) fire
    const openedOnB = await shutter(page).count();
    check(openedOnB === 0, `${tag} e: test A's request did NOT open the camera on test B`);
    check(new URL(page.url()).searchParams.get("id") === "writing-demo-2", `${tag} e: landed on test B (${page.url()})`);
    check(errors.length === 0, `${tag} e: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} e/cross-test: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // f: BLOCKER 2 -- an errored (500) session, then a hanging one, must leave a
  // visible plain-English message, not a silent dead button.
  for (const [label, cfg, waitMs] of [
    ["a 500", { status: 500 }, 1500],
    ["a hanging", { hang: true }, 9500],
  ]) {
    try {
      const { ctx } = await makeContext(browser, { W, H }, { "writing-demo": cfg });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
      // Not "networkidle": a hanging session GET keeps the network busy forever,
      // so wait for the document and then for the header button to be ready.
      await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.getByRole("button", { name: /Add student work/ }).waitFor({ timeout: 15000 });
      await tapAdd(page);
      // The message appears (after the short wait, for the hang); the camera
      // does not silently open, and the tap is not a silent no-op.
      const note = page.locator(".add-work-note");
      const shown = await note.waitFor({ timeout: waitMs + 4000 }).then(() => true, () => false);
      check(shown, `${tag} f: ${label} session shows the teacher a message, not a silent dead button`);
      const text = shown ? await note.innerText() : "";
      check(/couldn't reach your saved work/i.test(text), `${tag} f: ${label} the message says the saved work couldn't be reached (${text.slice(0, 50)})`);
      check(!(await shutter(page).count()), `${tag} f: ${label} the camera did not silently open`);
      check(errors.length === 0, `${tag} f: ${label} no page errors${errors.length ? " -- " + errors[0] : ""}`);
      await ctx.close();
    } catch (e) {
      fail.push(`${tag} f/${label}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    }
  }
}

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
