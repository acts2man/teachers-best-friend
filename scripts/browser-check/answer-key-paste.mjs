// Pasting an answer key (GRADE-14 and GRADE-19), in a browser at 390x844 and
// 1366x768.
//
// Proven when: a pasted key with a decimal on its own line and "2a." / "2b."
// lines fills the right boxes; on a test with two question 1s, a key with an
// answer for each fills both and the notice says to check that number; a key
// with only one leaves both alone. Seeded demo data only; /api/* is mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const SHOTS = process.env.SHOTS || join(OUT, "answer-key-paste");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
mkdirSync(SHOTS, { recursive: true });

const ID = "math-demo";
const workspace = (numbers) => {
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const a = w.assessments.find((x) => x.id === ID);
  a.answerKeyVerified = false;
  a.questions = a.questions.slice(0, numbers.length).map((q, i) => ({ ...q, number: numbers[i], answer: "" }));
  a.responses = [];
  return w;
};

const browser = await chromium.launch({ executablePath: chromiumPath() });
for (const [W, H] of [[390, 844], [1366, 768]])
  for (const [name, numbers, text, want, notice] of [
    ["decimal and lettered parts", [1, 2, 3], "1. 5\n2a. 2\n2b. -3\n3.\n3.14", ["5", "2; -3", "3.14"], /^3 answers filled\. Check them below before confirming\.$/],
    ["two question 1s", [1, 2, 1], "1. 4\n2. 5\n1. 6", ["4", "5", "6"], /number 1 more than once, so check that answer/],
    ["one answer for two question 1s", [1, 2, 1], "1. 4\n2. 5", ["", "5", ""], /number 1 more than once/],
  ]) {
    const tag = `${W}x${H} ${name}`;
    const ctx = await browser.newContext({ viewport: { width: W, height: H } });
    await ctx.route("**/api/workspace", (r) =>
      r.fulfill(r.request().method() === "GET" ? json({ workspace: workspace(numbers), revision: 7, aiReady: false, authProvider: "supabase", impersonating: null }) : json({ revision: 8 })),
    );
    await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
    await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
    await ctx.route("**/api/scans/session**", (r) => r.fulfill(json({ state: null, revision: 0 })));
    const page = await ctx.newPage();
    await page.goto(`${BASE}/assessments?id=${ID}&tab=key`, { waitUntil: "networkidle" });
    const paste = page.getByLabel("One answer per question number");
    await paste.locator("xpath=ancestor::details/summary").click();
    await paste.fill(text);
    await page.getByRole("button", { name: "Fill answers" }).click();
    const said = (await page.locator(".key-notice").innerText()).trim();
    check(notice.test(said), `${tag}: the notice reads "${said}"`);
    const boxes = await page.locator("textarea").evaluateAll((els) => els.filter((e) => !e.closest("details")).map((e) => e.value));
    check(JSON.stringify(boxes) === JSON.stringify(want), `${tag}: the boxes hold ${JSON.stringify(boxes)}`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: nothing runs off the side`);
    await page.screenshot({ path: join(SHOTS, `${tag.replace(/\W+/g, "-")}.png`) });
    await ctx.close();
  }
await browser.close();
for (const m of pass) console.log("  OK   " + m);
for (const m of fail) console.log("  FAIL " + m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
