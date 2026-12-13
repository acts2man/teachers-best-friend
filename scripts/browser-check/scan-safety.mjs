// Three ways the class-set panel used to lose work or look broken, driven
// against the running app. None of these was reported by a teacher; all three
// were found while reviewing the camera work, and none of them had a check.
//
//   1. "Start over" wiped every scanned page, the names matched to them, AND
//      the copy on the account -- so it cleared on the teacher's other devices
//      too -- from a single tap with nothing asked. Now it asks first, and
//      cancelling leaves everything alone.
//   2. Tapping the page-header "+ Add student work" when the address does not
//      change pushed a history entry anyway (a same-path `go` is a pushState,
//      lib/navigate.ts). Four taps meant four Back presses that each landed on
//      the same screen -- and on Android, Back is how you leave a page, so that
//      reads as the button having broken it.
// A third defect -- a read that never answers leaves the panel in "loading" --
// is NOT covered here and is NOT fixed. The obvious fix, a deadline on the
// fetch, aborts a slow-but-real read too, and the abort makes the app believe
// the session reported back: measured, a 16s read then rendered no matching
// screen, saved nothing, and let the header open the camera over work the
// teacher could not see. Fixing it means making an errored session navigate
// rather than report ready, which is a change to the camera gate (review
// of #226).
//
// At 412x915 (Android-sized, touch, a Brave/Android UA -- Michael's phone) and
// 1366x768, with /api/* mocked: no AI spend, no real camera, no database.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromiumPath } from "./chromium.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3180";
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

const FIXTURE = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
const STUDENT_ID = FIXTURE.students[0].id;
const STUDENT_NAME = FIXTURE.students[0].name;

/** A saved session with two scanned pages and one matched name. */
function savedSession() {
  return {
    v: 1,
    piles: [
      [
        { key: "p1", label: "Page 1", bodyId: "u1", stripId: null, pages: 1 },
        { key: "p2", label: "Page 2", bodyId: "u2", stripId: null, pages: 1 },
      ],
    ],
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
    pageUploadIds: ["u1", "u2"],
    grading: null,
  };
}

function makeContext(browser, { W, H, mobile, ua }, sessions = {}) {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  base.classes = base.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const writingTest = (id, title) => ({
    id, classId: base.activeClassId, title, subject: "ELA", elaArea: "writing",
    grade: base.classes[0].grade, framework: base.classes[0].framework,
    createdAt: "2026-11-17T00:00:00Z", status: "Ready",
    uploadIds: [], source: "manual", targetStandards: [], questions: [],
    genre: "informational", rubric: TRAITS, responses: [],
  });
  base.assessments = [writingTest("writing-demo", "Opinion essay"), ...base.assessments];
  const state = { served: base, revision: 7 };
  // Every write to the account is recorded, so a test can prove that cancelling
  // "Start over" did NOT clear the other devices' copy.
  const sessionWrites = [];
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
        const method = r.request().method();
        const id = new URL(r.request().url()).searchParams.get("assessmentId");
        const cfg = sessions[id] || {};
        if (method !== "GET") {
          sessionWrites.push(method);
          return r.fulfill(json({ revision: 4, ok: true }));
        }
        if (cfg.hang) return; // never fulfil -> the GET hangs
        if (cfg.delayMs) await sleep(cfg.delayMs);
        return r.fulfill(json({ state: cfg.state ?? null, revision: cfg.state ? 3 : 0 }));
      });
      await ctx.route("**/api/uploads**", (r) =>
        r.request().method() === "POST"
          ? r.fulfill(json({ id: "upload-1", name: "page.jpg", size: 120000, mime: "image/jpeg", pages: 1 }))
          : r.fulfill(json({}, 404)),
      );
      await ctx.route("**/api/analyze", (r) => r.fulfill(json({ result: {} })));
      return { ctx, sessionWrites };
    });
}

const headerAdd = (page) => page.getByRole("button", { name: /Add student work/ });
const panel = (page) => page.locator(".class-scan-panel");
const dialog = (page) => page.locator('[role="alertdialog"], [role="dialog"]').filter({ hasText: /Start over and clear/ });

/** Reveal the panel's More options, which holds "Start over". */
async function openMoreOptions(page) {
  const more = panel(page).locator("details.more-options, details").first();
  await more.evaluate((d) => (d.open = true)).catch(() => {});
  await sleep(250);
}

/** Collect page errors from the moment the page exists, not after the fact. */
function watchErrors(page) {
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  return errs;
}

async function gotoResponses(page, id) {
  await page.goto(`${BASE}/assessments?id=${id}&tab=responses`, { waitUntil: "domcontentloaded" });
  await panel(page).waitFor({ timeout: 20000 }).catch(() => {});
  await sleep(1200);
}

async function run(view) {
  const label = `${view.W}x${view.H}`;
  const browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });

  // ---- 1. "Start over" asks first, and cancelling changes nothing ----
  {
    const { ctx, sessionWrites } = await makeContext(browser, view, {
      "writing-demo": { state: savedSession() },
    });
    const page = await ctx.newPage();
    const errs = watchErrors(page);
    await gotoResponses(page, "writing-demo");
    await openMoreOptions(page);

    const startOver = panel(page).getByRole("button", { name: /^Start over$/ });
    const there = await startOver.first().isVisible().catch(() => false);
    check(there, `${label} 1: "Start over" is on screen`);

    if (there) {
      const writesBefore = sessionWrites.length;
      await startOver.first().click();
      await sleep(600);
      const asked = await dialog(page).isVisible().catch(() => false);
      check(asked, `${label} 1: tapping "Start over" ASKS first instead of clearing`);

      if (asked) {
        // The dialog must say what is lost, in plain words, and name the count.
        const text = (await dialog(page).innerText()).replace(/\s+/g, " ");
        check(/2 pages/.test(text), `${label} 1: it names how many pages go (${text.slice(0, 60)}...)`);
        check(/another phone or computer|other device/i.test(text), `${label} 1: it says the other devices clear too`);
        check(
          !/session|revision|payload|endpoint|sync\b/i.test(text),
          `${label} 1: no jargon a grade-4 teacher would not use`,
        );
        // The WHOLE dialog, and both footer buttons, must be on screen -- not
        // just its top edge. A message rendered 431px below the fold passed a
        // 60/60 existence suite in this repo once; asserting only `top` would
        // let a dialog whose "Keep my pages" sat off screen pass this one.
        const box = await dialog(page).boundingBox();
        check(
          !!box && box.y >= 0 && box.y + box.height <= view.H,
          `${label} 1: the whole dialog is inside the viewport (top=${box ? Math.round(box.y) : "none"}, bottom=${box ? Math.round(box.y + box.height) : "none"}, h=${view.H})`,
        );
        for (const [name, re] of [["Keep my pages", /Keep my pages/], ["Start over", /^Start over$/]]) {
          const b = await dialog(page).getByRole("button", { name: re }).boundingBox();
          check(
            !!b && b.y >= 0 && b.y + b.height <= view.H,
            `${label} 1: "${name}" is fully on screen (top=${b ? Math.round(b.y) : "none"}, bottom=${b ? Math.round(b.y + b.height) : "none"})`,
          );
        }
        // "Keep my pages" must be what a stray Enter does.
        const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
        check(/Keep my pages/.test(focused), `${label} 1: the safe choice has focus on open (got "${focused}")`);

        // Cancel: the pages stay, and nothing is written to the account.
        await page.getByRole("button", { name: /Keep my pages/ }).click();
        await sleep(1200);
        const stillThere = await panel(page).getByText(/2 pages scanned|Page 2/).first().isVisible().catch(() => false);
        check(stillThere, `${label} 1: cancelling keeps the scanned pages`);
        check(
          sessionWrites.length === writesBefore,
          `${label} 1: cancelling writes NOTHING to the account, so the other device keeps its copy (${sessionWrites.length - writesBefore} writes)`,
        );

        // Confirm: now it really does clear.
        await openMoreOptions(page);
        await startOver.first().click();
        await sleep(500);
        await page.getByRole("button", { name: /^Start over$/ }).last().click();
        await sleep(1500);
        const gone = await panel(page).getByText(/No pages scanned yet|Scan student work/).first().isVisible().catch(() => false);
        check(gone, `${label} 1: confirming DOES clear the pages`);
        check(
          sessionWrites.includes("DELETE"),
          `${label} 1: confirming DELETEs the account copy, so the other device really does clear (${sessionWrites.join(",") || "none"})`,
        );
        check(errs.length === 0, `${label} 1: no page errors (${errs.join(" | ") || "none"})`);
      }
    }
    await ctx.close();
  }

  // ---- 2. repeated header taps do not stack up dead Back presses ----
  {
    const { ctx } = await makeContext(browser, view, { "writing-demo": { hang: true } });
    const page = await ctx.newPage();
    const errs2 = watchErrors(page);
    // Start on the rubric step so the first tap legitimately changes the tab.
    await page.goto(`${BASE}/assessments?id=writing-demo`, { waitUntil: "domcontentloaded" });
    await sleep(1500);
    const start = await page.evaluate(() => history.length);
    await headerAdd(page).click();
    await sleep(900);
    const afterFirst = await page.evaluate(() => history.length);
    for (let i = 0; i < 3; i++) {
      await headerAdd(page).click().catch(() => {});
      await sleep(700);
    }
    const afterAll = await page.evaluate(() => history.length);
    check(
      afterAll === afterFirst,
      `${label} 2: three more taps add NO history entries (start ${start}, after 1st ${afterFirst}, after 4 ${afterAll})`,
    );
    check(
      afterAll - start <= 1,
      `${label} 2: four taps cost at most one Back press in total (grew ${afterAll - start})`,
    );
    // Back must still get her out of the test, not land on the same screen.
    await page.goBack();
    await sleep(900);
    check(
      !/tab=responses/.test(page.url()),
      `${label} 2: one Back leaves the student-work tab (${new URL(page.url()).search})`,
    );
    check(errs2.length === 0, `${label} 2: no page errors (${errs2.join(" | ") || "none"})`);
    await ctx.close();
  }

  await browser.close();
}

for (const view of [
  { W: 412, H: 915, mobile: true, ua: BRAVE_ANDROID },
  // Brave's toolbars take 100px+ of Michael's 915, so the dialog is checked at
  // the heights he actually has, not only the nominal one.
  { W: 412, H: 780, mobile: true, ua: BRAVE_ANDROID },
  { W: 412, H: 700, mobile: true, ua: BRAVE_ANDROID },
  { W: 1366, H: 768, mobile: false },
]) {
  await run(view);
}

console.log("=== SCAN SAFETY ===");
for (const p of pass) console.log("  OK   " + p);
for (const f of fail) console.log("  FAIL " + f);
console.log(`\n${pass.length}/${pass.length + fail.length} assertions passed`);
process.exit(fail.length ? 1 : 0);
