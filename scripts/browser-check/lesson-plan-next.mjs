// Classes -> Class insights -> "Plan the next lesson" opens the intended
// standard reliably, past the Next force-static stale-?lesson= quirk (item 8),
// at 390x844 and 1366x768 on next build --webpack + next start. We first open a
// saved lesson so /lessons carries a stale ?lesson=; then, from Class insights,
// "Plan the next lesson" must land the builder on the insight's focus standard
// (?standard=), never back on the stale saved lesson. Demo data; /api/* mocked.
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

// A saved lesson so an opened /lessons?lesson= leaves a stale query behind.
// 4.NBT.B.5 is a curated standard, so opening it shows the studio right away.
const STALE = {
  id: "saved-stale",
  classId: "demo",
  standard: "4.NBT.B.5",
  title: "A SAVED LESSON FROM BEFORE",
  duration: 30,
  modality: "Visual",
  notes: "",
  date: "2026-11-01",
  completed: false,
  studentIds: [],
  origin: "ai",
};

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  w.lessons = [STALE];
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 700, hasTouch: W < 700 });
  await ctx.route("**/api/workspace", (r) => (r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 }))));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/analyze", (r) => r.fulfill(json({ model: "mock", result: { objective: "o", materials: ["p"], phases: [{ time: "0", name: "n", text: "t" }], practice: [{ q: "q", a: "1" }], exit: [{ q: "e", a: "1" }], flows: {} } })));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    // Prime a stale ?lesson= by opening the saved lesson. The studio opens on
    // it and ?lesson= stays on the URL -- the exact state the quirk strands.
    await page.goto(`${BASE}/lessons?lesson=saved-stale`, { waitUntil: "networkidle", timeout: 30000 });
    await page.locator(".studio-layout").waitFor({ timeout: 15000 });
    check(new URL(page.url()).searchParams.get("lesson") === "saved-stale", `${tag}: the saved lesson opened with ?lesson= on the URL (the stale state)`);

    // Go to Class insights and plan the next lesson.
    await page.goto(`${BASE}/diagnostics`, { waitUntil: "networkidle", timeout: 30000 });
    const planBtn = page.getByRole("button", { name: "Plan the next lesson" });
    await planBtn.waitFor({ timeout: 15000 });
    check(!(await planBtn.isDisabled()), `${tag}: "Plan the next lesson" is available`);
    await planBtn.click();

    // It must land on the lesson builder for a focus standard, not the stale
    // saved lesson. Wait for the URL to carry ?standard= and no ?lesson=.
    await page.waitForFunction(() => {
      const u = new URL(location.href);
      return u.pathname.endsWith("/lessons") && u.searchParams.has("standard") && !u.searchParams.has("lesson");
    }, { timeout: 15000 });
    const url = new URL(page.url());
    const focus = url.searchParams.get("standard");
    check(!!focus, `${tag}: it opened ?standard=${focus} on /lessons`);
    check(!url.searchParams.has("lesson"), `${tag}: no stale ?lesson= survived the handoff`);
    await page.waitForTimeout(500);
    const body = await page.locator("body").innerText();
    check(!/A SAVED LESSON FROM BEFORE/.test(body), `${tag}: the stale saved lesson is NOT what opened`);
    // The builder reflects the focus standard (reteach start or studio).
    check(new RegExp(focus.replace(/\./g, "\\.")).test(body), `${tag}: the builder shows the focus standard ${focus}`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
    await page.screenshot({ path: join(OUT, `lesson-plan-next-FAILED-${W}.png`) }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
