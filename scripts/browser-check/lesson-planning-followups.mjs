// Lesson-planning follow-ups (Ricky, 7 and 13 Nov 2026) in a real browser at
// 390x844 and 1366x768, on next build --webpack + next start:
//   item 4  — /lessons opens on the super grid, then a green "Data-Driven
//             Lesson Planning" block with Reteach a Standard, Plan your Next
//             Unit and Saved lesson plans, in that order;
//   item 2  — the pre-generation panel says it generates three approaches and
//             has no up-front approach menu;
//   item 1  — the Teaching Approach switch (Visual/Hands-on/Auditory) lives in
//             the Lesson Flow section;
//   item 6  — Plan your Next Unit: pick an untested standard, see the class's
//             common errors, add a theme, generate; the /api/analyze body
//             carries intent "nextunit", the chosen code(s), the error-type
//             COUNTS and the theme in its own `theme` field -- and no student
//             name, id, answer or per-student score.
//   blocker1 — the one-student "Plan a reteach lesson" and the mastery-level
//             group lesson carry the observed misconception as the request's own
//             `text` ("Focus: …"), with any theme kept in the separate field.
// California grade 4, so there are untested catalog standards to plan a next
// unit from. Demo data; /api/* mocked (no AI spend). FAILS on origin/main.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromiumPath } from "./chromium.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = chromiumPath();
const json = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

function makeWorkspace() {
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage", framework: "California", grade: 4 }));
  const math = w.assessments.find((a) => a.id === "math-demo");
  math.framework = "California";
  w.assessments.find((a) => a.id === "ela-demo").framework = "California";
  // Tag a couple of wrong answers so the class has common-error data.
  const wrong = math.responses.filter((r) => r.verified && !r.correct);
  wrong.slice(0, 2).forEach((r) => (r.errorType = "Sign Error"));
  return w;
}
const NAMES = makeWorkspace().students.map((s) => s.name);

// Blocker 1 (review of #219): the one-student "Plan a reteach lesson"
// (?student=) and the mastery-level group lesson (?students=&intent=) must
// carry the observed misconception as the request's own `text` ("Focus: ..."),
// separate from the theme. Build a workspace where a known misconception sits on
// a verified wrong answer, and remember which student/standard to drive.
const MISCONCEPTION = "Regrouping accuracy";
function misWorkspace() {
  const w = makeWorkspace();
  const math = w.assessments.find((a) => a.id === "math-demo");
  const r = math.responses.find((x) => x.verified && !x.correct && math.questions.some((q) => q.id === x.questionId && q.standard));
  const q = math.questions.find((x) => x.id === r.questionId);
  r.misconception = MISCONCEPTION;
  // A second student at the same standard, for the group path.
  const r2 = math.responses.find(
    (x) => x.verified && !x.correct && x.studentId !== r.studentId && math.questions.some((qq) => qq.id === x.questionId && qq.standard === q.standard),
  );
  if (r2) r2.misconception = MISCONCEPTION;
  return { w, standard: q.standard, student: r.studentId, student2: r2?.studentId };
}
const MIS = misWorkspace();
async function misCtx(browser, W, H, onAnalyze) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 700, hasTouch: W < 700 });
  const { w } = misWorkspace();
  await ctx.route("**/api/workspace", (r) => (r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 }))));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/analyze", (r) => {
    if (onAnalyze) onAnalyze(JSON.parse(r.request().postData() || "{}"));
    return r.fulfill(json({ model: "mock", result: { objective: "Obj", materials: ["Paper"], phases: [{ time: "0–5", name: "Launch", text: "go" }], practice: [{ q: "p?", a: "1" }], exit: [{ q: "e?", a: "1" }], flows: {} } }));
  });
  return ctx;
}

async function newCtx(browser, W, H, onAnalyze) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 700, hasTouch: W < 700 });
  const w = makeWorkspace();
  await ctx.route("**/api/workspace", (r) => (r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 }))));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/analyze", (r) => {
    if (onAnalyze) onAnalyze(JSON.parse(r.request().postData() || "{}"));
    return r.fulfill(json({ model: "mock", result: { objective: "Obj", materials: ["Paper"], phases: [{ time: "0–5", name: "Launch", text: "go" }], practice: [{ q: "p?", a: "1" }], exit: [{ q: "e?", a: "1" }], flows: {} } }));
  });
  return ctx;
}

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;

  // --- items 4, 2, 1 ---
  {
    const ctx = await newCtx(browser, W, H);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    try {
      await page.goto(`${BASE}/lessons`, { waitUntil: "networkidle", timeout: 30000 });
      await page.locator(".class-super-grid").waitFor({ timeout: 15000 });
      // item 4: the Data-Driven Lesson Planning block, three options in order.
      const block = page.locator(".data-driven-planning");
      await block.waitFor({ timeout: 10000 });
      check(await block.getByRole("heading", { name: "Data-Driven Lesson Planning" }).isVisible(), `${tag}: the Data-Driven Lesson Planning heading`);
      const text = (await block.innerText()).replace(/\s+/g, " ");
      check(/Use your class performance data and identified learning gaps to plan targeted lessons/.test(text), `${tag}: the description`);
      const order = ["Reteach a Standard", "Plan your Next Unit", "Saved lesson plans"].map((s) => text.indexOf(s));
      check(order[0] >= 0 && order[1] > order[0] && order[2] > order[1], `${tag}: three options in order`);
      check(/Uses recent assessment data/.test(text) && /Powered by learning gaps found within your class/.test(text), `${tag}: the option descriptions`);
      // The super grid sits above the block.
      const gridY = await page.locator(".class-super-grid").boundingBox();
      const blockY = await block.boundingBox();
      check(gridY && blockY && gridY.y < blockY.y, `${tag}: the super grid is above the block`);

      // item 2: a reteach entry for an un-curated standard shows the "three
      // approaches" copy and no up-front approach menu.
      await page.goto(`${BASE}/lessons?standard=4.OA.1&grade=4&framework=California&intent=reteach`, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(600);
      const start = (await page.locator(".reteach-start").innerText()).replace(/\s+/g, " ");
      check(/We.ll generate three approaches for your lesson plan/.test(start), `${tag}: "We'll generate three approaches"`);
      check(!(await page.getByLabel("Teaching approach").count()), `${tag}: no up-front teaching-approach menu`);

      // item 1: for a curated standard the studio opens; the Teaching Approach
      // switch is inside the Lesson Flow tab, not the settings aside.
      await page.goto(`${BASE}/lessons?standard=4.OA.A.3&grade=4&framework=California&intent=reteach`, { waitUntil: "networkidle", timeout: 30000 });
      await page.locator(".studio-layout").waitFor({ timeout: 15000 });
      const controls = page.locator(".studio-controls");
      check(!/Teaching approach/i.test(await controls.innerText()), `${tag}: no standalone Teaching Approach control in the settings`);
      await page.getByRole("tab", { name: "Lesson flow" }).click();
      await page.waitForTimeout(400);
      const flow = page.locator(".lesson-flow-approach");
      check(await flow.isVisible(), `${tag}: the Teaching Approach switch is in the Lesson Flow section`);
      check(/Teaching Approach/.test(await flow.innerText()), `${tag}: labelled Teaching Approach`);
      for (const name of ["Visual", "Hands-on", "Auditory"]) check(await flow.getByRole("tab", { name }).count() > 0, `${tag}: ${name} switch present`);
      check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
    } catch (e) {
      fail.push(`${tag} ui: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
      await page.screenshot({ path: join(OUT, `lesson-planning-followups-FAILED-ui-${W}.png`) }).catch(() => {});
    }
    await ctx.close();
  }

  // --- item 6: Plan your Next Unit end to end, capturing the request body ---
  {
    let req = null;
    const ctx = await newCtx(browser, W, H, (body) => (req = body));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    try {
      await page.goto(`${BASE}/lessons?start=nextunit`, { waitUntil: "networkidle", timeout: 30000 });
      const panel = page.locator(".next-unit-start");
      await panel.waitFor({ timeout: 15000 });
      check(/Plan your Next Unit/.test(await panel.innerText()), `${tag}: the Plan your Next Unit panel`);
      // The class's common errors are shown before generating.
      check(/Sign Error/.test(await panel.locator(".next-unit-errors").innerText()), `${tag}: the common errors it will head off are shown`);
      // Pick an untested standard (4.G.1 is in the catalog, not tested here).
      const box = panel.locator(".next-unit-standard-list label", { hasText: "4.G.1" }).first();
      await box.scrollIntoViewIfNeeded();
      await box.click();
      // Add a theme.
      await panel.locator("textarea").fill("space adventure");
      const gen = panel.getByRole("button", { name: /Generate an AI lesson plan/ });
      await gen.scrollIntoViewIfNeeded();
      await gen.click();
      for (let t = 0; t < 100 && !req; t++) await page.waitForTimeout(100);
      const body = JSON.stringify(req ?? {});
      check(req?.mode === "lesson" && req.intent === "nextunit", `${tag}: a lesson request, intent nextunit (${req?.intent})`);
      check(req?.standard === "4.G.1", `${tag}: the chosen untested standard (${req?.standard})`);
      check(req?.theme === "space adventure", `${tag}: the theme rides in its own `+"`theme` field"+` (${req?.theme})`);
      check(!req?.text, `${tag}: and NOT in the text field (text=${JSON.stringify(req?.text)})`);
      check(Array.isArray(req?.errorTypes) && req.errorTypes.every((e) => typeof e.name === "string" && typeof e.count === "number"), `${tag}: error-type names + counts only (${JSON.stringify(req?.errorTypes)})`);
      check(req?.grade === 4 && req?.framework === "California" && typeof req?.duration === "number" && !!req?.modality, `${tag}: grade/framework/duration/modality present`);
      const allowed = ["mode", "standard", "duration", "modality", "text", "theme", "framework", "grade", "intent", "alsoStandards", "errorTypes", "lessonPart", "lessonRun"];
      check(Object.keys(req ?? {}).every((k) => allowed.includes(k)), `${tag}: nothing else in the body (${Object.keys(req ?? {}).join(", ")})`);
      check(!NAMES.some((n) => n && body.includes(n)) && !/studentId|misconception|"score"|correct/.test(body), `${tag}: no student name, id, answer or per-student score`);
      check(errors.length === 0, `${tag}: no page errors (next unit) ${errors.join(" | ")}`);
    } catch (e) {
      fail.push(`${tag} next-unit: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
      await page.screenshot({ path: join(OUT, `lesson-planning-followups-FAILED-nextunit-${W}.png`) }).catch(() => {});
    }
    await ctx.close();
  }

  // --- Blocker 1: the observed misconception rides as the request's own `text`
  // ("Focus: ..."), separate from the theme, on both error-signal paths ---
  for (const [label, url, withTheme] of [
    ["one-student reteach", `/lessons?standard=${encodeURIComponent(MIS.standard)}&student=${MIS.student}&assessment=math-demo`, true],
    ["mastery-level group", `/lessons?standard=${encodeURIComponent(MIS.standard)}&students=${MIS.student}${MIS.student2 ? "," + MIS.student2 : ""}&assessment=math-demo&intent=practice`, false],
  ]) {
    let req = null;
    const ctx = await misCtx(browser, W, H, (body) => (req = body));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    try {
      await page.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(500);
      // SF2: the editable Focus line is shown and prefilled with the misconception.
      const focusBox = page.locator(".lesson-focus-field textarea").first();
      check((await focusBox.inputValue().catch(() => "")).includes(MISCONCEPTION), `${tag} ${label}: the Focus line is prefilled with the misconception`);
      if (withTheme) {
        // Type a theme in the SEPARATE theme box (not the focus) to prove they split.
        const themeBox = page.locator('label:has-text("theme or backdrop") textarea').first();
        if (await themeBox.count()) await themeBox.fill("pirate voyage");
      }
      const gen = page.getByRole("button", { name: /Generate an AI lesson plan/ }).first();
      await gen.scrollIntoViewIfNeeded();
      await gen.click();
      for (let t = 0; t < 100 && !req; t++) await page.waitForTimeout(100);
      check(typeof req?.text === "string" && req.text.includes(MISCONCEPTION), `${tag} ${label}: the misconception rides as the request text (${JSON.stringify(req?.text)})`);
      if (withTheme) {
        check(req?.theme === "pirate voyage", `${tag} ${label}: the theme is its own field (${req?.theme})`);
        check(!req.text.includes("pirate voyage"), `${tag} ${label}: the theme is NOT mixed into the focus text`);
      }
      await ctx.close();
    } catch (e) {
      fail.push(`${tag} ${label}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
      await page.screenshot({ path: join(OUT, `lesson-planning-followups-FAILED-${label.replace(/\W+/g, "-")}-${W}.png`) }).catch(() => {});
      await ctx.close();
    }
  }
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
