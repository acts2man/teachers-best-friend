// Michael Zotzman (grade 4 ELA, Android/Brave), 2 Dec 2026, on a WRITING test:
// "there is still 2 camera options in the writing assessment area. And the one
// on top still doesn't work ... If you tap the top one, it scrolls the page
// down to the bottom one." At 412x915 (Android-sized, touch) and 1366x768, with
// Chromium's fake camera and /api/* mocked (no AI spend, no real camera), this
// proves, on a writing test AND a math test, with the class-set panel already
// starting on the test's first tab (Rubric / Questions):
//   - the page-header "+ Add student work" opens the class-set camera in one
//     tap (the shutter appears) -- not a scroll-only tap that does nothing --
//     and does not leave the page scrolled down under it (Michael, 15 Dec);
//   - on the Student-work tab there is ONE camera button: the header's is
//     hidden, the panel's "Scan student work" remains (Michael, 15 Dec);
//   - closing the camera leaves you on the Student-work tab (the panel is there);
//   - reloading does NOT reopen the camera (nothing is stored -- the header
//     opens through a live opener the panel hands up, not a URL flag or a saved
//     request -- so a reload opens nothing);
//   - a writing test's panel shows ONE primary camera action, with "One student
//     at a time" under More options;
//   - a writing test's header shows the rubric summary (Rubric traits / Students
//     scored / Pages added), not the math wording (Answer key / Questions to
//     review / Standards alignment).
// The complementary case -- from a tab where the panel is NOT mounted the header
// NAVIGATES to the Student-work tab and brings the camera button into view
// rather than opening -- is covered in add-student-work-camera.mjs (scenario 2).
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
// A math test that is READY to scan: every question verified, with a standard
// and an answer, the intended standard chosen and the answer key confirmed
// (lib/teacher-workflow.ts preparationGaps).
const MATH_Q = (id, n, standard) => ({
  id, number: n, text: "Q" + n, passage: "", answer: String(n), standard, secondary: "",
  skill: "", dok: 2, alignment: 95, confidence: 95, level: "", reasoning: "", verified: true, excluded: false,
});

function makeContext(browser, { W, H }) {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  base.classes = base.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  base.assessments = [
    {
      id: "writing-demo", classId: base.activeClassId, title: "Opinion essay", subject: "ELA", elaArea: "writing",
      grade: base.classes[0].grade, framework: base.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready",
      uploadIds: [], source: "manual", targetStandards: [], questions: [], genre: "informational", rubric: TRAITS, responses: [],
    },
    {
      id: "math-demo", classId: base.activeClassId, title: "Fractions quiz", subject: "Math",
      grade: base.classes[0].grade, framework: base.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready",
      uploadIds: [], source: "manual", targetStandards: ["4.NF.1"], answerKeyVerified: true,
      questions: [MATH_Q("q1", 1, "4.NF.1"), MATH_Q("q2", 2, "4.NF.1")], responses: [],
    },
    ...base.assessments,
  ];
  const state = { served: base, revision: 7 };
  return browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 800, hasTouch: true, permissions: ["camera"] }).then(async (ctx) => {
    await ctx.route("**/api/workspace", (r) =>
      r.request().method() === "GET"
        ? r.fulfill(json({ workspace: state.served, revision: state.revision, aiReady: true, authProvider: "supabase", impersonating: null }))
        : r.fulfill(json({ revision: ++state.revision })),
    );
    await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
    await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
    await ctx.route("**/api/scans/session**", (r) =>
      r.request().method() === "GET" ? r.fulfill(json({ state: null, revision: 0 })) : r.fulfill(json({ revision: 1, ok: true })),
    );
    await ctx.route("**/api/uploads**", (r) =>
      r.request().method() === "POST" ? r.fulfill(json({ id: "upload-1", name: "page.jpg", size: 120000, mime: "image/jpeg", pages: 1 })) : r.fulfill(json({}, 404)),
    );
    await ctx.route("**/api/analyze", (r) => r.fulfill(json({ result: {} })));
    return { ctx, state };
  });
}

const cameraOpen = (page) => page.locator('[role="dialog"][aria-label="Scan student work"]');
const shutter = (page) => page.locator("button.scan-camera-shutter");

async function tapAddStudentWork(page) {
  // From the test's first tab (Rubric / Questions), where the panel is not
  // mounted: ONE tap opens the camera (Michael, 14-15 Dec 2026).
  await page.getByRole("button", { name: /Add student work/ }).click();
  // The class-set camera itself: wait for the shutter to come up and be enabled,
  // which is proof the camera opened (not a scroll that did nothing).
  await page.waitForFunction(() => { const b = document.querySelector("button.scan-camera-shutter"); return b && !b.disabled; }, null, { timeout: 30000 });
}

const browser = await chromium.launch({
  executablePath: CHROMIUM,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});

for (const [W, H] of [[412, 915], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const { ctx } = await makeContext(browser, { W, H });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));

  // ---- Writing test ----
  try {
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "networkidle", timeout: 30000 });
    const body = await page.locator("body").innerText();
    check(/Check the rubric, then add each student/.test(body), `${tag} writing: rubric subtitle shown`);
    check(/Rubric traits/.test(body) && /Students scored/.test(body) && /Pages added/.test(body), `${tag} writing: rubric summary cells shown`);
    check(!/Standards alignment/.test(body) && !/Questions to review/.test(body), `${tag} writing: math summary wording is gone`);

    await tapAddStudentWork(page);
    check(await cameraOpen(page).isVisible(), `${tag} writing: "+ Add student work" opens the camera in one tap`);
    check(!new URL(page.url()).searchParams.get("camera") && new URL(page.url()).searchParams.get("tab") === "responses",
      `${tag} writing: on the Student-work tab, no camera flag in the URL (${page.url()})`);

    await page.getByRole("button", { name: "Close camera" }).click();
    await cameraOpen(page).waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
    check(!(await cameraOpen(page).isVisible()), `${tag} writing: closing the camera returns to the panel`);
    check(await page.locator(".class-scan-panel").first().isVisible(), `${tag} writing: the class-set panel is there after closing`);
    // One camera button on screen (Michael, 15 Dec: "why do we need both
    // buttons?"): on Student work the header button is gone, the panel's own
    // "Scan student work" is the one.
    check((await page.getByRole("button", { name: /Add student work/ }).count()) === 0, `${tag} writing: no header camera button on Student work`);
    check(await page.locator(".class-scan-panel").getByRole("button", { name: /Scan student work/ }).first().isVisible(), `${tag} writing: the panel's camera button is the one`);
    // Closing the camera did not leave her scrolled down the page.
    const y = await page.evaluate(() => window.scrollY);
    check(y < 200, `${tag} writing: the page was not scrolled down under the camera (scrollY=${y})`);

    // Reload must NOT reopen the camera.
    await page.reload({ waitUntil: "networkidle", timeout: 30000 });
    await sleep(600);
    check(!(await shutter(page).count()), `${tag} writing: reload does not reopen the camera`);

    // One primary camera action: "One student at a time" is under More options.
    const single = page.getByRole("button", { name: "One student at a time" });
    check(!(await single.isVisible()), `${tag} writing: "One student at a time" is not a second button on the panel`);
    await page.locator("details.more-options > summary", { hasText: "More options" }).first().click();
    check(await single.isVisible(), `${tag} writing: "One student at a time" appears under More options`);
    check(await page.locator("details.more-options", { has: single }).count() > 0, `${tag} writing: it lives inside the More options disclosure`);
  } catch (e) {
    fail.push(`${tag} writing: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // ---- Math test ----
  try {
    await page.goto(`${BASE}/assessments?id=math-demo`, { waitUntil: "networkidle", timeout: 30000 });
    await tapAddStudentWork(page);
    check(await cameraOpen(page).isVisible(), `${tag} math: "+ Add student work" opens the camera in one tap`);
    check(!new URL(page.url()).searchParams.get("camera") && new URL(page.url()).searchParams.get("tab") === "responses",
      `${tag} math: on the Student-work tab, no camera flag in the URL (${page.url()})`);
    await page.getByRole("button", { name: "Close camera" }).click();
    await cameraOpen(page).waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
    check((await page.getByRole("button", { name: /Add student work/ }).count()) === 0, `${tag} math: no header camera button on Student work`);
    const my = await page.evaluate(() => window.scrollY);
    check(my < 200, `${tag} math: the page was not scrolled down under the camera (scrollY=${my})`);
    await page.reload({ waitUntil: "networkidle", timeout: 30000 });
    await sleep(600);
    check(!(await shutter(page).count()), `${tag} math: reload does not reopen the camera`);
  } catch (e) {
    fail.push(`${tag} math: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  check(errors.length === 0, `${tag}: no page errors${errors.length ? " -- " + errors[0] : ""}`);
  await ctx.close();
}

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
