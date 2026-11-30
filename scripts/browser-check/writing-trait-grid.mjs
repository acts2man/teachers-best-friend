// The writing trait grid (Michael, 11 Nov 2026, "option A"; review of #217) at
// 390x844 and 1366x768, on a writing test's Class analysis tab:
//   - score levels 0..max across, each box the count of students at that level,
//     with a level-0 box so a confirmed 0 is shown (B2);
//   - a mixed rubric (a 2-point trait beside 4-point ones) lines up, the
//     missing levels shown as disabled cells (B3);
//   - at 390 the level columns are EQUAL width, no horizontal page scroll (B4);
//   - "Reteach this trait" is offered only when the trait's standard is in the
//     catalog, and opens the planner with a Generate button, carrying the
//     trait/level/rubric-desc and NO per-level counts or student names (B1/B5);
//   - a trait whose standard is not in the catalog shows a note, not a dead end.
// Demo data; /api/* mocked.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = process.env.CHROMIUM || "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const resp = (studentId, questionId, rubricScore) => ({
  id: studentId + questionId, studentId, questionId, answer: "", correct: rubricScore >= 4,
  misconception: "", confidence: 100, verified: true, rubricScore,
  match: Math.round((rubricScore / 4) * 100),
});

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const cls = w.classes[0];
  const roster = w.students.filter((s) => s.classId === cls.id).slice(0, 5);
  const [a0, a1, a2, a3, a4] = roster;
  // RI.4.2/RL.4.1/RI.4.4 are grade-4 ELA standards in the catalog (found case);
  // "" is a photo-read trait with no standard (not-found case).
  const writing = {
    id: "writing-demo", classId: cls.id, title: "Opinion essay", subject: "ELA", elaArea: "writing",
    grade: cls.grade, framework: cls.framework, createdAt: "2026-11-11T00:00:00Z", status: "Ready",
    uploadIds: [], source: "manual", targetStandards: [], questions: [],
    rubric: [
      { id: "t1", name: "Answer", max: 4, descriptor: "States a clear claim", standard: "RI.4.2" },
      { id: "t2", name: "Craft", max: 4, descriptor: "Elaborates with detail", standard: "RL.4.1" },
      { id: "t3", name: "Conventions", max: 2, descriptor: "Spelling and punctuation", standard: "RI.4.4" },
      { id: "t4", name: "Voice", max: 4, descriptor: "A clear voice", standard: "" },
    ],
    responses: [
      // Answer: one 0, two 2s, two 4s -> level-0 box has 1, box counts sum to 5.
      resp(a0.id, "t1", 0), resp(a1.id, "t1", 2), resp(a2.id, "t1", 2), resp(a3.id, "t1", 4), resp(a4.id, "t1", 4),
      resp(a0.id, "t2", 3), resp(a1.id, "t2", 3),
      resp(a0.id, "t3", 1), resp(a1.id, "t3", 2), // 2-point trait
      resp(a0.id, "t4", 1), // Voice (no standard) has a scored box to tap
    ],
  };
  w.assessments = [writing, ...w.assessments];

  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/workspace", (r) =>
    r.request().method() === "GET"
      ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }))
      : r.fulfill(json({ revision: 8 })),
  );
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 5000, used: 5, remaining: 4995, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));

  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=analysis`, { waitUntil: "networkidle" });
    const grid = page.locator(".writing-trait-grid-panel");
    check(await grid.isVisible(), `${tag}: the writing trait grid shows on the analysis tab`);

    // B2: the level-0 box exists and counts the one 0 score.
    const lvl0 = page.getByRole("button", { name: /Answer, level 0 of 4: 1 student/ });
    check(await lvl0.isVisible(), `${tag}: Answer has a level-0 box counting the 0 score`);

    // B3: the 2-point trait shows disabled cells for the levels it doesn't have.
    const disabled = page.locator(".writing-trait-grid .dok-cell.level-disabled");
    check((await disabled.count()) >= 2, `${tag}: the 2-point trait's missing levels render as disabled cells (${await disabled.count()})`);
    check(/of 2/.test(await grid.innerText()), `${tag}: the 2-point trait shows its own "of 2"`);

    // B4 (phone): the level columns are equal width, and the page does not scroll sideways.
    if (W === 390) {
      const row = page.locator(".writing-trait-grid .dok-grid-row").first();
      const widths = await row.locator(".dok-cell").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
      const equal = widths.length >= 5 && widths.every((x) => Math.abs(x - widths[0]) <= 2);
      check(equal, `${tag}: the level columns are equal width [${widths.join(",")}]`);
      const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      check(noHScroll, `${tag}: no horizontal page scroll`);
    }

    // B5 not-found: Voice (standard "") offers no Reteach, a note instead.
    const voice0 = page.getByRole("button", { name: /Voice, level 1 of 4: 1 student/ });
    await voice0.click();
    let panel = page.locator(".dok-cell-panel").last();
    await panel.getByText("Next step").waitFor({ timeout: 8000 });
    check(!(await panel.getByRole("button", { name: "Reteach this trait" }).isVisible().catch(() => false)), `${tag}: Voice (no catalog standard) offers no Reteach`);
    check(/no standard in your catalog/.test(await panel.innerText()), `${tag}: it explains why, instead of a dead end`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // B5 found + B1: Answer (RI.4.2 in catalog), tap the level-0 box -> Reteach.
    await lvl0.click();
    panel = page.locator(".dok-cell-panel").last();
    await panel.getByText("Students at this level").waitFor({ timeout: 8000 });
    check(panel.locator(".trait-cell-students").first() && /(\w)/.test(await panel.innerText()), `${tag}: the panel lists the student at level 0`);
    const reteach = panel.getByRole("button", { name: "Reteach this trait" });
    check(await reteach.isVisible(), `${tag}: Answer (catalog standard) offers Reteach`);
    await reteach.click();
    await page.waitForURL(/\/lessons\?/, { timeout: 8000 });
    const url = page.url();
    check(/[?&]trait=Answer/.test(url) && /[?&]traitLevel=0/.test(url) && /[?&]traitMax=4/.test(url), `${tag}: the planner URL carries trait/level/max`);
    check(/[?&]traitLevelName=/.test(url) && /[?&]traitDesc=/.test(url), `${tag}: and the level name and rubric descriptor`);
    check(!/traitCounts/.test(url), `${tag}: and NO per-level counts`);
    check(!roster.some((s) => url.includes(encodeURIComponent(s.name)) || url.includes(s.name)), `${tag}: no student name in the reteach URL`);
    // The planner actually has a Generate button (not a dead end), and the banner.
    const generate = page.getByRole("button", { name: /Generate an AI lesson plan/ });
    await generate.first().waitFor({ timeout: 8000 });
    check(await generate.first().isVisible(), `${tag}: the planner shows a Generate button for the trait's standard`);
    const banner = page.locator(".reteach-context", { hasText: "Writing trait" }).first();
    await banner.waitFor({ timeout: 8000 });
    check(/Writing trait[\s\S]*Answer[\s\S]*level 0 of 4/.test(await banner.innerText()), `${tag}: the planner shows the trait reteach banner at level 0`);
    const notes = await page.locator("textarea").first().inputValue().catch(() => "");
    check(/Answer/.test(notes) && !/\d+ at level \d+/.test(notes), `${tag}: the note is prefilled from the trait, with no per-level counts`);

    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
    await page.screenshot({ path: join(OUT, `writing-trait-grid-${W}.png`) });
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
    await page.screenshot({ path: join(OUT, `writing-trait-grid-FAILED-${W}.png`) });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
