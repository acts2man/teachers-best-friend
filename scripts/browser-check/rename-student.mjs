// Rename a student (15 Dec 2026): a typo in a roster name is fixed from the
// student's page without removing them. At 390x844 and 1366x768: Rename opens
// a box with the current name; a name another student in the class has is
// refused with a sentence and nothing is saved; a new name is saved (the PUT
// to /api/workspace carries it, same id) and shows as the heading. Demo data
// with placeholder names; /api/* mocked; nothing is requested from the AI.
// Also: a half-typed rename is dropped when the page moves to another student,
// so coming back never reopens the box on stale text.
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
  const me = w.students.find((s) => s.id === "s1");
  const other = w.students.find((s) => s.id !== "s1" && s.classId === me.classId);
  const puts = [];
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/**", (r) => {
    const url = r.request().url();
    if (url.endsWith("/api/workspace") && r.request().method() === "GET")
      return r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
    if (url.endsWith("/api/quota")) return r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true }));
    if (url.endsWith("/api/events")) return r.fulfill({ status: 204, body: "" });
    if (url.endsWith("/api/workspace")) puts.push(r.request().postDataJSON());
    return r.fulfill(json({ revision: 8 }));
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/students?id=s1`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ timeout: 8000 });
    const input = dialog.locator("input");
    check((await input.inputValue()) === me.name, `${tag}: the box opens on the current name`);
    await input.fill(other.name.toUpperCase());
    await dialog.getByRole("button", { name: "Save name" }).click();
    await page.waitForTimeout(400);
    const err = await dialog.getByRole("alert").innerText().catch(() => "");
    check(err.includes("is already in this class"), `${tag}: a classmate's name is refused ("${err}")`);
    check(puts.length === 0, `${tag}: nothing saved for the refused name`);
    await page.screenshot({ path: join(OUT, `rename-student-refused-${W}.png`) });
    await input.fill("Renamed Placeholder");
    await dialog.getByRole("button", { name: "Save name" }).click();
    await dialog.waitFor({ state: "hidden", timeout: 8000 });
    const saved = puts.at(-1);
    const savedMe = saved && (saved.workspace || saved).students?.find((s) => s.id === "s1");
    check(savedMe?.name === "Renamed Placeholder", `${tag}: the save carries the new name on the same id`);
    check((await page.locator("h1").first().innerText()) === "Renamed Placeholder", `${tag}: the heading shows the new name`);
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `${tag}: nothing scrolls sideways`);
    await page.screenshot({ path: join(OUT, `rename-student-saved-${W}.png`) });

    // A half-typed rename does not follow the teacher around. Type into the
    // box, let the address move to another student (the browser's Back/Forward
    // does this while the box is open), then come back: the box is closed, and
    // Rename opens on the saved name, not on what was typed before.
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await dialog.waitFor({ timeout: 8000 });
    await input.fill("Half Typed");
    await page.evaluate((id) => history.pushState(null, "", "/students?id=" + id), other.id);
    // Wait for the page to show the other student, not just for the address.
    await page.waitForFunction((n) => document.querySelector("h1")?.textContent === n, other.name, { timeout: 8000 });
    await page.waitForTimeout(400);
    check(!(await dialog.isVisible()), `${tag}: the box closes when the page moves to another student`);
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Renamed Placeholder", null, { timeout: 8000 });
    await page.waitForTimeout(400);
    const reopened = await dialog.isVisible();
    check(!reopened, `${tag}: coming back does not reopen the half-typed box`);
    if (reopened) await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await dialog.waitFor({ timeout: 8000 });
    check(
      (await input.inputValue()) === "Renamed Placeholder",
      `${tag}: Rename opens on the saved name, not the text typed before ("${await input.inputValue()}")`,
    );
  } catch (e) {
    fail.push(`${tag}: ${String(e).split("\n")[0]}`);
  }
  check(errors.length === 0, `${tag}: no uncaught errors${errors.length ? " -- " + errors.join(" | ") : ""}`);
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
process.exit(fail.length ? 1 : 0);
