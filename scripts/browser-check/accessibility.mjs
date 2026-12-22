// WCAG 2.2 AA basics on the everyday screens (December 2026 readiness audit):
// all text reaches 4.5:1 (3:1 when large) in every colour theme; dialogs hold
// the keyboard and give focus back to the button that opened them; with reduced
// motion the public home page shows all its text; no public placeholder text.
//
//   node scripts/browser-check/make-fixture.mjs
//   node scripts/browser-check/accessibility.mjs
//
// Every /api call is mocked: no student data, no AI spend.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL || "http://127.0.0.1:3180";
const workspace = JSON.parse(readFileSync(join(HERE, "out", "fixture.json"), "utf8"));
const student = workspace.students[0].id;
const test = workspace.assessments[0].id;

let pass = 0;
const failures = [];
const check = (ok, name, detail) => {
  if (ok) pass++;
  else failures.push(name + (detail === undefined ? "" : " -- " + JSON.stringify(detail).slice(0, 600)));
  console.log((ok ? "  ok    " : "  FAIL  ") + name);
};

const browser = await chromium.launch({ executablePath: chromiumPath() });
async function open(options = {}) {
  let w = structuredClone(workspace);
  let revision = 1;
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, ...options });
  const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/workspace") {
      if (route.request().method() === "GET")
        return route.fulfill(json({ workspace: w, revision, aiReady: true, authProvider: "supabase", impersonating: null }));
      w = route.request().postDataJSON().workspace;
      return route.fulfill(json({ revision: ++revision }));
    }
    if (path === "/api/quota") return route.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true }));
    if (path === "/api/scans/session") return route.fulfill(json({ state: null, revision: 0 }));
    if (path === "/api/events") return route.fulfill({ status: 204, body: "" });
    return route.fulfill(json({ error: "Not available right now." }, 503));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return { ctx, page, go: (url) => page.goto(BASE + url, { waitUntil: "networkidle" }) };
}

/** Runs in the page: every visible run of text whose contrast is too low, in
 * each theme. Text over an image is skipped (it cannot be measured). */
function lowContrast(themes) {
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const seen = {};
  const rgba = (c) => {
    if (seen[c]) return seen[c];
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = c;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return (seen[c] = [r, g, b, a / 255]);
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const light = (c) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const texts = [...document.querySelectorAll("body *")].filter((e) => {
    if (/^(SCRIPT|STYLE|NOSCRIPT)$/.test(e.tagName)) return false;
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
    if (e.closest("[disabled],[aria-disabled=true],[aria-hidden=true],.sr-only")) return false;
    const box = e.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && getComputedStyle(e).visibility === "visible";
  });
  const found = {};
  for (const theme of themes) {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
    for (const e of texts) {
      const s = getComputedStyle(e);
      const layers = [];
      let image = false;
      let opacity = 1;
      for (let x = e; x; x = x.parentElement) {
        const q = getComputedStyle(x);
        opacity *= Number(q.opacity);
        if (layers.some((l) => l[3] === 1)) continue;
        if (q.backgroundImage !== "none") image = true;
        const bg = rgba(q.backgroundColor);
        if (bg[3]) layers.push(bg);
      }
      if (image) continue;
      const bg = layers.reverse().reduce((under, l) => over(l, under), [255, 255, 255]);
      const ink = rgba(s.color);
      const fg = over([ink[0], ink[1], ink[2], ink[3] * opacity], bg);
      const [a, b] = [light(fg), light(bg)];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const size = parseFloat(s.fontSize);
      const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
      // 0.05 allows for rounding each colour to whole steps.
      if (ratio < need - 0.05) found[(theme || "default") + " ." + String(e.className).slice(0, 40) + " " + e.textContent.trim().slice(0, 30)] = ratio.toFixed(2);
    }
  }
  delete document.documentElement.dataset.theme;
  return { measured: texts.length, found: Object.entries(found) };
}
const THEMES = ["", "forest", "teal", "ocean", "lavender", "plum", "blossom", "coral", "honey", "slate"];
const PAGES = [
  "/app", "/library", "/classes", "/lessons", "/reports?id=" + student, "/standards", "/guide", "/scan", "/diagnostics",
  "/students", "/students?id=" + student, "/resources", "/settings",
  ...["questions", "coverage", "key", "responses", "analysis"].map((t) => "/assessments?id=" + test + "&tab=" + t),
  "/", "/for-teachers", "/for-districts", "/pricing", "/contact", "/legal/privacy",
];

try {
  await Promise.all([0, 1].map(async (lane) => {
    const { ctx, page, go } = await open({ reducedMotion: "reduce" });
    for (let i = lane; i < PAGES.length; i += 2) {
      await go(PAGES[i]);
      await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important}" });
      const { measured, found } = await page.evaluate(lowContrast, THEMES);
      check(measured > 5 && !found.length, PAGES[i].replace(/id=[^&]+/, "id=…") + ": all text is readable in all 10 themes", found.slice(0, 8));
    }
    await ctx.close();
  }));

  const { ctx, page, go } = await open();
  const focused = () => page.evaluate(() => ({ text: document.activeElement.textContent.trim().slice(0, 40), dialog: !!document.activeElement.closest("[role=dialog],[role=alertdialog]") }));
  await go("/students?id=" + student);
  for (const name of ["Rename", "Remove from roster"]) {
    await page.getByRole("button", { name }).first().focus();
    await page.keyboard.press("Enter");
    await page.locator("[role=dialog],[role=alertdialog]").waitFor();
    let left = 0;
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      if (!(await focused()).dialog) left++;
    }
    check(!left, name + ": Tab stays inside the dialog", left);
    await page.keyboard.press("Escape");
    await page.locator("[role=dialog],[role=alertdialog]").waitFor({ state: "detached" });
    await page.waitForTimeout(100);
    const back = await focused();
    check(back.text === name, name + ": closing it puts focus back on the button", back);
  }
  await go("/app");
  const guide = page.locator(".getting-started .action").first();
  await guide.hover();
  await page.waitForTimeout(400);
  const hover = await guide.evaluate((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor].map((c) => c.match(/\d+/g).slice(0, 3).reduce((a, v) => a + Number(v), 0)); });
  check(hover[1] - hover[0] > 250, "the guide button stays readable under the pointer", hover);
  await go("/resources");
  const orphans = await page.evaluate(() => [...document.querySelectorAll("[aria-controls]")].filter((e) => e.getAttribute("role") === "tab" && !document.getElementById(e.getAttribute("aria-controls"))).length);
  check(orphans === 0, "no tab points a screen reader at a panel that is not there", orphans);
  await ctx.close();

  const quiet = await open({ reducedMotion: "reduce" });
  await quiet.go("/");
  const home = await quiet.page.evaluate(() => ({
    hidden: [...document.querySelectorAll("h1,h2,h3,p,li")].filter((e) => {
      let o = 1;
      for (let x = e; x; x = x.parentElement) o *= Number(getComputedStyle(x).opacity);
      return o < 0.9;
    }).length,
    placeholder: (document.body.innerText.match(/\[[A-Z][^\]]{4,}\]/g) || []).slice(0, 5),
  }));
  check(home.hidden === 0, "reduced motion: the home page shows all its text", home.hidden);
  check(!home.placeholder.length, "the home page shows no placeholder text", home.placeholder);
  await quiet.ctx.close();
} finally {
  await browser.close();
}
console.log(`\n${pass} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
process.exit(failures.length ? 1 : 0);
