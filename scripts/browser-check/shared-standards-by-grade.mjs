// The classroom arrives with only the shared standards it uses (LOAD-4). A
// screen showing another grade fetches that one from /api/standards: while it
// is on its way the screen says so and does not offer an AI lookup, and it
// keeps what it fetched across a save and another screen. /api/* mocked.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromiumPath } from "./chromium.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (b, s = 200) => ({ status: s, contentType: "application/json", body: JSON.stringify(b) });
const results = [];
const check = (ok, m) => { results.push(ok); console.log(ok ? "PASS" : "FAIL", m); };

const std = (code, grade) => ({
  code, title: "Shared " + code, subject: "Math", grade, framework: "Texas", source: "", domain: "Number", cluster: "N",
  summary: "Wording " + code, wording: "Wording " + code, skills: [], prerequisites: [], next: [], vocabulary: [], misconception: "", example: "", dok: 2,
});
const G6 = [std("TX.6.1", 6), std("TX.6.2", 6)];
const LIBRARY = { 4: [std("4.1", 4), { ...std("4.1", 4), subject: "ELA" }], 6: G6, 7: [std("TX.7.1", 7), std("TX.7.2", 7), std("TX.7.3", 7)], 8: [std("TX.8.1", 8)] };
const base = JSON.parse(readFileSync(join(HERE, "out", "fixture.json"), "utf8"));
const workspace = {
  ...base, activeClassId: "tx", students: [], assessments: [], lessons: [], customStandards: [],
  classes: [{ id: "tx", name: "Texas 6", grade: 6, framework: "Texas", demo: false, gradingMode: "percentage" }],
  // One stray from grade 7, as when a score names it.
  sharedStandards: [...G6, LIBRARY[7][1]],
};

const browser = await chromium.launch({ executablePath: chromiumPath() });
for (const [width, height] of [[390, 844], [1366, 768]]) {
  const tag = `${width}x${height}`;
  const ctx = await browser.newContext({ viewport: { width, height } });
  const asked = [];
  let hold = null;
  let down = false;
  let covered = ["Texas|6"];
  await ctx.route("**/api/**", (r) => r.fulfill(json({})));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/workspace", (r) => r.fulfill(json(r.request().method() === "GET"
    ? { workspace, standardScopes: covered, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }
    : { revision: 8 })));
  await ctx.route("**/api/standards?*", async (r) => {
    const q = new URL(r.request().url()).searchParams;
    asked.push(`${q.get("framework")}|${q.get("grade")}`);
    if (hold) await hold;
    return down ? r.fulfill(json({ error: "down" }, 500)) : r.fulfill(json({ standards: LIBRARY[q.get("grade")] ?? [] }));
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  const cards = () => page.locator(".standard-card .standard-code").allInnerTexts();
  const pickGrade = async (name) => {
    await page.getByRole("combobox", { name: /^Grade/ }).click();
    await page.getByRole("option", { name, exact: true }).click();
  };
  try {
    await page.goto(`${BASE}/standards`, { waitUntil: "networkidle" });
    await page.locator(".standard-card").first().waitFor({ timeout: 15000 });
    check((await cards()).join() === "TX.6.1,TX.6.2" && !asked.length, `${tag}: the class's own grade needs no extra request (${asked})`);

    let release;
    hold = new Promise((r) => (release = r));
    await pickGrade("Grade 8");
    await page.getByText("Loading standards…").waitFor({ timeout: 5000 });
    check(await page.getByRole("button", { name: /with AI/ }).count() === 0, `${tag}: while loading, no AI lookup is offered`);
    check(await page.getByText("Or add a standard by hand").count() === 0, `${tag}: while loading, it does not say the grade is missing`);
    release();
    hold = null;
    await page.locator(".standard-card").first().waitFor({ timeout: 5000 });
    check((await cards()).join() === "TX.8.1", `${tag}: grade 8 arrives (${await cards()})`);

    await pickGrade("Grade 7");
    await page.locator(".standard-card").nth(2).waitFor({ timeout: 5000 });
    check((await cards()).join() === "TX.7.1,TX.7.2,TX.7.3", `${tag}: a grade that came in part is completed, each code once (${await cards()})`);

    // Adding a standard saves the whole classroom; what was fetched must stay.
    await page.getByRole("button", { name: "Add district standard" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("input").nth(1).fill("D.1");
    await dialog.locator("input").nth(2).fill("District one");
    await dialog.locator("textarea").first().fill("Made up");
    await dialog.getByRole("button", { name: "Save standard" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
    // The screen moves to the framework just added to; go back to Texas.
    await page.getByRole("combobox", { name: "Standards framework" }).click();
    await page.getByRole("option", { name: /Texas/ }).click();
    await page.locator(".standard-card").nth(2).waitFor({ timeout: 5000 });
    check((await cards()).join() === "TX.7.1,TX.7.2,TX.7.3", `${tag}: still there after a save (${await cards()})`);
    check(asked.join() === "Texas|8,Texas|7,District standards|7", `${tag}: each set is asked for once (${asked})`);

    // The library cannot be reached: the lookup is offered, as before.
    down = true;
    await pickGrade("Grade 5");
    await page.getByRole("button", { name: /Grade 5 standards with AI/ }).waitFor({ timeout: 5000 });
    check(true, `${tag}: when the request fails the AI lookup is offered`);
    check(asked.filter((a) => a === "Texas|5").length === 1, `${tag}: a failed request is not repeated in a loop`);
    down = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("couldn’t be loaded").waitFor({ state: "hidden", timeout: 5000 });
    check(asked.filter((a) => a === "Texas|5").length === 2, `${tag}: Try again asks once more`);

    // Math and ELA numbered the same way are different standards.
    await pickGrade("Grade 4");
    await page.locator(".standard-card").nth(1).waitFor({ timeout: 5000 });
    check((await cards()).join() === "4.1,4.1", `${tag}: Math 4.1 and ELA 4.1 both show (${await cards()})`);

    // New Assessment: one stray standard must not pass for the whole grade.
    // A full load each time, so nothing is left from the steps above.
    const options = () => page.locator(".target-standard-option span span").allInnerTexts();
    await page.goto(`${BASE}/scan`, { waitUntil: "networkidle" });
    hold = new Promise((r) => (release = r));
    down = true;
    await page.getByRole("combobox", { name: "Assessment grade" }).click();
    await page.getByRole("option", { name: "Grade 7", exact: true }).click();
    await page.getByText("Loading standards…").waitFor({ timeout: 5000 });
    check((await options()).join() === "TX.7.2", `${tag}: scan says it is still loading beside the one it has (${await options()})`);
    release();
    hold = null;
    await page.getByText("couldn’t be loaded").waitFor({ timeout: 5000 });
    check(true, `${tag}: scan says when the rest did not arrive`);
    down = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.locator(".target-standard-option").nth(2).waitFor({ timeout: 5000 });
    check((await options()).join() === "TX.7.1,TX.7.2,TX.7.3", `${tag}: and lists them all after Try again (${await options()})`);

    // The planner, opened for a grade the classroom does not use.
    await page.goto(`${BASE}/lessons?standard=TX.8.1&grade=8&framework=Texas`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Shared TX.8.1" }).first().waitFor({ timeout: 5000 });
    check(true, `${tag}: the planner has a standard from another grade`);

    down = true;
    await page.goto(`${BASE}/lessons?standard=TX.7.1&grade=7&framework=Texas`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Try again" }).waitFor({ timeout: 5000 });
    down = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("heading", { name: "Shared TX.7.1" }).first().waitFor({ timeout: 5000 });
    check(true, `${tag}: and can be asked again when they do not arrive`);

    // A grade built into the app has nothing to wait for.
    down = true;
    await page.goto(`${BASE}/standards`, { waitUntil: "networkidle" });
    await page.getByRole("combobox", { name: "Standards framework" }).click();
    await page.getByRole("option", { name: /California/ }).first().click();
    await page.locator(".standard-card").nth(20).waitFor({ timeout: 5000 });
    await page.waitForTimeout(500);
    check(await page.getByText("couldn’t be loaded").count() === 0, `${tag}: a built-in grade never says something is missing`);
    down = false;

    // The open class itself, as after making one in a new grade.
    covered = [];
    await page.goto(`${BASE}/diagnostics`, { waitUntil: "networkidle" });
    check(asked.at(-1) === "Texas|6", `${tag}: a class whose set did not come with the classroom has it fetched (${asked.at(-1)})`);
    check(!errors.length, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    check(false, `${tag}: stopped -- ${String(e.message || e).split("\n").slice(0, 3).join(" ")} asked=${asked} ${errors.join(" | ")}`);
    await page.screenshot({ path: join(HERE, "out", `shared-standards-FAILED-${width}.png`) }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
