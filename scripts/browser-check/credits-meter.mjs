// Troy, 22 Dec 2026: a teacher must always know where they are with credits.
//
// Proven when: the balance sits at the top of the sidebar, above New
// assessment, and in the top bar on a phone with the menu closed; it moves
// when credits are held and when work finishes, without a reload; it survives
// a failed read and a change of screen; it is readable in all ten themes; and
// the Plan and credits page shows the plan, what is left, what is held, the
// renewal date and a breakdown that adds up. Seeded data; /api/* is mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const SHOTS = process.env.SHOTS || join(OUT, "credits-meter");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const THEMES = ["pine", "forest", "teal", "ocean", "lavender", "plum", "blossom", "coral", "honey", "slate"];
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
mkdirSync(SHOTS, { recursive: true });
let failed = 0, passed = 0;
const check = (ok, what, detail = "") => {
  if (ok) passed++; else failed++;
  console.log(ok ? "PASS" : "FAIL", what, ok ? "" : detail);
};
const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
w.classes = w.classes.map((c) => ({ ...c, demo: false }));

const browser = await chromium.launch({ executablePath: chromiumPath() });
/** One teacher's account. `bank` is the server's side; change it, then announce. */
async function open(width, height, path, bank) {
  const phone = width < 768;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone });
  await ctx.route("**/auth/v1/**", (r) => r.fulfill(json({}, 401)));
  await ctx.route("**/rest/v1/**", (r) => r.fulfill(json({}, 401)));
  await ctx.route("**/api/**", (r) => r.fulfill(json({})));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/workspace", (r) => r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })));
  await ctx.route("**/api/quota", (r) => {
    bank.reads = (bank.reads || 0) + 1;
    return bank.down ? r.fulfill(json({ error: "down" }, 500)) : r.fulfill(json({ plan_id: bank.plan, quota: bank.quota, used: bank.used, remaining: Math.max(0, bank.quota - bank.used), can_scan: bank.used < bank.quota, viewing: Boolean(bank.viewing) }));
  });
  await ctx.route("**/api/billing/state", async (r) => {
    bank.states = (bank.states || 0) + 1;
    if (bank.slowSecond && bank.states === 2) await new Promise((ok) => setTimeout(ok, 1500));
    await r.fulfill(json({
    billingEnabled: false,
    plans: [["tier1", "Tier 1", 1999, 500], ["tier2", "Tier 2", 2999, 1000], ["tier3", "Tier 3", 3999, 1500]].map(([id, name, price_cents, scan_quota]) => ({ id, name, price_cents, scan_quota })),
    current: { planId: bank.plan, planName: bank.planName, quota: bank.quota, status: "active", periodEnd: "2020-01-01", hasCustomer: false, hasSubscription: false },
    credits: bank.noSummary ? null : { planId: bank.plan, planName: bank.planName, quota: bank.quota, used: bank.used, remaining: Math.max(0, bank.quota - bank.used), held: bank.held, periodEnd: "2027-01-01", uses: bank.uses },
    }));
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => new MutationObserver(() => {
    if (/YOUR PLAN\s*Free/.test(document.querySelector('[data-tour="plan"]')?.textContent || "")) window.__saidFree = true;
  }).observe(document, { childList: true, subtree: true }));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  return { ctx, page, errors, announce: () => page.evaluate(() => window.dispatchEvent(new Event("tbf:scan-complete"))) };
}
const beta = () => ({ plan: "beta", planName: "Beta (comped)", quota: 5000, used: 2060, held: 0, uses: [{ label: "Student work graded", credits: 1998 }, { label: "Lesson plans", credits: 62 }] });
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** Lowest contrast of the visible text inside `sel` against its own background. */
const contrast = (page, sel) => page.evaluate((sel) => {
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const solid = (el) => { for (; el; el = el.parentElement) { const c = rgb(getComputedStyle(el).backgroundColor); if (c.length === 3 || c[3] === 1) return c; } return [255, 255, 255]; };
  let worst = 99;
  for (const el of document.querySelectorAll(sel)) {
    if (!el.checkVisibility()) continue;
    const a = lum(rgb(getComputedStyle(el).color)), b = lum(solid(el));
    worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
  }
  return Math.round(worst * 100) / 100;
}, sel);

{
  const bank = beta();
  const { ctx, page, errors, announce } = await open(1366, 768, "/app", bank);
  const meter = page.locator(".app-sidebar .quota-meter");
  await meter.getByText("2,940").waitFor({ timeout: 10000 });
  check(/^2,940 credits$/.test((await meter.innerText()).replace(/\s+/g, " ").trim()), "computer: the sidebar shows the balance", await meter.innerText());
  const above = await page.evaluate(() => document.querySelector(".quota-meter").getBoundingClientRect().bottom <= document.querySelector(".new-scan").getBoundingClientRect().top);
  check(above, "computer: it is at the top, above New assessment");
  check(!(await page.locator(".credits-chip").isVisible()), "computer: the phone button is hidden, so the number is there once");
  await page.screenshot({ path: join(SHOTS, "computer.png") });

  bank.used += 60; bank.held = 60;
  await announce();
  await meter.getByText("2,880").waitFor({ timeout: 3000 }).then(() => check(true, "held credits come off the meter without a reload"), () => check(false, "held credits come off the meter without a reload"));
  bank.used -= 10; bank.held = 0;
  const before = bank.reads;
  for (let i = 0; i < 8; i++) await announce();
  await meter.getByText("2,890").waitFor({ timeout: 3000 }).then(() => check(true, "credits given back return to the meter"), () => check(false, "credits given back return to the meter"));
  check(bank.reads - before === 1, "eight announcements together make one read", String(bank.reads - before));

  bank.down = true;
  await announce();
  await page.waitForTimeout(700);
  check(/2,890/.test(await meter.innerText()), "a failed read keeps the last number", await meter.innerText());
  bank.down = false; bank.used += 1;
  await meter.getByText("2,889").waitFor({ timeout: 8000 }).then(() => check(true, "and it is read again by itself"), () => check(false, "and it is read again by itself"));

  // The shell mounts again on each screen; the meter must not blink out.
  await page.evaluate(() => {
    window.__gone = 0;
    const tick = () => { if (!/\d/.test(document.querySelector(".app-sidebar .quota-count")?.textContent || "")) window.__gone++; requestAnimationFrame(tick); };
    tick();
  });
  await page.locator(".nav-link", { hasText: "Classes" }).click();
  await page.waitForURL("**/classes");
  await page.waitForTimeout(500);
  check((await page.evaluate(() => window.__gone)) === 0, "the number stays put while changing screens", String(await page.evaluate(() => window.__gone)));

  const low = [];
  for (const t of THEMES) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), t);
    await page.waitForTimeout(260);
    const c = await contrast(page, ".quota-count,.quota-count strong,.quota-link>svg");
    if (c < 4.5) low.push(`${t} ${c}`);
    await page.locator("[data-slot=sidebar-container]").first().screenshot({ path: join(SHOTS, `theme-${t}.png`), clip: undefined });
  }
  check(low.length === 0, "readable in all ten themes (4.5 to 1 or better)", low.join(", "));

  await meter.locator("a").first().click();
  await page.waitForURL("**/billing");
  await page.locator('[data-tour="plan"]').getByText("Where your credits went").waitFor({ timeout: 10000 });
  check(errors.length === 0, "computer: no page errors", errors.join(" | "));
  await ctx.close();
}

{
  const bank = { ...beta(), used: 2120, held: 60 };
  const { ctx, page, announce } = await open(1366, 1000, "/billing", bank);
  const plan = page.locator('[data-tour="plan"]');
  await plan.getByText("Where your credits went").waitFor({ timeout: 10000 });
  const text = (await plan.innerText()).replace(/\s+/g, " ");
  check(/YOUR PLAN Beta /.test(text) && !/comped/.test(text), "plan page: the plan, in a teacher's words", text);
  check(/2,880 of 5,000 credits left/.test(text), "plan page: what is left", text);
  check(/Held for work still running 60 credits/.test(text), "plan page: what is held", text);
  check(/Used this period 2,060 credits/.test(text) && /1,998 credits/.test(text) && /62 credits/.test(text), "plan page: the breakdown adds up to what was used", text);
  check(/2027/.test(text) && !/2020/.test(text), "plan page: the real renewal date, not a stored one that has passed", text);
  await page.screenshot({ path: join(SHOTS, "plan-computer.png"), fullPage: true });
  bank.held = 0; bank.uses = [{ label: "Student work graded", credits: 2058 }, { label: "Lesson plans", credits: 62 }];
  await announce();
  await plan.getByText("2,058 credits").waitFor({ timeout: 3000 }).then(() => check(true, "plan page: updates when grading finishes"), () => check(false, "plan page: updates when grading finishes"));
  bank.noSummary = true;
  await announce();
  await plan.getByText("couldn’t be loaded").waitFor({ timeout: 3000 }).then(() => check(true, "plan page: usage that did not load is said, not shown as zero"), () => check(false, "plan page: usage that did not load is said, not shown as zero"));
  await plan.getByRole("button", { name: "Try again" }).click();
  await page.getByText("still couldn’t be loaded").waitFor({ timeout: 3000 }).then(() => check(true, "plan page: a second failure is said too"), () => check(false, "plan page: a second failure is said too"));
  await ctx.close();
}

// Coming back from checkout: said once. It used to repeat for ever, because
// each meter read made the page announce again.
{
  const bank = { ...beta(), slowSecond: true };
  const { ctx, page } = await open(1366, 768, "/billing?checkout=done", bank);
  await page.locator('[data-tour="plan"]').getByText("Where your credits went").waitFor({ timeout: 10000 });
  await page.waitForTimeout(1200);
  check(bank.states >= 2 && !(await page.evaluate(() => window.__saidFree)), "back from checkout: never called Free while a newer read is on its way", `${bank.states} reads`);
  const reads = bank.reads;
  await page.waitForTimeout(1500);
  check(bank.reads === reads, "back from checkout: the page settles instead of reading for ever", `${reads} then ${bank.reads}`);
  // A balance that belongs to the other account is never shown here.
  bank.viewing = true; bank.used = 0;
  await page.evaluate(() => window.dispatchEvent(new Event("tbf:scan-complete")));
  await page.waitForTimeout(700);
  check(/2,940/.test(await page.locator(".app-sidebar .quota-meter").innerText()), "another account's balance is not shown as this one's");
  await ctx.close();
}

for (const [W, H] of [[390, 844], [360, 740], [320, 640]]) {
  const bank = beta();
  const { ctx, page, errors } = await open(W, H, "/app", bank);
  const chip = page.locator(".topbar .credits-chip");
  await chip.waitFor({ timeout: 10000 });
  check((await chip.innerText()).trim() === "2,940", `${W}px: the balance is in the top bar with the menu closed`, await chip.innerText());
  const bar = await page.evaluate(() => {
    const boxes = [".topbar .mobile-menu", ".topbar .breadcrumb strong", ".topbar .credits-chip", ".topbar .class-switch .pick"].map((s) => document.querySelector(s).getBoundingClientRect());
    const overlap = boxes.some((a, i) => boxes.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
    return { overlap, right: Math.max(...boxes.map((b) => b.right)), pick: boxes[3].width, title: boxes[1].width };
  });
  check(!bar.overlap && bar.right <= W && bar.pick >= 70, `${W}px: nothing in the top bar overlaps or runs off`, JSON.stringify(bar));
  check(await fits(page), `${W}px: the page does not scroll sideways`);
  await page.screenshot({ path: join(SHOTS, `phone-${W}.png`) });
  if (W === 390) {
    const low = [];
    for (const t of THEMES) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), t);
      await page.waitForTimeout(60);
      const c = await contrast(page, ".credits-chip");
      if (c < 4.5) low.push(`${t} ${c}`);
    }
    check(low.length === 0, "phone: readable in all ten themes", low.join(", "));
    await page.evaluate(() => (document.documentElement.dataset.theme = "pine"));
    await page.locator(".mobile-menu").first().click();
    await page.locator("[data-mobile=true] .quota-meter").getByText("2,940").waitFor({ timeout: 5000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(SHOTS, "phone-menu.png") });
    await page.locator("[data-mobile=true] .quota-link").click();
    await page.waitForURL("**/billing");
    await page.locator('[data-tour="plan"]').getByText("Where your credits went").waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    check(await fits(page), "phone: the plan page fits");
    await page.screenshot({ path: join(SHOTS, "plan-phone.png"), fullPage: true });
  }
  check(errors.length === 0, `${W}px: no page errors`, errors.join(" | "));
  await ctx.close();
}

for (const [name, used, level, words] of [["low", 32, "low", /4 credits .*running low/i], ["one", 35, "low", /1 credit .*running low/i], ["out", 36, "out", /0 credits .*used this period/i]]) {
  const { ctx, page } = await open(1366, 768, "/settings", { plan: "free", planName: "Free", quota: 36, used, held: 0, uses: [] });
  const meter = page.locator(".app-sidebar .quota-meter");
  await meter.locator("strong").waitFor({ timeout: 10000 });
  const text = (await meter.innerText()).replace(/\s+/g, " ");
  check((await meter.getAttribute("data-level")) === level && words.test(text), `${name}: the meter says so in words, not only in colour`, text);
  const c = await contrast(page, ".quota-count,.quota-count strong,.quota-note,.quota-note a");
  check(c >= 4.5, `${name}: readable`, String(c));
  check(await page.locator(".credits-card").getByRole("link", { name: "See plan and usage" }).isVisible(), `${name}: Settings leads to the plan page`);
  await page.screenshot({ path: join(SHOTS, `settings-${name}.png`) });
  await ctx.close();
}
await browser.close();
console.log(`${passed}/${passed + failed}`);
process.exit(failed ? 1 : 0);
