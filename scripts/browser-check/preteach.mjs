// Super grid next step (Ricky, 13 Nov 2026), in a browser at 390x844 and
// 1366x768: tapping a super-grid cell shows the cell's DOK next step (Reteach /
// targeted practice / optional reinforcement / extension) with the level's
// colour, targeting a standard the teacher picks from the cluster (the weakest
// by default). It opens the lesson builder for that standard, and the request
// it sends is an ordinary lesson request plus { cluster, dok, errorTypes } --
// no student name, answer or typed Other label. Demo data; /api/* mocked.
// FAILS on origin/main, where the cell only offered "Plan a pre-teach lesson".
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromiumPath } from "./chromium.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = chromiumPath();
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
const day = (ago) => {
  const d = new Date(Date.now() - ago * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  // California grade 4, so the 4.OA cluster has more than one catalog standard
  // (4.OA.1 … 4.OA.A.3 …) and the picker has something to pick from.
  w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage", framework: "California", grade: 4 }));
  const math = w.assessments.find((a) => a.id === "math-demo");
  math.framework = "California";
  math.dateGiven = day(7);
  const ela = w.assessments.find((a) => a.id === "ela-demo");
  ela.framework = "California";
  ela.dateGiven = day(40);
  // Give the 4.OA DOK-2 cell a SECOND graded standard so the picker appears:
  // add a 4.OA.1 question (a real California grade-4 code) at DOK 2 with graded
  // wrong answers, scored below 4.OA.A.3 so it is the weakest (the default).
  const oaQ = math.questions.find((q) => q.standard.startsWith("4.OA") && q.dok === 2);
  const q2 = { ...oaQ, id: "oa-a1", number: 99, standard: "4.OA.1", dok: 2, verified: true, excluded: false };
  math.questions.push(q2);
  for (const s of w.students.slice(0, 2))
    math.responses.push({ id: s.id + "oa-a1", studentId: s.id, questionId: "oa-a1", answer: "x", finalAnswer: "x", correct: false, match: 20, confidence: 90, verified: true, errorType: "" });
  // Tag wrong answers on 4.OA at DOK 2: two list names and a typed Other.
  const oa = new Set(math.questions.filter((q) => q.standard.startsWith("4.OA") && q.dok === 2).map((q) => q.id));
  const wrong = math.responses.filter((r) => r.verified && !r.correct && oa.has(r.questionId));
  wrong.slice(0, 3).forEach((r) => (r.errorType = "Sign Error"));
  wrong.slice(3, 4).forEach((r) => (r.errorType = "Other: forgot to carry"));
  const names = w.students.map((s) => s.name);
  const answers = math.responses.map((r) => r.finalAnswer || r.answer).filter((x) => x && x.length > 2);
  let lessonRequest = null;
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/workspace", (r) =>
    r.request().method() === "GET"
      ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }))
      : r.fulfill(json({ revision: 8 })),
  );
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/analyze", (r) => {
    lessonRequest = JSON.parse(r.request().postData() || "{}");
    return r.fulfill(json({ model: "mock", result: {
      objective: "Demo objective", materials: ["Paper"], phases: [{ time: "5 min", name: "Model", text: "Demo" }],
      practice: [{ q: "Demo problem", a: "1" }], exit: [{ q: "Demo exit", a: "1" }],
    } }));
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/lessons`, { waitUntil: "networkidle" });
    const grid = page.locator(".class-super-grid");
    await grid.waitFor({ timeout: 15000 });
    await grid.locator(".dok-grid-row", { hasText: "4.OA" }).locator(".dok-cell").nth(1).click();
    const panel = page.locator(".super-grid-panel");
    await panel.waitFor({ timeout: 10000 });
    // The 4.OA DOK-2 cell is Beginning (red), so the next step is "Reteach".
    const button = panel.getByRole("button", { name: "Reteach" });
    check((await button.count()) === 1, `${tag}: the cell's panel offers the DOK next step "Reteach"`);
    check((await button.getAttribute("class"))?.includes("level-red"), `${tag}: it carries the level's colour (red)`);
    check(!/Plan a pre-teach lesson/.test(await panel.innerText()), `${tag}: the pre-teach wording is gone`);
    // Two graded standards in the cell -> a picker, defaulting to the weakest.
    const picker = panel.getByLabel("Standard to plan a lesson for");
    check((await picker.count()) === 1, `${tag}: a picker chooses the standard in the cluster`);
    const note = (await panel.innerText()).replace(/\s+/g, " ");
    check(/never a student.s name or answer/.test(note), `${tag}: and says what is sent`);

    await button.click();
    const banner = page.locator(".preteach-context");
    await banner.waitFor({ timeout: 10000 });
    const said = (await banner.innerText()).replace(/\s+/g, " ");
    check(/Reteach · Operations [&a][nd]*d? Algebraic Thinking · 4\.OA · DOK 2/.test(said), `${tag}: the builder opens on the reteach ("${said.slice(0, 90)}")`);
    check(/Aimed at: Sign Error \(3\), Other \(1\)/.test(said), `${tag}: aimed at the cell's errors, a typed label only as Other`);
    const gen = page.getByRole("button", { name: /Generate an AI lesson plan/ }).first();
    await gen.scrollIntoViewIfNeeded();
    await gen.click();
    for (let t = 0; t < 100 && !lessonRequest; t++) await page.waitForTimeout(100);
    const body = JSON.stringify(lessonRequest ?? {});
    check(lessonRequest?.mode === "lesson" && lessonRequest.intent === "reteach" && lessonRequest.cluster === "4.OA", `${tag}: a lesson request, intent reteach, cluster 4.OA (${lessonRequest?.intent})`);
    check(JSON.stringify(lessonRequest?.dok) === "[2]", `${tag}: DOK [2]`);
    check(/^4\.OA/.test(lessonRequest?.standard || ""), `${tag}: the cluster's weakest standard by default (${lessonRequest?.standard})`);
    check(JSON.stringify(lessonRequest?.errorTypes) === JSON.stringify([{ name: "Sign Error", count: 3 }, { name: "Other", count: 1 }]), `${tag}: error-type names with counts (${JSON.stringify(lessonRequest?.errorTypes)})`);
    const allowed = ["mode", "standard", "duration", "modality", "text", "framework", "grade", "intent", "cluster", "alsoStandards", "dok", "errorTypes", "lessonPart", "lessonRun"];
    check(Object.keys(lessonRequest ?? {}).every((k) => allowed.includes(k)), `${tag}: nothing else in it (${Object.keys(lessonRequest ?? {}).join(", ")})`);
    check(!names.some((n) => body.includes(n)) && !answers.some((a) => body.includes(JSON.stringify(a))) && !body.includes("forgot to carry"), `${tag}: no student name, no answer, no typed label`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await page.screenshot({ path: join(OUT, `preteach-FAILED-${W}.png`) });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
