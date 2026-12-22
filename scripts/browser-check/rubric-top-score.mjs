// Changing a writing rubric after scores are confirmed (22 Dec 2026 audit), in
// a browser at 390x844 and 1366x768.
//
// Proven when, on a made-up writing test with two confirmed scores out of 4,
// raising the top score to 6 says two scores need confirming again BEFORE
// saving, the save sends them back unconfirmed with their level kept and the
// percentage out of 6, the students' old progress from the test is gone, and
// the scoring buttons then run 0-6. Also: 2 of 3 points on a math answer reads
// "2 of 3", not "2.01 of 3". /api/* mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const SHOTS = process.env.SHOTS || join(OUT, "rubric-top-score");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
mkdirSync(SHOTS, { recursive: true });

const fixture = () => {
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const cls = w.classes[0].id;
  const kids = w.students.filter((s) => s.classId === cls).slice(0, 2);
  const trait = { id: "trait-evidence", name: "Evidence", max: 4, descriptor: "Uses evidence.", standard: "W.4.1" };
  const base = { classId: cls, framework: "Common Core", grade: 4, createdAt: "2026-10-20T00:00:00.000Z", status: "Ready", source: "manual", answerKeyVerified: true, uploadIds: [] };
  const score = (s, level) => ({ id: "wr-" + s.id, studentId: s.id, questionId: trait.id, answer: "", correct: level === 4, match: level * 25, rubricScore: level, misconception: "", confidence: 90, verified: true });
  w.assessments.push({ ...base, id: "w-demo", title: "Opinion essay", subject: "ELA", elaArea: "writing", genre: "opinion", targetStandards: ["W.4.1"], questions: [], rubric: [trait], responses: [score(kids[0], 4), score(kids[1], 3)] });
  const std = w.assessments[0].questions[0].standard;
  w.assessments.push({
    ...base, id: "m-demo", title: "Three point quiz", subject: "Math", targetStandards: [std],
    questions: [{ ...w.assessments[0].questions[0], id: "mq1", number: 1, answer: "12", points: 3, verified: true, excluded: false }],
    responses: [{ id: "mr1", studentId: kids[0].id, questionId: "mq1", answer: "11", finalAnswer: "11", correct: false, match: 67, misconception: "", confidence: 100, verified: true }],
  });
  for (const s of w.students) if (kids.some((k) => k.id === s.id)) s.evidence.push({ id: "w-demo-" + s.id + "-W.4.1", assessmentId: "w-demo", standard: "W.4.1", score: 100, date: "2026-10-21", source: "Opinion essay" });
  return { w, kids };
};

const browser = await chromium.launch({ executablePath: chromiumPath() });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const { w, kids } = fixture();
  let saved = null;
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/workspace", (rt) => {
    if (rt.request().method() === "GET") return rt.fulfill(json({ workspace: saved ?? w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
    const body = rt.request().postDataJSON();
    saved = body.workspace ?? body;
    return rt.fulfill(json({ revision: 8 }));
  });
  await ctx.route("**/api/quota", (rt) => rt.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (rt) => rt.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", (rt) => rt.fulfill(json({ state: null, revision: 0 })));
  const page = await ctx.newPage();
  await page.goto(`${BASE}/assessments?id=w-demo`, { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: /Rubric/ }).click();
  const top = page.getByLabel("Evidence top score");
  await top.waitFor({ timeout: 15000 });
  const notice = page.getByText(/will need confirming again/);
  check((await notice.count()) === 0, `${tag}: nothing is said before anything changes`);
  await top.fill("6");
  check(/^2 confirmed scores will need confirming again/.test(((await notice.count()) ? await notice.first().innerText() : "").trim()), `${tag}: says two confirmed scores are affected before saving`);
  await notice.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, `notice-${tag}.png`) });
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${tag}: no sideways scroll`);
  await page.getByRole("button", { name: /Save rubric/ }).click();
  for (let i = 0; i < 50 && !saved; i++) await page.waitForTimeout(100);
  const a = saved?.assessments?.find((x) => x.id === "w-demo");
  check(a?.rubric?.[0]?.max === 6, `${tag}: the new top score is saved`);
  check(JSON.stringify(a?.responses.map((r) => [r.rubricScore, r.match, r.verified])) === JSON.stringify([[4, 67, false], [3, 50, false]]), `${tag}: levels kept, percentages out of 6, unconfirmed`);
  check(!saved?.students.some((s) => s.evidence.some((e) => e.assessmentId === "w-demo")), `${tag}: the old progress from this test is gone until confirmed`);
  await page.goto(`${BASE}/assessments?id=w-demo&tab=responses&student=${kids[0].id}`, { waitUntil: "networkidle" });
  const row = page.locator(".class-scan-row").filter({ hasText: "Evidence" }).first();
  await row.waitFor({ timeout: 15000 });
  const buttons = (await row.locator(".review-heading-actions button").allInnerTexts()).map((t) => t.trim());
  check(buttons.slice(0, 7).join() === "0,1,2,3,4,5,6", `${tag}: scores run 0 to 6 (${buttons.slice(0, 7).join(" ")})`);

  await page.goto(`${BASE}/assessments?id=m-demo&tab=responses`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Look again/ }).first().click();
  const credit = page.getByText(/2(\.01)? of 3/).first();
  await credit.waitFor({ timeout: 15000 }).catch(() => {});
  const text = (await credit.count()) ? await credit.innerText() : "not shown";
  check(/\b2 of 3/.test(text), `${tag}: 2 of 3 points reads "2 of 3" (${text.slice(0, 40)})`);
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
