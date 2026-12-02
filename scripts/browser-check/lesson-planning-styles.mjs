// The new lesson-planning UI is actually styled (review of #219, Blocker 3),
// at 390x844 and 1366x768 on next build --webpack + next start:
//   - the "Data-Driven Lesson Planning" heading is a neutral ink (not the level
//     green, which now means Proficient and sits right beside it);
//   - the three options are distinct bordered boxes, each with its description
//     on its own line, and they stack (don't sit side by side) at 390;
//   - the super-grid next-step action shows the DOK level's colour -- red /
//     yellow / blue / green -- with the exact computed background per level.
// Demo data; /api/* mocked. FAILS on origin/main (no CSS for these classes).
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

// The DOK level palette the next-step button reuses (same hexes as .dok-cell).
const LEVEL_BG = { red: [253, 236, 234], yellow: [255, 245, 204], blue: [230, 240, 251], green: [229, 244, 230] };

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 700, hasTouch: W < 700 });
  await ctx.route("**/api/workspace", (r) => (r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 }))));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/lessons`, { waitUntil: "networkidle", timeout: 30000 });
    const block = page.locator(".data-driven-planning");
    await block.waitFor({ timeout: 15000 });

    // The heading is a neutral ink, NOT the level green: green now means
    // Proficient (Ricky, 1 Dec 2026), and the heading sits by the super grid, so
    // it must not read as a level. Neutral = red/green/blue channels all close.
    const headingColor = rgb(await page.locator(".data-driven-heading").evaluate((el) => getComputedStyle(el).color));
    const [hr, hg, hb] = headingColor;
    check(Math.max(hr, hg, hb) - Math.min(hr, hg, hb) <= 30, `${tag}: the Data-Driven heading is a neutral ink, not green (${headingColor})`);

    // Three distinct bordered option boxes, non-overlapping, each with its
    // description on its own line (span below the strong).
    const opts = page.locator(".data-driven-option");
    check((await opts.count()) === 3, `${tag}: three option boxes (${await opts.count()})`);
    const boxes = [];
    for (let i = 0; i < 3; i++) {
      const o = opts.nth(i);
      const bb = await o.boundingBox();
      boxes.push(bb);
      const bordered = await o.evaluate((el) => getComputedStyle(el).borderStyle !== "none" && parseFloat(getComputedStyle(el).borderTopWidth) > 0);
      check(bordered, `${tag}: option ${i + 1} is a bordered box`);
      const layout = await o.evaluate((el) => {
        const strong = el.querySelector("strong");
        const span = el.querySelector("span");
        if (!strong || !span) return null;
        return { sBottom: strong.getBoundingClientRect().bottom, descTop: span.getBoundingClientRect().top };
      });
      check(layout && layout.descTop >= layout.sBottom - 1, `${tag}: option ${i + 1}'s description is on its own line below the title`);
    }
    // Distinct boxes: no two share the same top-left.
    const distinct = new Set(boxes.map((b) => b && Math.round(b.x) + "," + Math.round(b.y))).size === 3;
    check(distinct, `${tag}: the three options are distinct boxes`);
    if (W === 390) {
      // Stacked: each box starts below the previous (not side by side).
      const stacked = boxes[0] && boxes[1] && boxes[2] && boxes[1].y >= boxes[0].y + boxes[0].height - 2 && boxes[2].y >= boxes[1].y + boxes[1].height - 2;
      check(stacked, `${tag}: the options stack vertically at phone width`);
    }

    // The next-step action's computed background, per level, straight from the
    // stylesheet (a probe element with each level class).
    const bgs = await page.evaluate(() => {
      const out = {};
      for (const tone of ["red", "yellow", "blue", "green"]) {
        const el = document.createElement("button");
        el.className = "next-step-action level-" + tone;
        document.body.appendChild(el);
        out[tone] = getComputedStyle(el).backgroundColor;
        el.remove();
      }
      return out;
    });
    for (const tone of ["red", "yellow", "blue", "green"]) {
      const got = rgb(bgs[tone]);
      const want = LEVEL_BG[tone];
      check(got.length >= 3 && got[0] === want[0] && got[1] === want[1] && got[2] === want[2], `${tag}: the next-step action is ${tone} (${bgs[tone]})`);
    }
    const uniq = new Set(["red", "yellow", "blue", "green"].map((t) => bgs[t])).size;
    check(uniq === 4, `${tag}: the four level backgrounds are all distinct (${uniq})`);

    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
    await page.screenshot({ path: join(OUT, `lesson-planning-styles-FAILED-${W}.png`) }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
