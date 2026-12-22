// A writing score reads at its rubric's level in a student's history (Troy, 22
// Dec 2026: "Match the rubric everywhere"): a trait scored 2 of 4 is "2.0 / 4"
// and Approaching on the student page, the heat map and the groups, as on the
// class card, where it read 50% and Beginning. Also here: class analysis names
// a standard it leaves out, and a grid box's name starts with the words on it.
// 390x844 and 1366x768. Demo data; /api/* mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const pass = [], fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage", framework: "California", grade: 4 }));
const cls = w.classes[0];
const [kid] = w.students.filter((s) => s.classId === cls.id);
const essay = (n) => ({
  id: "essay" + n, classId: cls.id, title: "Essay " + n, subject: "ELA", elaArea: "writing", grade: 4, framework: "California",
  createdAt: "2026-11-0" + n + "T00:00:00Z", dateGiven: "2026-11-0" + n, status: "Ready", uploadIds: [], source: "manual",
  targetStandards: [], questions: [],
  rubric: [
    { id: "a", name: "Clarity", max: 4, descriptor: "Clear", standard: "W.4.4" },
    { id: "b", name: "Focus", max: 4, descriptor: "Groups ideas", standard: "W.4.2.B" },
  ],
  responses: ["a", "b"].map((q) => ({ id: q + n, studentId: kid.id, questionId: q, answer: "", correct: false, misconception: "", confidence: 100, verified: true, rubricScore: 2, match: 50 })),
});
const essays = [1, 2, 3].map(essay);
const quiz = {
  ...essays[0], id: "quiz", title: "Quiz", subject: "Math", elaArea: undefined, rubric: undefined, answerKeyVerified: true,
  questions: ["4.OA.A.3", "9.XX.1"].map((standard, i) => ({
    id: "q" + i, number: i + 1, text: "Q", answer: "4", standard, skill: "", dok: 1, costa: 1, alignment: 90, confidence: 90, verified: true, excluded: false, reasoning: "", improvement: "",
  })),
  responses: ["q0", "q1"].map((q) => ({ id: q, studentId: kid.id, questionId: q, answer: "3", correct: false, misconception: "", confidence: 100, verified: true, match: 0 })),
};
w.assessments = [...essays, quiz];
w.students = w.students.map((s) => ({
  ...s,
  evidence: s.id !== kid.id ? [] : essays.flatMap((a) => a.rubric.map((d) => ({ id: a.id + d.id, assessmentId: a.id, standard: d.standard, score: 50, date: a.dateGiven, source: a.title }))),
}));

const browser = await chromium.launch({ executablePath: chromiumPath() });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/**", (r) => r.fulfill(json({})));
  await ctx.route("**/api/workspace", (r) => r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 5000, used: 5, remaining: 4995, can_scan: true })));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/students?id=${kid.id}&standard=W.4.4`);
    const stat = page.locator(".trajectory-stat");
    await stat.waitFor({ timeout: 10000 });
    const head = (await stat.innerText()).replace(/\s+/g, " ");
    check(/2\.0 ?\/ 4 Approaching/.test(head), `${tag}: the headline reads "${head}"`);
    for (const code of ["W.4.4", "W.4.2.B"]) {
      const row = page.locator(".mastery-standard", { hasText: code + " ·" });
      const said = (await row.innerText()).replace(/\s+/g, " ");
      // A phone's row has no room for the level's name; its colour carries it.
      check(/2\.0 \/ 4/.test(said) && (W < 700 || /Approaching/.test(said)) && !/50%|Beginning/.test(said) && (await row.locator(".level-yellow").count()) === 1, `${tag}: ${code}'s row agrees ("${said}")`);
    }
    await page.locator(".mastery-standard", { hasText: "W.4.2.B ·" }).click();
    check(/2\.0 \/ 4/.test(await page.locator(".evidence-list").innerText()), `${tag}: a trait on a standard outside the class's list opens`);
    check((await page.locator(".trajectory-panel .method-note").innerText()).includes("Writing and Standards-Based tests keep their 0–4 levels"), `${tag}: the note says how writing is read`);
    const overall = await page.locator(".panel", { has: page.getByRole("heading", { name: "Overall progress" }) }).last().innerText();
    check(/60%/.test(overall) && !/50%/.test(overall) && /a 2 as 60%/.test(overall), `${tag}: Overall progress counts it at the same level`);
    await page.screenshot({ path: join(OUT, `writing-history-${W}.png`), fullPage: true });

    await page.getByRole("button", { name: /Record evidence/ }).first().click();
    check(/W\.4\.2\.B/.test(await page.getByRole("dialog").innerText()), `${tag}: recording evidence there names the standard it goes to`);

    await page.goto(`${BASE}/diagnostics`);
    await page.getByRole("tab", { name: "Standards heatmap" }).click();
    const cell = page.locator(".heat-cell", { hasText: "2.0 / 4" }).first();
    await cell.waitFor({ timeout: 8000 });
    check(/2\.0 out of 4/.test(await cell.getAttribute("aria-label")), `${tag}: the heat map shows it, and says it aloud`);
    check(await cell.locator(".level-yellow").count() === 1, `${tag}: in Approaching's colour`);

    await page.goto(`${BASE}/assessments?id=quiz&tab=analysis`);
    const note = page.getByText(/Not included: 1 question on 9\.XX\.1/);
    await note.waitFor({ timeout: 8000 });
    check(await note.isVisible(), `${tag}: class analysis names the standard it leaves out`);
    const box = page.locator(".dok-grid-row .dok-cell[role=button]").first();
    const seen = (await box.locator(":scope > :not(.sr-only)").allInnerTexts()).join(" ").replace(/\s+/g, " ").trim();
    check((await page.getByRole("button", { name: seen }).count()) > 0, `${tag}: a grid box answers to the words on it ("${seen}")`);
    check(/^DOK 1 /.test(seen), `${tag}: and its name says which DOK level, where the column heading shows it too`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: nothing scrolls sideways`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
    await page.screenshot({ path: join(OUT, `writing-history-FAILED-${W}.png`) });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
