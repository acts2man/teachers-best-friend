// A wrong sum in an AI-written lesson's answer key (GRADE-17), in a browser at
// 390x844 and 1366x768.
//
// Proven when: a generated lesson whose practice says 6 × 7 = 48 names that
// question above the tabs and beside the answer; correcting the answer under
// Edit takes both notes away; a lesson with right answers shows no note.
// Seeded demo data only; /api/* is mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const SHOTS = process.env.SHOTS || join(OUT, "lesson-slips");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
mkdirSync(SHOTS, { recursive: true });
const workspace = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
workspace.classes = workspace.classes.map((c) => ({ ...c, demo: false }));
const flow = { materials: ["Paper"], phases: [{ time: "5 min", name: "Launch", text: "Start." }] };
const lesson = (answer) => ({
  objective: "Multiply.", ...flow,
  practice: [{ q: "What is 4 × 5?", a: "20" }, { q: "What is 6 × 7?", a: answer }],
  exit: [{ q: "What is 9 − 4?", a: "5" }],
  game: { title: "Relay", materials: ["Cones"], steps: ["Run"], connection: "Practice." },
  performanceTask: { title: "Trip", minutes: 18, groupSize: "3", scenario: "Plan.", steps: ["Plan"], success: ["Correct"] },
});

const browser = await chromium.launch({ executablePath: chromiumPath() });
for (const [W, H] of [[390, 844], [1366, 768]])
  for (const answer of ["48", "42"]) {
    const tag = `${W}x${H} answer ${answer}`;
    const ctx = await browser.newContext({ viewport: { width: W, height: H } });
    await ctx.route("**/api/workspace", (r) =>
      r.fulfill(r.request().method() === "GET" ? json({ workspace, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }) : json({ revision: 8 })),
    );
    await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
    await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
    await ctx.route("**/api/analyze", (r) => {
      const p = JSON.parse(r.request().postData() || "{}");
      return r.fulfill(json({ result: p.lessonPart === "flow" ? flow : lesson(answer) }));
    });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/lessons?standard=4.OA.A.3`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Generate an AI lesson plan" }).click();
    await page.locator(".lesson-generated-in").waitFor({ timeout: 15000 });
    const notes = page.locator(".slip-note");
    await page.getByRole("tab", { name: "Targeted practice" }).click();
    check((await page.locator(".practice-list .slip-note").count()) === 0, `${tag}: the answer stays hidden while the key is`);
    await page.getByText("Show teacher answer key").click();
    if (answer === "42") {
      check((await notes.count()) === 0, `${tag}: no note on right answers`);
    } else {
      const said = await notes.allInnerTexts();
      check(said.length === 2 && /practice question 2/.test(said[0]) && said[1] === "Check this answer: 6 × 7 is 42, not 48.", `${tag}: ${JSON.stringify(said)}`);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: nothing runs off the side`);
      await page.screenshot({ path: join(SHOTS, `${W}.png`), fullPage: true });
      await page.getByRole("button", { name: /^Edit/ }).first().click();
      const box = page.getByLabel("Targeted practice answer 2");
      await box.fill("42");
      check((await notes.count()) === 0, `${tag}: corrected under Edit, the note goes`);
    }
    await ctx.close();
  }
await browser.close();
for (const m of pass) console.log("  OK   " + m);
for (const m of fail) console.log("  FAIL " + m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
