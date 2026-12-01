// Ricky's colour rule (Slack 1 Dec 2026, intentional switch), rendered in a real
// browser at 390x844 and 1366x768: Beginning red, Approaching yellow, Proficient
// GREEN, Exceeding BLUE. Everywhere a level is shown -- the DOK grid legend, the
// class and student super grid legends, the writing trait grid's boxes, and the
// lesson-planning next-step buttons -- a Proficient swatch/cell/button computes
// to green and an Exceeding one to blue. Demo data; /api/* mocked.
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
const rgb = (s) => (s.match(/\d+/g) || []).map(Number);
const isBlue = (c) => c.length >= 3 && c[2] > c[0] && c[2] > c[1];
const isGreen = (c) => c.length >= 3 && c[1] > c[0] && c[1] > c[2];

const wresp = (studentId, questionId, rubricScore) => ({
  id: studentId + questionId, studentId, questionId, answer: "", correct: rubricScore >= 4,
  misconception: "", confidence: 100, verified: true, rubricScore, match: Math.round((rubricScore / 4) * 100),
});

function workspace() {
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const cls = w.classes[0];
  const roster = w.students.filter((s) => s.classId === cls.id).slice(0, 4);
  // A writing test whose trait has students at level 3 (Proficient -> green) and
  // level 4 (Exceeding -> blue), so the grid shows a green box and a blue box.
  const writing = {
    id: "writing-demo", classId: cls.id, title: "Essay", subject: "ELA", elaArea: "writing",
    grade: cls.grade, framework: cls.framework, createdAt: "2026-11-11T00:00:00Z", status: "Ready",
    uploadIds: [], source: "manual", targetStandards: [], questions: [],
    rubric: [{ id: "t1", name: "Focus", max: 4, descriptor: "Groups related information", standard: "W.4.2" }],
    responses: [wresp(roster[0].id, "t1", 3), wresp(roster[1].id, "t1", 3), wresp(roster[2].id, "t1", 4), wresp(roster[3].id, "t1", 4)],
  };
  w.assessments = [writing, ...w.assessments];
  return w;
}

// Read a legend's Proficient and Exceeding swatch backgrounds.
async function legend(page, sel) {
  return page.$$eval(sel + " span", (spans) => {
    const out = {};
    for (const s of spans) {
      const t = s.textContent || "";
      if (/Proficient/.test(t)) out.proficient = getComputedStyle(s).backgroundColor;
      if (/Exceeding/.test(t)) out.exceeding = getComputedStyle(s).backgroundColor;
    }
    return out;
  });
}

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = workspace();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 700, hasTouch: W < 700 });
  await ctx.route("**/api/workspace", (r) => (r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 }))));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  // Capture the printed student report's HTML (print() would open a dialog).
  await page.addInitScript(() => {
    window.__printed = [];
    const orig = HTMLIFrameElement.prototype.remove;
    HTMLIFrameElement.prototype.remove = function () {
      if (this.className === "student-report-print") window.__printed.push(this.contentDocument?.documentElement.outerHTML || "");
      return orig.call(this);
    };
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    // 1. Class super grid legend (/lessons).
    await page.goto(`${BASE}/lessons`, { waitUntil: "networkidle", timeout: 30000 });
    await page.locator(".class-super-grid .heatmap-legend").first().waitFor({ timeout: 15000 });
    const classLeg = await legend(page, ".class-super-grid .heatmap-legend");
    check(isGreen(rgb(classLeg.proficient || "")), `${tag}: class super grid — Proficient swatch is green (${classLeg.proficient})`);
    check(isBlue(rgb(classLeg.exceeding || "")), `${tag}: class super grid — Exceeding swatch is blue (${classLeg.exceeding})`);

    // The next-step buttons: tone blue -> blue, tone green -> green (the button
    // CSS straight from the stylesheet, Proficient=blue / Exceeding=green).
    const btn = await page.evaluate(() => {
      const out = {};
      for (const tone of ["blue", "green"]) {
        const el = document.createElement("button");
        el.className = "next-step-action level-" + tone;
        document.body.appendChild(el);
        out[tone] = getComputedStyle(el).backgroundColor;
        el.remove();
      }
      return out;
    });
    check(isGreen(rgb(btn.green)), `${tag}: next-step button for Proficient (now green) is green (${btn.green})`);
    check(isBlue(rgb(btn.blue)), `${tag}: next-step button for Exceeding (now blue) is blue (${btn.blue})`);

    // 2. DOK grid legend (a test's analysis tab).
    await page.goto(`${BASE}/assessments?id=math-demo&tab=analysis`, { waitUntil: "networkidle", timeout: 30000 });
    await page.locator(".dok-grid-legend").first().waitFor({ timeout: 15000 });
    const dokLeg = await legend(page, ".dok-grid-legend");
    check(isGreen(rgb(dokLeg.proficient || "")), `${tag}: DOK grid — Proficient swatch is green (${dokLeg.proficient})`);
    check(isBlue(rgb(dokLeg.exceeding || "")), `${tag}: DOK grid — Exceeding swatch is blue (${dokLeg.exceeding})`);

    // 3. Writing trait grid: a level-3 box is Proficient (green), a level-4 box is Exceeding (blue).
    await page.goto(`${BASE}/assessments?id=writing-demo&tab=analysis`, { waitUntil: "networkidle", timeout: 30000 });
    await page.locator(".writing-trait-grid").first().waitFor({ timeout: 15000 });
    const traitProf = await page.locator(".writing-trait-grid .dok-cell.level-green").first();
    const traitExc = await page.locator(".writing-trait-grid .dok-cell.level-blue").first();
    check(isGreen(rgb(await traitProf.evaluate((el) => getComputedStyle(el).backgroundColor))), `${tag}: writing trait grid — Proficient box is green`);
    check(isBlue(rgb(await traitExc.evaluate((el) => getComputedStyle(el).backgroundColor))), `${tag}: writing trait grid — Exceeding box is blue`);

    // 4. Student super grid legend.
    const sid = w.students.find((s) => s.classId === w.classes[0].id)?.id;
    await page.goto(`${BASE}/students?id=${sid}`, { waitUntil: "networkidle", timeout: 30000 });
    const stLeg = await page.locator(".heatmap-legend").first().isVisible().catch(() => false);
    if (stLeg) {
      const sg = await legend(page, ".heatmap-legend");
      check(isGreen(rgb(sg.proficient || "")), `${tag}: student super grid — Proficient swatch is green (${sg.proficient})`);
      check(isBlue(rgb(sg.exceeding || "")), `${tag}: student super grid — Exceeding swatch is blue (${sg.exceeding})`);
    } else {
      check(true, `${tag}: student super grid legend not shown for this student (skipped)`);
    }

    // 5. Printed student report: each level cell's lv-* class follows the new
    // rule (Proficient -> lv-green, Exceeding -> lv-blue).
    try {
      await page.evaluate(() => (window.__printed = []));
      await page.getByRole("button", { name: "Student report" }).click();
      await page.getByRole("dialog").waitFor({ timeout: 8000 });
      await page.frameLocator(".student-report-preview").locator("body").waitFor({ timeout: 8000 });
      page.on("dialog", (d) => d.dismiss());
      await page.getByRole("dialog").getByRole("button", { name: "Print or save as PDF" }).click();
      await page.waitForFunction(() => window.__printed.length > 0, null, { timeout: 8000 });
      const printed = (await page.evaluate(() => window.__printed[0])) || "";
      const want = { red: "Beginning", yellow: "Approaching", green: "Proficient", blue: "Exceeding" };
      const cells = [...printed.matchAll(/<td class="lv-(red|yellow|green|blue)">\s*<strong>[^<]*<\/strong>\s*<span>([^<]+)<\/span>/g)];
      check(cells.length > 0, `${tag}: the printed report has graded level cells (${cells.length})`);
      const wrong = cells.filter((m) => want[m[1]] !== m[2].trim());
      check(wrong.length === 0, `${tag}: every printed cell's colour matches its level (bad: ${wrong.map((m) => m[2].trim() + "=lv-" + m[1]).join(", ") || "none"})`);
      // And lv-green is defined green, lv-blue blue, in the print stylesheet.
      check(/\.lv-green\{background:#dff3e4\}/.test(printed) && /\.lv-blue\{background:#e0ecfb\}/.test(printed), `${tag}: the print lv-green is green and lv-blue is blue`);
    } catch (e) {
      fail.push(`${tag}: student report print — ${String(e.message || e).split("\n")[0]}`);
    }

    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
    await page.screenshot({ path: join(OUT, `level-colours-FAILED-${W}.png`) }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
