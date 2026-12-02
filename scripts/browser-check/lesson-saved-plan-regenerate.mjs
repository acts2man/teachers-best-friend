// Regenerating a reopened saved plan (review of #219 round 2, BLOCKER 1), at
// 390x844 and 1366x768 on next build --webpack + next start. A saved plan's
// stored notes are the FOCUS: on reopen they load into the Focus line and ride
// as `text`, never the theme, so the theme stays empty and well under the
// 200-char cap. The mock rejects any theme over 200 chars with a 400 -- exactly
// as the server does (analyze-shared.ts) -- so a plan whose notes are long (a
// 372-char note, or a ~450-char writing-trait note) would FAIL on 4109f66,
// where the notes went into the theme box and were sent as `theme`.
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

const NOTE_372 = "Students kept regrouping across the tens place without carrying the hundred, and several wrote the partial products in the wrong columns so the final sum was off by a power of ten; a few reversed the order of the digits when they rewrote the number, and most could not explain why the zero placeholder matters in the second partial product line of the standard algorithm here.";
const NOTE_450 = "Organization (rubric trait on W.4.2.B): students scored level 1 of 4 (Beginning). The rubric describes this trait as: groups related information in paragraphs and links ideas within and across categories of information using words and phrases, with a clear introduction that previews what is to follow and a concluding statement or section related to the information or explanation presented; most essays jumped between ideas with no linking words at all.";
const CUSTOM = { objective: "Obj", materials: ["Paper"], phases: [{ time: "0–5", name: "Launch", text: "go" }], practice: [{ q: "p?", a: "1" }], exit: [{ q: "e?", a: "1" }] };

function workspace() {
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const cls = w.classes[0];
  const student = w.students.find((s) => s.classId === cls.id);
  const plan = (id, notes, extra = {}) => ({
    id, classId: cls.id, framework: cls.framework, grade: cls.grade, standard: "4.OA.A.3",
    title: "Reteach", duration: 15, modality: "Visual", notes, date: "2026-11-20",
    completed: false, studentIds: [], origin: "ai", custom: CUSTOM, ...extra,
  });
  w.lessons = [
    plan("long-note", NOTE_372),
    plan("trait-note", NOTE_450),
    plan("one-student", "Regrouping accuracy", { studentIds: [student.id], assessmentId: "math-demo" }),
    // #219 round 3: a one-student plan saved with the Focus CLEARED. Reopening
    // must keep it cleared (no refill from the student's misconception) and an
    // unchanged plan must never ask about unsaved work.
    plan("cleared-focus", "", { studentIds: [student.id], assessmentId: "math-demo" }),
  ];
  return w;
}

const PLANS = [
  { id: "long-note", label: "372-char note", expect: NOTE_372 },
  { id: "trait-note", label: "~450-char trait note", expect: NOTE_450 },
  { id: "one-student", label: "one-student plan", expect: "Regrouping accuracy" },
  { id: "cleared-focus", label: "plan saved with the Focus cleared", expect: "", cleared: true },
];

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  for (const { id, label, expect, cleared } of PLANS) {
    let req = null;
    let rejected = false;
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 700, hasTouch: W < 700 });
    const w = workspace();
    await ctx.route("**/api/workspace", (r) => (r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 }))));
    await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
    await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
    await ctx.route("**/api/analyze", (r) => {
      const p = JSON.parse(r.request().postData() || "{}");
      if (p.mode === "lesson" && p.lessonPart !== "flow") req = p;
      // The server caps the theme at 200 and 400s a longer one.
      if (typeof p.theme === "string" && p.theme.length > 200) {
        rejected = true;
        return r.fulfill(json({ error: "Check your analysis settings and try again." }, 400));
      }
      return r.fulfill(json({ model: "mock", result: { objective: "Obj", materials: ["Paper"], phases: [{ time: "0–5", name: "Launch", text: "go" }], practice: [{ q: "p?", a: "1" }], exit: [{ q: "e?", a: "1" }], flows: {} } }));
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    try {
      await page.goto(`${BASE}/lessons?lesson=${id}`, { waitUntil: "networkidle", timeout: 30000 });
      await page.locator(".studio-layout").waitFor({ timeout: 15000 });
      // The saved notes are the FOCUS, prefilled in the Focus line; the theme box is empty.
      const focusVal = await page.locator(".lesson-focus-field textarea").first().inputValue().catch(() => "");
      check(focusVal.trim() === expect.trim(), `${tag} ${label}: the saved notes reopened as the Focus line`);
      const themeVal = await page.locator('label:has-text("theme or backdrop") textarea').first().inputValue().catch(() => "x");
      check(themeVal === "", `${tag} ${label}: the theme box is empty on reopen`);
      if (cleared) {
        // Nothing was changed, so starting a new plan must not ask about unsaved work.
        const np = page.getByRole("button", { name: /New lesson plan/ }).first();
        await np.scrollIntoViewIfNeeded();
        await np.click();
        await page.waitForTimeout(600);
        const asked = await page.getByText(/Start a new lesson plan\?/).count();
        check(asked === 0, `${tag} ${label}: an unchanged plan does not ask about unsaved work`);
        const started = await page.getByRole("heading", { name: "Data-Driven Lesson Planning" }).isVisible();
        check(started, `${tag} ${label}: New lesson plan went straight to the Start panel`);
        check(errors.length === 0, `${tag} ${label}: no page errors ${errors.join(" | ")}`);
        await ctx.close();
        continue;
      }
      const gen = page.getByRole("button", { name: /Generate an AI lesson plan/ }).first();
      await gen.scrollIntoViewIfNeeded();
      await gen.click();
      for (let t = 0; t < 100 && !req; t++) await page.waitForTimeout(100);
      check(!rejected, `${tag} ${label}: generate was not rejected for an over-long theme`);
      check(typeof req?.text === "string" && req.text.trim() === expect.trim(), `${tag} ${label}: the focus rode in text (${(req?.text || "").length} chars)`);
      check(!req?.theme, `${tag} ${label}: no theme was sent (theme=${JSON.stringify(req?.theme)})`);
      check(errors.length === 0, `${tag} ${label}: no page errors ${errors.join(" | ")}`);
    } catch (e) {
      fail.push(`${tag} ${label}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
      await page.screenshot({ path: join(OUT, `lesson-saved-plan-regenerate-FAILED-${id}-${W}.png`) }).catch(() => {});
    }
    await ctx.close();
  }
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
