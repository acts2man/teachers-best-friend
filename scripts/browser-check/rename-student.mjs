// Edit name on a student's page (14 Dec bug hunt: a roster typo could only be
// fixed by deleting the student and every grade with them). Proven when, at
// 390x844 and 1366x768:
//   - Edit name opens with the current name filled in;
//   - a classmate's name (any case) is refused in plain words, nothing saved;
//   - a new name is saved with only that student's name changed, and the
//     page heading shows it.
// Placeholder names only (R8).
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = chromiumPath();
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const [first, second] = w.students;
  const saves = [];
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/workspace", (r) => {
    if (r.request().method() === "GET") return r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
    saves.push(JSON.parse(r.request().postData() || "{}").workspace);
    return r.fulfill(json({ revision: 7 + saves.length }));
  });
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", (r) => r.fulfill(json({ state: null, revision: 0 })));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/students?id=${first.id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Edit name" }).click();
    const box = page.getByLabel("Student name");
    check((await box.inputValue()) === first.name, `${tag}: Edit name opens with the current name ("${await box.inputValue()}")`);
    await box.fill(second.name.toUpperCase());
    await page.getByRole("button", { name: "Save name" }).click();
    const refused = page.getByRole("alert").filter({ hasText: "already in this class" });
    await refused.waitFor({ timeout: 5000 });
    check(saves.length === 0, `${tag}: a classmate's name is refused in plain words and nothing is saved`);
    await box.fill("Student Renamed");
    await page.getByRole("button", { name: "Save name" }).click();
    await page.getByRole("heading", { level: 1, name: "Student Renamed" }).waitFor({ timeout: 8000 });
    const saved = saves.at(-1);
    const before = w.students.map((s) => (s.id === first.id ? { ...s, name: "Student Renamed" } : s));
    check(saves.length === 1 && JSON.stringify(saved.students) === JSON.stringify(before), `${tag}: one save, with only that student's name changed`);
    check(JSON.stringify(saved.assessments) === JSON.stringify(w.assessments), `${tag}: and every test's answers and pages unchanged`);
    check(await page.getByRole("heading", { level: 1, name: "Student Renamed" }).isVisible(), `${tag}: the page heading shows the new name`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await page.screenshot({ path: join(OUT, `rename-student-FAILED-${W}.png`) });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
