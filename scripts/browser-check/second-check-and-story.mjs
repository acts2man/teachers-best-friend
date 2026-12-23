// Troy, 22 Dec 2026 (GRADE-16, 17, 20), in a browser at 390x844 and 1366x768.
//
// Proven when: a generated math lesson has its questions solved again without
// the printed answers being sent, a disagreement is named beside the answer,
// saved with the plan and gone once the answer is corrected; the lesson is on
// screen and can be saved before a slow check is back; a check that fails says so,
// for a lesson and for an added question, and keeps both; a lesson for one student sends the kind of
// mistake and nothing that says whose; and a writing test keeps the question and
// story through a save and a reload.
// Seeded demo data only; /api/* is mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");
const SHOTS = process.env.SHOTS || join(OUT, "second-check");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [], fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
mkdirSync(SHOTS, { recursive: true });
const CODE = "4.OA.A.3";
const flow = { materials: ["Paper"], phases: [{ time: "5 min", name: "Launch", text: "Start." }] };
const lesson = {
  objective: "Solve two-step problems.", ...flow,
  practice: [{ q: "4 bags hold 6 pencils each. 5 are given away. How many are left?", a: "18 pencils" }, { q: "What is 6 × 7?", a: "42" }],
  exit: [{ q: "3 boxes hold 8 books each. How many books?", a: "24 books" }],
  game: { title: "Relay", materials: ["Cones"], steps: ["Run"], connection: "Practice." },
  performanceTask: { title: "Trip", minutes: 18, groupSize: "3", scenario: "Plan.", steps: ["Plan"], success: ["Correct"] },
};
const seed = () => {
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  return w;
};

const browser = await chromium.launch({ executablePath: chromiumPath() });
async function open(W, H, workspace, url, solve = { answers: [{ questionId: "1", answer: "19" }, { questionId: "2", answer: "42" }, { questionId: "3", answer: "24 books" }] }) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const seen = { asked: [], saved: null };
  let now = workspace, revision = 7;
  await ctx.route("**/api/workspace", (r) => {
    if (r.request().method() === "GET") return r.fulfill(json({ workspace: now, revision, aiReady: true, authProvider: "supabase", impersonating: null }));
    now = seen.saved = JSON.parse(r.request().postData()).workspace;
    return r.fulfill(json({ revision: ++revision }));
  });
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/analyze", async (r) => {
    const p = JSON.parse(r.request().postData() || "{}");
    seen.asked.push(p);
    if (p.mode === "key_check" && solve?.wait) await new Promise((done) => setTimeout(done, solve.wait));
    if (p.lessonPart === "question") return r.fulfill(json({ result: { q: "What is 7 + 8?", a: "15" } }));
    if (p.mode === "key_check") return r.fulfill(solve ? json({ result: solve }) : json({ error: "Not now" }, 422));
    return r.fulfill(json({ result: p.lessonPart === "flow" ? flow : lesson }));
  });
  const page = await ctx.newPage();
  await page.goto(BASE + url, { waitUntil: "networkidle" });
  return { ctx, page, seen };
}

for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  {
    const { ctx, page, seen } = await open(W, H, seed(), `/lessons?standard=${CODE}`);
    await page.getByRole("button", { name: "Generate an AI lesson plan" }).click();
    await page.locator(".lesson-generated-in").waitFor({ timeout: 20000 });
    const sent = seen.asked.filter((p) => p.mode === "key_check");
    check(sent.length === 1 && sent[0].problems.length === 3 && !/18 pencils|24 books/.test(JSON.stringify(sent[0])), `${tag}: the questions are sent once, without the printed answers`);
    check(!("mistakes" in seen.asked[0]), `${tag}: a whole-class lesson names no one's mistakes`);
    await page.getByRole("tab", { name: "Targeted practice" }).click();
    await page.getByText("Show teacher answer key").click();
    await page.locator(".slip-note").first().waitFor({ timeout: 10000 });
    const said = await page.locator(".slip-note").allInnerTexts();
    check(said.length === 2 && /practice question 1/.test(said[0]) && said[1] === "Check this answer: a second AI check got 19. Either one could be wrong.", `${tag}: ${JSON.stringify(said)}`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: nothing runs off the side`);
    await page.screenshot({ path: join(SHOTS, `note-${W}.png`), fullPage: true });
    await page.getByRole("button", { name: "Save to lesson plans" }).first().click();
    await page.waitForFunction(() => true); await page.waitForTimeout(800);
    check(seen.saved?.lessons[0]?.custom.practice[0].check === "19", `${tag}: the check is saved with the plan`);
    await page.goto(`${BASE}/lessons?lesson=${seen.saved?.lessons[0]?.id}`, { waitUntil: "networkidle" });
    await page.locator(".lesson-slips").waitFor({ timeout: 10000 }).catch(() => {});
    check((await page.locator(".lesson-slips").count()) === 1, `${tag}: and is there when the plan is opened again`);
    await page.getByRole("button", { name: /^Edit/ }).first().click();
    await page.getByLabel("Targeted practice answer 1").fill("19 pencils");
    check((await page.locator(".slip-note").count()) === 0, `${tag}: corrected under Edit, the note goes`);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(W, H, seed(), `/lessons?standard=${CODE}`, null);
    await page.getByRole("button", { name: "Generate an AI lesson plan" }).click();
    await page.locator(".lesson-generated-in").waitFor({ timeout: 20000 });
    check(await page.getByText("weren’t checked a second time").first().waitFor({ timeout: 5000 }).then(() => true, () => false), `${tag}: a second check that failed is said`);
    check((await page.locator(".slip-note").count()) === 0 && (await page.getByText("Solve two-step problems.").count()) > 0, `${tag}: and the lesson is kept`);
    await page.getByRole("tab", { name: "Targeted practice" }).click();
    await page.locator(".practice-actions").getByRole("button", { name: "Add question" }).click();
    await page.getByText("What is 7 + 8?").waitFor({ timeout: 10000 });
    check(await page.getByText("wasn’t checked a second time").first().waitFor({ timeout: 5000 }).then(() => true, () => false), `${tag}: so is one that failed for an added question, which is kept`);
    await ctx.close();
  }
  {
    // The check takes 5 seconds: the lesson does not wait for it.
    const { ctx, page, seen } = await open(W, H, seed(), `/lessons?standard=${CODE}`, { wait: 5000, answers: [{ questionId: "1", answer: "19" }, { questionId: "2", answer: "42" }, { questionId: "3", answer: "24" }] });
    await page.getByRole("button", { name: "Generate an AI lesson plan" }).click();
    await page.locator(".lesson-generated-in").waitFor({ timeout: 20000 });
    check((await page.locator(".lesson-checking").count()) === 1 && (await page.locator(".slip-note").count()) === 0, `${tag}: the lesson is on screen while its answers are being checked`);
    await page.getByRole("button", { name: "Save to lesson plans" }).first().click();
    await page.waitForTimeout(800);
    const id = seen.saved?.lessons[0]?.id;
    check(!!id && !seen.saved.lessons[0].custom.practice[0].check, `${tag}: and can be saved before the check is back`);
    await page.getByRole("button", { name: /Open lesson/ }).first().click();
    await page.locator(".lesson-slips").waitFor({ timeout: 12000 }).catch(() => {});
    check((await page.locator(".lesson-slips").count()) === 1 && (await page.locator(".lesson-checking").count()) === 0, `${tag}: the note reaches the saved plan the teacher has open`);
    await page.getByRole("button", { name: "Update saved plan" }).first().click();
    await page.waitForTimeout(800);
    check(seen.saved?.lessons.find((l) => l.id === id)?.custom.practice[0].check === "19" && seen.saved.lessons.length === seen.saved.lessons.filter((l, i, all) => all.findIndex((x) => x.id === l.id) === i).length, `${tag}: and is kept when the plan is updated`);
    await ctx.close();
  }
  {
    // Saved, and the teacher is on the saved plans when the check comes back.
    const { ctx, page } = await open(W, H, seed(), `/lessons?standard=${CODE}`, { wait: 4000, answers: [{ questionId: "1", answer: "19" }, { questionId: "2", answer: "42" }, { questionId: "3", answer: "24" }] });
    await page.getByRole("button", { name: "Generate an AI lesson plan" }).click();
    await page.locator(".lesson-generated-in").waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "Save to lesson plans" }).first().click();
    check(await page.getByText(/One printed answer in .* may be wrong.*4 bags hold 6 pencils/).first().waitFor({ timeout: 10000 }).then(() => true, () => false), `${tag}: a wrong answer found after moving on is still said`);
    await page.getByRole("button", { name: /Open lesson/ }).first().click();
    check(await page.locator(".lesson-slips").waitFor({ timeout: 5000 }).then(() => true, () => false), `${tag}: and opening the plan shows which`);
    await ctx.close();
  }
  {
    const w = seed();
    const math = w.assessments.find((a) => a.id === "math-demo");
    const q = math.questions.find((x) => x.standard === CODE);
    const [s1, s2] = w.students.filter((s) => s.classId === math.classId);
    const wrong = (s, errorType) => ({ id: "r" + s.id, studentId: s.id, questionId: q.id, answer: "PRIVATE", finalAnswer: "PRIVATE", match: 0, correct: false, verified: true, confidence: 100, misconception: "", errorType });
    math.responses = [...math.responses.filter((r) => r.questionId !== q.id), wrong(s1, "Sign Error"), wrong(s2, "Reversed Numbers")];
    const { ctx, page, seen } = await open(W, H, w, `/lessons?standard=${CODE}&assessment=math-demo&student=${s1.id}`);
    const line = await page.locator(".lesson-mistakes").innerText().catch(() => "");
    check(/Sign Error/.test(line) && !/Reversed/.test(line), `${tag}: the teacher sees what the lesson is aimed at: ${line}`);
    await page.screenshot({ path: join(SHOTS, `student-${W}.png`), fullPage: true });
    await page.getByRole("button", { name: "Generate an AI lesson plan" }).click();
    await page.locator(".lesson-generated-in").waitFor({ timeout: 20000 });
    const asked = seen.asked.filter((p) => p.mode === "lesson");
    check(asked.length === 3 && asked.every((p) => JSON.stringify(p.mistakes) === '["Sign Error"]'), `${tag}: all three versions carry the kind of mistake`);
    check(!seen.asked.some((p) => JSON.stringify(p).includes(s1.name) || JSON.stringify(p).includes(s1.id) || JSON.stringify(p).includes("PRIVATE")), `${tag}: no name, identifier or answer is sent`);
    await ctx.close();
  }
  {
    const w = seed();
    const ela = w.assessments.find((a) => a.id === "ela-demo");
    w.assessments.push({ ...ela, id: "essay", title: "The Seed Jar", elaArea: "writing", genre: "response", questions: [], responses: [], passage: "Nadia found a jar of seeds.", uploadIds: [], assignmentUploadIds: [], answerKeyUploadIds: [], studentUploadIds: {}, rubric: [{ id: "t", name: "Answer", max: 4, descriptor: "Answers the question.", standard: "W.4.1" }] });
    const { ctx, page, seen } = await open(W, H, w, "/assessments?id=essay");
    await page.getByLabel("The question students answered").fill("How does Nadia change?");
    await page.getByRole("button", { name: "Save question" }).click();
    await page.waitForTimeout(800);
    check(seen.saved?.assessments.find((a) => a.id === "essay")?.passage === "Question: How does Nadia change?\n\nNadia found a jar of seeds.", `${tag}: the question is saved beside the story`);
    await page.reload({ waitUntil: "networkidle" });
    check((await page.getByLabel("The question students answered").inputValue()) === "How does Nadia change?", `${tag}: and is there after a reload`);
    await page.getByText("Read or edit the story").click();
    check((await page.getByLabel("The story", { exact: true }).inputValue()) === "Nadia found a jar of seeds.", `${tag}: the story does not show the question`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: the panel fits`);
    await page.screenshot({ path: join(SHOTS, `story-${W}.png`), fullPage: true });
    await ctx.close();
  }
}
await browser.close();
for (const m of pass) console.log("  OK   " + m);
for (const m of fail) console.log("  FAIL " + m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
