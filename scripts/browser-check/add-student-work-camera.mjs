// The page-header "+ Add student work" camera, driven against the running app
// (review of #222, blockers 1 and 2). The open is now a request COUNTER passed
// as a prop, not a URL flag, so it must work every time -- not once per page
// load. At 412x915 (Android-sized, touch) and 1366x768, with Chromium's fake
// camera and /api/* mocked (no AI spend, no real camera), this proves:
//   a. a SECOND tap opens the camera again (the old per-mount latch blocked it);
//   b. a first tap while ALREADY on ?tab=responses opens it (the old effect had
//      nothing new to react to on that URL);
//   c. a SAVED matching screen is NOT covered by the camera -- the shutter does
//      not open over it and the row stays on screen (the old `!groups` guard was
//      inert because the session had not loaded yet, so the camera opened blind);
//   d. no camera query flag is ever left in the URL after any of these.
//
// Fails on origin/main: there the second tap and the already-on-responses tap
// do not reopen the camera, the camera opens over a saved matching screen, and
// (on the paths that do fire) a camera flag is left behind in the URL.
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

function makeContext(browser, { W, H }, session = null) {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  base.classes = base.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const studentId = base.students[0].id;
  const studentName = base.students[0].name;
  base.assessments = [
    {
      id: "writing-demo", classId: base.activeClassId, title: "Opinion essay", subject: "ELA", elaArea: "writing",
      grade: base.classes[0].grade, framework: base.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready",
      uploadIds: [], source: "manual", targetStandards: [], questions: [], genre: "informational", rubric: TRAITS, responses: [],
    },
    ...base.assessments,
  ];
  const seeded = session ? session(studentId, studentName) : null;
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
      await ctx.route("**/api/scans/session**", (r) =>
        r.request().method() === "GET"
          ? r.fulfill(json({ state: seeded, revision: seeded ? 3 : 0 }))
          : r.fulfill(json({ revision: 4, ok: true })),
      );
      await ctx.route("**/api/uploads**", (r) =>
        r.request().method() === "POST" ? r.fulfill(json({ id: "upload-1", name: "page.jpg", size: 120000, mime: "image/jpeg", pages: 1 })) : r.fulfill(json({}, 404)),
      );
      await ctx.route("**/api/analyze", (r) => r.fulfill(json({ result: {} })));
      return { ctx, studentName };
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
    const { ctx, studentName } = await makeContext(browser, { W, H }, savedMatchingSession);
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
    check(rowCount >= 1 && groupsText.includes(studentName), `${tag} c: the matched row (${studentName}) is still present`);
    check(noCameraFlag(page), `${tag} d: no camera flag with a matching screen up (${page.url()})`);
    check(errors.length === 0, `${tag} c: no page errors${errors.length ? " -- " + errors[0] : ""}`);
    await ctx.close();
  } catch (e) {
    fail.push(`${tag} c/matching-screen: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
}

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
