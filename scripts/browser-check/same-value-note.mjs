// GRADE-24 (accuracy runs, 22 Dec 2026): the AI sometimes says "1.25" does not
// match a key of 5/4. At 390x844 and 1366x768 the grading screen says such an
// answer has the key's value, gives it no credit by itself, and says nothing of
// the kind on an answer that is worth something else. Demo data; /api/* mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const browser = await chromium.launch({ executablePath: chromiumPath() });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const math = w.assessments.find((a) => a.id === "math-demo");
  const q = math.questions.find((x) => !x.excluded);
  q.answer = "5/4";
  const mine = math.responses.filter((r) => r.questionId === q.id);
  const set = (r, answer) => Object.assign(r, { answer, finalAnswer: answer, correct: false, match: undefined, verified: false, confidence: 100, misconception: "", errorType: undefined });
  mine.forEach((r, i) => set(r, i === 0 ? "1.25" : "0.8"));
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/workspace", (r) =>
    r.request().method() === "GET"
      ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }))
      : r.fulfill(json({ revision: 8 })),
  );
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", (r) => r.fulfill(json({ state: null, revision: 0 })));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/assessments?id=math-demo&tab=responses`, { waitUntil: "networkidle" });
    await page.locator("#grade-by-question").waitFor({ timeout: 15000 });
    const card = (answer) => page.locator(".gbq-group").filter({ has: page.locator(".gbq-answer", { hasText: new RegExp(`^${answer.replace(".", "\\.")}$`) }) });
    if (!(await card("1.25").count())) await page.locator("#grade-by-question button").first().click();
    await card("1.25").first().waitFor({ timeout: 15000 });
    const same = card("1.25").first();
    check(await same.getByText(/same value as your key/i).isVisible(), `${tag}: "1.25" for 5/4 says it has the key's value`);
    check(!/counted/i.test(await same.locator(".grade-decided").allInnerTexts().then((t) => t.join(" "))), `${tag}: and it is not counted by itself`);
    check((await card("0.8").count()) > 0, `${tag}: the other answer is on the screen`);
    check((await card("0.8").locator("[data-same-value]").count()) === 0, `${tag}: "0.8" gets no such note`);
    check((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${tag}: nothing runs off the side`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
    await same.screenshot({ path: join(OUT, `same-value-${W}.png`) });
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await page.screenshot({ path: join(OUT, `same-value-FAILED-${W}.png`) });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
