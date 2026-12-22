// What a teacher sees on the everyday screens (December 2026 readiness audit):
// no button off the right edge at phone, sideways-phone, tablet and laptop
// sizes; a shared test's class analysis counts this class only; a points total
// reads as it was set; changing a question's points moves nobody's scores; "Read or edit the
// passage" opens on the first tap; a failed save never says anything was
// saved; a plan that could not be loaded is not called "Free".
//
//   node scripts/browser-check/make-fixture.mjs
//   node scripts/browser-check/screen-basics.mjs
//
// Every /api call is mocked: no student data, no AI spend.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL || "http://127.0.0.1:3180";
const SHOTS = process.env.SHOTS;

function fixture() {
  const w = JSON.parse(readFileSync(join(HERE, "out", "fixture.json"), "utf8"));
  const [c] = w.classes;
  w.classes = [{ ...c, demo: false, name: "Period 3 Math & Reading" }, { ...c, id: "p2", demo: false, name: "Period 5" }];
  const ela = w.assessments.find((x) => x.id === "ela-demo");
  ela.passage = "Maya walked to the garden before school.";
  // A test both classes took: this class got everything right, Period 5 did not.
  const [s1] = w.students;
  w.students.push({ id: "p2s1", classId: "p2", name: "Learner Nine", color: "#4f6bed", evidence: [], notes: "" });
  const questions = ela.questions.slice(0, 3).map((q, i) => ({ ...q, id: "sq" + i, number: i + 1, excluded: false, verified: true, points: undefined }));
  const answer = (studentId, q, right) => ({
    id: studentId + q.id, studentId, questionId: q.id, answer: right ? q.answer : "no", finalAnswer: right ? q.answer : "no",
    correct: right, match: right ? 100 : 0, confidence: 99, verified: true, misconception: "", ...(right ? {} : { errorType: "Text Structure" }),
  });
  w.assessments.push({
    ...ela, id: "shared", title: "A shared test with a fairly long name for the heading", classIds: ["p2"], passage: "",
    pointsPossible: 10, dateGiven: "2026-09-10", createdAt: "2026-09-08T15:00:00.000Z", questions,
    responses: questions.flatMap((q) => [answer(s1.id, q, true), answer("p2s1", q, false)]),
    studentUploadIds: {}, studentOrder: [],
  });
  w.activeClassId = c.id;
  return { w, student: s1.id };
}

let pass = 0;
const failures = [];
const check = (ok, name, detail) => {
  if (ok) pass++;
  else failures.push(name + (detail === undefined ? "" : " -- " + JSON.stringify(detail).slice(0, 300)));
  console.log((ok ? "  ok    " : "  FAIL  ") + name);
};

const browser = await chromium.launch({ executablePath: chromiumPath() });
async function open(width, height, options = {}) {
  const state = { w: fixture().w, revision: 1, save: "ok" };
  const ctx = await browser.newContext({ viewport: { width, height } });
  const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/workspace") {
      if (route.request().method() === "GET")
        return route.fulfill(json({ workspace: state.w, revision: state.revision, aiReady: true, authProvider: "supabase", impersonating: null }));
      if (state.save === "drop") return route.abort("connectionfailed");
      state.w = route.request().postDataJSON().workspace;
      return route.fulfill(json({ revision: ++state.revision }));
    }
    if (path === "/api/quota") return route.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true }));
    if (path === "/api/scans/session") return route.fulfill(json({ state: null, revision: 0 }));
    if (path === "/api/events") return route.fulfill({ status: 204, body: "" });
    return route.fulfill(json({ error: "Not available right now." }, 503));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => check(false, "no uncaught errors", String(e)));
  if (options.path) await page.goto(BASE + options.path, { waitUntil: "networkidle" });
  return { ctx, page, state };
}

const { student } = fixture();
const SCREENS = ["/app", "/library", "/resources", "/students?id=" + student, "/assessments?id=shared&tab=questions", "/assessments?id=shared&tab=analysis"];
for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [844, 390], [1366, 768]]) {
  const { ctx, page } = await open(width, height);
  for (const path of SCREENS) {
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(wide <= 0, `${width}x${height} ${path}: nothing runs off the right edge`, wide);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `basics-${width}-${SCREENS.indexOf(path)}.png`) });
  }
  await ctx.close();
}

{
  const { ctx, page, state } = await open(1366, 768, { path: "/assessments?id=shared&tab=analysis" });
  const text = await page.getByRole("tabpanel", { name: "Class analysis" }).innerText();
  check(/Class average 100%/.test(text), "shared test: this class's average is its own");
  check(!/common error types/i.test(text), "shared test: the other class's error types are not listed");
  const graded = [...text.matchAll(/(\d+)% correct/g)].map((m) => m[1]);
  check(graded.length > 0 && graded.every((n) => n === "100"), "shared test: Costa's levels count this class only", graded);

  await page.goto(BASE + "/assessments?id=shared&tab=questions", { waitUntil: "networkidle" });
  const total = await page.locator(".points-total").innerText();
  check(/^Total: 10 points/.test(total), "ten points over three questions totals 10", total);
  const history = () => JSON.stringify(state.w.students.map((s) => s.evidence.filter((e) => e.assessmentId === "shared").map((e) => [e.date, e.score])));
  await page.getByLabel("Points for question 1").fill("4");
  await page.getByLabel("Points for question 1").press("Enter");
  await page.waitForFunction(() => /Q1 is worth 4 points/.test(document.body.innerText));
  check(/"2026-09-10",100/.test(history()), "changing a question's points leaves the evidence on the day the test was given", history());
  // Two classes share this test, so each has its own day (UI-21).
  const datesIn = (name) => {
    const id = state.w.classes.find((c) => c.name === name).id;
    const dates = state.w.students.filter((s) => s.classId === id).flatMap((s) => s.evidence.filter((e) => e.assessmentId === "shared").map((e) => e.date));
    return [...new Set(dates)].join();
  };
  const [first, second] = await page.getByLabel(/^Date given to /).evaluateAll((all) => all.map((x) => x.getAttribute("aria-label").replace("Date given to ", "")));
  check(datesIn(first) === "2026-09-10" && datesIn(second) === "2026-09-10", "both classes start on the test's day", [datesIn(first), datesIn(second)]);
  await page.getByLabel("Date given to " + second).fill("2026-10-05");
  await page.waitForFunction(() => /October 5/.test(document.body.innerText));
  check(datesIn(second) === "2026-10-05", "changing one class's date given moves that class's evidence", datesIn(second));
  check(datesIn(first) === "2026-09-10", "and leaves the other class's where it was", datesIn(first));
  await ctx.close();
}
{
  const { ctx, page } = await open(1366, 768, { path: "/assessments?id=ela-demo&tab=questions" });
  await page.locator("summary", { hasText: "Read or edit the passage" }).click();
  check(await page.getByLabel("The reading passage").isVisible(), "the passage opens on the first tap");
  check(await page.getByText("7 words").isVisible(), "the passage's words are counted");
  await ctx.close();
}
{
  const { ctx, page, state } = await open(390, 844, { path: "/students?id=" + student });
  state.save = "drop";
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByRole("dialog").locator("input").first().fill("New Name");
  await page.getByRole("dialog").getByRole("button", { name: /save|rename/i }).last().click();
  const toast = page.locator("[data-sonner-toast]").first();
  await toast.waitFor();
  const said = await toast.innerText();
  check(/may not have gone through/.test(said) && !/saved/i.test(said), "a save lost to the network says so", said);
  await ctx.close();
}
{
  const { ctx, page } = await open(390, 844, { path: "/billing" });
  check(await page.getByRole("heading", { level: 1, name: "Plan and credits" }).isVisible(), "billing has its page heading");
  const text = await page.locator("main").innerText();
  check(/Try again/.test(text) && !/YOUR PLAN|opening soon/i.test(text), "a plan that did not load is not shown as Free", text.slice(0, 200));
  await ctx.close();
}
await browser.close();
console.log(`\n${pass} passed, ${failures.length} failed`);
for (const f of failures) console.log("  - " + f);
process.exit(failures.length ? 1 : 0);
