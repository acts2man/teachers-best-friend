// The writing trait grid (Michael, 11 Nov 2026, "option A"; review of #217) at
// 390x844 and 1366x768, on a writing test's Class analysis tab, with a class
// and rubric shaped exactly like Michael's PRODUCTION test: California, grade 4,
// ELA, 7 traits on W.4.2.B (x2), W.4.2.E (x2), W.4.4, W.4.9 and L.4.2 (2-point).
//   - score levels 0..max across, each box the count of students at that level,
//     with a level-0 box so a confirmed 0 is shown (B2);
//   - a mixed rubric (the 2-point Conventions beside 4-point traits) lines up,
//     the missing levels shown as disabled cells (B3);
//   - at 390 the level columns are EQUAL width, no horizontal page scroll (B4);
//   - "Reteach this trait" shows on ALL 7 traits -- including the four on the
//     lettered sub-standards W.4.2.B / W.4.2.E, which the catalog has only as
//     the parent W.4.2 -- each lands on a planner with a Generate button, and
//     the reteach URL carries the RESOLVED parent code (the review BLOCKER).
// Must fail on e5de054, where the exact-match gate hid Reteach on the four
// lettered traits. Demo data; /api/* mocked.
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

const resp = (studentId, questionId, rubricScore, max = 4) => ({
  id: studentId + questionId, studentId, questionId, answer: "", correct: rubricScore >= max,
  misconception: "", confidence: 100, verified: true, rubricScore,
  match: Math.round((rubricScore / max) * 100),
});

// Michael's rubric: 7 traits, each on a real grade-4 California ELA standard.
// The four lettered sub-standards (W.4.2.B/E) resolve to their parent W.4.2,
// which the catalog has; W.4.4/W.4.9/L.4.2 are exact. `resolved` is the catalog
// code the reteach URL must carry.
const TRAITS = [
  { id: "t1", name: "Focus", standard: "W.4.2.B", resolved: "W.4.2", max: 4, descriptor: "Groups related information in paragraphs" },
  { id: "t2", name: "Organization", standard: "W.4.2.B", resolved: "W.4.2", max: 4, descriptor: "Links ideas within and across categories" },
  { id: "t3", name: "Elaboration", standard: "W.4.2.E", resolved: "W.4.2", max: 4, descriptor: "Uses precise language and domain vocabulary" },
  { id: "t4", name: "Development", standard: "W.4.2.E", resolved: "W.4.2", max: 4, descriptor: "Develops the topic with facts and details" },
  { id: "t5", name: "Clarity", standard: "W.4.4", resolved: "W.4.4", max: 4, descriptor: "Produces clear and coherent writing" },
  { id: "t6", name: "Evidence", standard: "W.4.9", resolved: "W.4.9", max: 4, descriptor: "Draws evidence from literary or informational texts" },
  { id: "t7", name: "Conventions", standard: "L.4.2", resolved: "L.4.2", max: 2, descriptor: "Spelling, capitalization and punctuation" },
];
// Two traits whose standard is NOT in the catalog: an empty one, and "W.4.2b"
// (lower-case, no dot -- a malformed code the resolver cannot resolve to the
// catalog's W.4.2). Each must offer the NOTE, not a Reteach button.
const NO_CATALOG = [
  { id: "t8", name: "Handwriting", standard: "", max: 4, descriptor: "Forms letters clearly" },
  { id: "t9", name: "Neatness", standard: "W.4.2b", max: 4, descriptor: "Keeps the page tidy" },
];

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  // Michael's class: California, grade 4. The catalog the reteach gate reads is
  // computed from the ASSESSMENT's grade+framework, so both are set here.
  w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage", framework: "California", grade: 4 }));
  const cls = w.classes[0];
  const roster = w.students.filter((s) => s.classId === cls.id).slice(0, 5);
  const [a0, a1, a2, a3, a4] = roster;
  const writing = {
    id: "writing-demo", classId: cls.id, title: "Informative essay", subject: "ELA", elaArea: "writing",
    grade: 4, framework: "California", createdAt: "2026-11-11T00:00:00Z", status: "Ready",
    uploadIds: [], source: "manual", targetStandards: [], questions: [],
    rubric: [...TRAITS, ...NO_CATALOG].map((t) => ({ id: t.id, name: t.name, max: t.max, descriptor: t.descriptor, standard: t.standard })),
    responses: [
      // Focus: one 0, two 2s, two 4s -> level-0 box has 1, box counts sum to 5.
      resp(a0.id, "t1", 0), resp(a1.id, "t1", 2), resp(a2.id, "t1", 2), resp(a3.id, "t1", 4), resp(a4.id, "t1", 4),
      resp(a0.id, "t2", 3), resp(a1.id, "t2", 2),
      resp(a0.id, "t3", 2), resp(a1.id, "t3", 3),
      resp(a0.id, "t4", 2),
      resp(a0.id, "t5", 3),
      resp(a0.id, "t6", 1),
      resp(a0.id, "t7", 1, 2), resp(a1.id, "t7", 2, 2), // 2-point trait
      // The no-catalog traits need a scored cell to tap.
      resp(a0.id, "t8", 2), resp(a0.id, "t9", 3),
    ],
  };
  const focusZeroStudent = a0.name;
  w.assessments = [writing, ...w.assessments];
  const analysisUrl = `${BASE}/assessments?id=writing-demo&tab=analysis`;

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
    await page.goto(analysisUrl, { waitUntil: "networkidle" });
    const grid = page.locator(".writing-trait-grid-panel");
    check(await grid.isVisible(), `${tag}: the writing trait grid shows on the analysis tab`);

    // B2: the level-0 box exists and counts the one 0 score (Focus).
    const lvl0 = page.getByRole("button", { name: /Focus, level 0 of 4: 1 student/ });
    check(await lvl0.isVisible(), `${tag}: Focus has a level-0 box counting the 0 score`);

    // Tapping the level-0 box: the panel banner reads "Level 0 of 4" and lists
    // the one student scored at level 0.
    await lvl0.click();
    const lvl0Panel = page.locator(".dok-cell-panel").last();
    await lvl0Panel.waitFor({ timeout: 8000 });
    const lvl0Text = (await lvl0Panel.innerText()).replace(/\s+/g, " ");
    check(/Level 0 of 4/.test(lvl0Text), `${tag}: the level-0 panel banner reads "Level 0 of 4"`);
    check(
      (await lvl0Panel.locator(".trait-cell-students").innerText()).includes(focusZeroStudent),
      `${tag}: the panel lists the student at level 0`,
    );
    await page.keyboard.press("Escape").catch(() => {});

    // B3: the 2-point trait (Conventions) shows disabled cells and its own "of 2".
    const disabled = page.locator(".writing-trait-grid .dok-cell.level-disabled");
    check((await disabled.count()) >= 2, `${tag}: the 2-point trait's missing levels render as disabled cells (${await disabled.count()})`);
    check(/of 2/.test(await grid.innerText()), `${tag}: the 2-point trait shows its own "of 2"`);

    // B4 (phone): equal-width level columns, no sideways scroll.
    if (W === 390) {
      const row = page.locator(".writing-trait-grid .dok-grid-row").first();
      const widths = await row.locator(".dok-cell").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
      const equal = widths.length >= 5 && widths.every((x) => Math.abs(x - widths[0]) <= 2);
      check(equal, `${tag}: the level columns are equal width [${widths.join(",")}]`);
      const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      check(noHScroll, `${tag}: no horizontal page scroll`);
    }

    // BLOCKER: Reteach shows on ALL 7 traits, each lands on a planner carrying
    // the RESOLVED parent code (W.4.2.B/E -> W.4.2; the rest exact).
    for (const t of TRAITS) {
      await page.goto(analysisUrl, { waitUntil: "networkidle" });
      const traitRow = page.getByRole("group", { name: t.name });
      await traitRow.first().waitFor({ timeout: 8000 });
      // Tap the first scored (clickable) cell in this trait's row.
      const cell = traitRow.locator('.dok-cell[role="button"]').first();
      await cell.click();
      const panel = page.locator(".dok-cell-panel").last();
      const reteach = panel.getByRole("button", { name: "Reteach this trait" });
      const shown = await reteach.isVisible().catch(() => false);
      check(shown, `${tag}: ${t.name} (${t.standard}) offers Reteach`);
      if (!shown) continue;
      // The panel names the resolved code; a lettered trait also shows its own.
      const ptext = (await panel.innerText()).replace(/\s+/g, " ");
      check(ptext.includes("Builds a lesson for " + t.resolved), `${tag}: ${t.name} panel shows the resolved code ${t.resolved}`);
      if (t.resolved !== t.standard)
        check(ptext.includes("your rubric: " + t.standard), `${tag}: ${t.name} panel shows the rubric's own code ${t.standard}`);
      await reteach.click();
      await page.waitForURL(/\/lessons\?/, { timeout: 8000 });
      const url = page.url();
      check(url.includes("standard=" + t.resolved), `${tag}: ${t.name} reteach URL carries the resolved code standard=${t.resolved}`);
      check(new RegExp("[?&]trait=" + t.name).test(url), `${tag}: ${t.name} reteach URL carries the trait`);
      // The tapped level, the trait's max, and the rubric's description ride the
      // URL (what the planner sends to the AI); never a per-level count list.
      check(/[?&]traitLevel=\d/.test(url), `${tag}: ${t.name} reteach URL carries traitLevel`);
      check(new RegExp("[?&]traitMax=" + t.max).test(url), `${tag}: ${t.name} reteach URL carries traitMax=${t.max}`);
      check(/[?&]traitDesc=\w/.test(url), `${tag}: ${t.name} reteach URL carries traitDesc`);
      check(!/traitCounts/.test(url), `${tag}: ${t.name} reteach URL has no per-level counts`);
      // The planner is not a dead end: it has a Generate button for the code.
      const generate = page.getByRole("button", { name: /Generate an AI lesson plan/ });
      await generate.first().waitFor({ timeout: 8000 });
      check(await generate.first().isVisible(), `${tag}: ${t.name} lands on a planner with a Generate button`);
    }

    // No student name anywhere in the last reteach URL.
    check(!roster.some((s) => page.url().includes(encodeURIComponent(s.name)) || page.url().includes(s.name)), `${tag}: no student name in the reteach URL`);
    // The planner note is prefilled from the trait, with no per-level count list.
    const notes = await page.locator("textarea").first().inputValue().catch(() => "");
    check(!/\d+ at level \d+\s*(?:,|and)/.test(notes) && !/\b\d+\s+students\b/.test(notes), `${tag}: the note carries no per-level count list`);

    // A trait whose standard is not in the catalog (empty, or the malformed
    // "W.4.2b") shows the note and offers NO Reteach button -- not a dead-end
    // planner with no Generate (the B5 dead-end guard).
    for (const t of NO_CATALOG) {
      await page.goto(analysisUrl, { waitUntil: "networkidle" });
      const traitRow = page.getByRole("group", { name: t.name });
      await traitRow.first().waitFor({ timeout: 8000 });
      await traitRow.locator('.dok-cell[role="button"]').first().click();
      const panel = page.locator(".dok-cell-panel").last();
      await panel.waitFor({ timeout: 8000 });
      const ptext = (await panel.innerText()).replace(/\s+/g, " ");
      check(/no standard in your catalog/.test(ptext), `${tag}: ${t.name} (${t.standard || "no standard"}) shows the no-catalog note`);
      check(!(await panel.getByRole("button", { name: "Reteach this trait" }).count()), `${tag}: ${t.name} offers no Reteach button`);
    }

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
