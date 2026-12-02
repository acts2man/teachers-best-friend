// Plan your Next Unit draws its standards from the class's own catalog —
// built-in PLUS the class's custom and shared standards (review of #219, SF10).
// Ricky's Algebra 2 class is California grade 11, which the built-in catalog
// does not cover; his standards are all custom/shared. The picker must list
// them, and the "every standard has already been tested" message must appear
// only when that is actually true. At 390x844 and 1366x768, /api/* mocked.
// FAILS on origin/main (no Plan your Next Unit at all).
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

// A minimal grade-11 California Math standard (the shape the planner reads).
const std = (code, title, source) => ({
  code, title, subject: "Math", grade: 11, framework: "California", source,
  domain: "Algebra", cluster: code.split(".").slice(0, 2).join("."), summary: "", skills: [],
  prerequisites: [], next: [], vocabulary: [], misconception: "", example: "", dok: 2,
});
const CUSTOM = ["A-SSE.1", "A-SSE.2", "A-APR.1", "F-IF.4", "F-BF.1"].map((c) => std(c, "Custom " + c, "custom"));
const SHARED = ["A-REI.4", "A-REI.11", "F-LE.1", "S-ID.6", "N-CN.1"].map((c) => std(c, "Shared " + c, "shared"));

function workspace() {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  // One class: California grade 11, no built-in catalog, standards only from
  // custom + shared. No graded assessments, so nothing is "tested" yet.
  return {
    ...base,
    activeClassId: "algebra2",
    classes: [{ id: "algebra2", name: "Algebra 2", grade: 11, framework: "California", demo: false, gradingMode: "percentage" }],
    students: [],
    assessments: [],
    customStandards: CUSTOM,
    sharedStandards: SHARED,
  };
}

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = workspace();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 700, hasTouch: W < 700 });
  await ctx.route("**/api/workspace", (r) => (r.request().method() === "GET" ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null })) : r.fulfill(json({ revision: 8 }))));
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/lessons?start=nextunit`, { waitUntil: "networkidle", timeout: 30000 });
    const panel = page.locator(".next-unit-start");
    await panel.waitFor({ timeout: 15000 });
    const list = panel.locator(".next-unit-standard-list");
    check(await list.count() > 0, `${tag}: the picker renders (not the "all tested" message)`);
    const listText = (await list.innerText().catch(() => "")) || "";
    // Every custom and shared code is offered.
    const allCodes = [...CUSTOM, ...SHARED].map((s) => s.code);
    const missing = allCodes.filter((c) => !listText.includes(c));
    check(missing.length === 0, `${tag}: the picker lists the class's custom + shared standards (missing: ${missing.join(", ") || "none"})`);
    // The "every standard tested" message is NOT shown (there are untested ones).
    check(!/already been tested with this class/.test(await panel.innerText()), `${tag}: no false "every standard tested" message`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]} ${errors.join(" | ")}`);
    await page.screenshot({ path: join(OUT, `next-unit-custom-standards-FAILED-${W}.png`) }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
