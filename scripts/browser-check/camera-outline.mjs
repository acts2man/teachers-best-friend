// The page outline (Troy, 30 Dec 2026: over a coffee cup the dotted line jumped
// back and forth at odd angles, and Auto photographed the cup), in the real
// in-app camera with Auto on, fed Chromium's fake camera with made-up footage
// from a trembling hand. Proven when:
//   - over a cup on a table: no outline is ever drawn, Auto takes nothing, and
//     after a moment the hint says "Fit the whole page in view, or tap the
//     shutter";
//   - over a page beside other things: the outline sits on the page and moves
//     no more than the hand does, "Hold steady" shows, and Auto takes exactly
//     one photo.
// The overlay canvas is read directly, about every 60 ms.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = chromiumPath();
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const VW = 720, VH = 1280, FRAMES = 20;
const SHAKE = 5; // px of the video each way: about 3 on the screen
/** A looping .y4m of a brightness function, shaken and with sensor noise. */
function video(name, at) {
  const parts = [Buffer.from(`YUV4MPEG2 W${VW} H${VH} F10:1 Ip A1:1 C420jpeg\n`)];
  const uv = Buffer.alloc((VW / 2) * (VH / 2) * 2, 128);
  let s = 7;
  for (let f = 0; f < FRAMES; f++) {
    const a = (f / FRAMES) * 2 * Math.PI;
    const dx = Math.round(SHAKE * Math.sin(a * 3)), dy = Math.round(SHAKE * Math.cos(a * 2));
    const y = Buffer.alloc(VW * VH);
    for (let r = 0; r < VH; r++)
      for (let c = 0; c < VW; c++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        y[r * VW + c] = Math.max(0, Math.min(255, at(c - dx, r - dy) + ((s >>> 16) % 25) - 12));
      }
    parts.push(Buffer.from("FRAME\n"), y, uv);
  }
  const file = join(tmpdir(), name + ".y4m");
  writeFileSync(file, Buffer.concat(parts));
  return file;
}
const oval = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
const CUP = video("tbf-outline-cup", (x, y) => {
  if (oval(x, y, 360, 420, 180, 70)) return 90;
  if (oval(x, y, 360, 460, 215, 150)) return 205;
  if (oval(x, y, 360, 590, 300, 190)) return 185;
  if (oval(x, y, 70, 120, 100, 260)) return 120;
  if (x > 540 && y < 250 + (x - 540) * 0.4) return 40;
  return 105 + 10 * Math.sin(y * 0.09 + x * 0.01);
});
const PAGE = { x0: 80, y0: 260, x1: 640, y1: 985 };
const DESK = video("tbf-outline-page", (x, y) => {
  if (x >= PAGE.x0 && x < PAGE.x1 && y >= PAGE.y0 && y < PAGE.y1) {
    const v = y - PAGE.y0, u = x - PAGE.x0;
    return v > 60 && v < 680 && v % 34 < 4 && u > 45 && u < 330 + (Math.floor(v / 34) % 4) * 50 ? 50 : 230;
  }
  if (oval(x, y, 90, 90, 80, 80) || (x > 560 && y < 150) || (x < 200 && y > 1080)) return 35;
  return 110;
});

async function openCamera(video, W, H) {
  const browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + video],
  });
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, permissions: ["camera"] });
  await ctx.route("**/api/workspace", (r) =>
    r.request().method() === "GET"
      ? r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }))
      : r.fulfill(json({ revision: 8 })),
  );
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  // Keeps what it is sent, as the account does: a save acknowledged and then
  // answered with "nothing here" reads as the other device clearing the scan.
  let scanSession = { state: null, revision: 0 };
  await ctx.route("**/api/scans/session**", (r) => {
    const method = r.request().method();
    if (method === "GET") return r.fulfill(json(scanSession));
    scanSession = method === "PUT"
      ? { state: JSON.parse(r.request().postData()).state, revision: scanSession.revision + 1 }
      : { state: null, revision: 0 };
    return r.fulfill(json({ ok: true, revision: scanSession.revision }));
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(`${BASE}/assessments?id=ela-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
  await page.getByRole("button", { name: /Scan student work/ }).click();
  await page.waitForFunction(() => {
    const b = document.querySelector("button.scan-camera-shutter");
    return b && !b.disabled;
  }, null, { timeout: 30000 });
  return { browser, page, errors };
}

const thumbs = (page) => page.locator(".scan-camera-thumb").count();

/** Watches the overlay: per look, the box round what is drawn, or null. */
const watch = (page, ms) =>
  page.evaluate(async (ms) => {
    const looks = [];
    const end = performance.now() + ms;
    while (performance.now() < end) {
      const c = document.querySelector(".scan-camera-overlay");
      const { width: w, height: h } = c;
      const d = w && h ? c.getContext("2d").getImageData(0, 0, w, h).data : [];
      let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      for (let i = 3; i < d.length; i += 4)
        if (d[i] > 120) {
          const p = (i - 3) / 4, x = p % w, y = (p - x) / w;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      looks.push(x1 < 0 ? null : [x0, y0, x1, y1]);
      await new Promise((r) => setTimeout(r, 60));
    }
    return looks;
  }, ms);

for (const [W, H] of [[390, 844], [412, 915]]) {
  const tag = `${W}x${H}`;
  {
    const { browser, page, errors } = await openCamera(CUP, W, H);
    try {
      const looks = await watch(page, 4000);
      const drawn = looks.filter(Boolean).length;
      check(looks.length > 20 && drawn === 0, `${tag}: over a cup, no outline (${drawn} of ${looks.length} looks)`);
      check((await thumbs(page)) === 0, `${tag}: and Auto photographs nothing (${await thumbs(page)})`);
      const hint = await page.locator(".scan-camera-hint").allInnerTexts();
      check(hint.join() === "Fit the whole page in view, or tap the shutter", `${tag}: the hint says what Auto waits for ("${hint.join()}")`);
      const hb = await page.locator(".scan-camera-hint").boundingBox();
      const tb = await page.locator(".scan-camera-tip").boundingBox();
      check(!!hb && !!tb && hb.y + hb.height <= tb.y && hb.x >= 0 && hb.x + hb.width <= W, `${tag}: on screen, clear of the first-open tip`);
      await page.screenshot({ path: join(OUT, `camera-outline-cup-${tag}.png`) });
      check(errors.length === 0, `${tag}: cup -- no page errors ${errors.join(" | ")}`);
    } catch (e) {
      fail.push(`${tag} cup: stopped -- ${String(e.message || e).split("\n")[0]}`);
    }
    await browser.close();
  }
  {
    const { browser, page, errors } = await openCamera(DESK, W, H);
    try {
      await page.waitForFunction(() => /Hold steady/.test(document.querySelector(".scan-camera-guide")?.textContent || ""), null, { timeout: 8000 });
      const looks = await watch(page, 4000);
      const drawn = looks.filter(Boolean);
      check(looks.length > 20 && drawn.length === looks.length, `${tag}: over a page, the outline stays up (${drawn.length} of ${looks.length} looks)`);
      // Where the page is on the screen: object-fit cover, centred.
      const k = Math.max(W / VW, H / VH), ox = (W - VW * k) / 2, oy = (H - VH * k) / 2;
      const want = [PAGE.x0 * k + ox, PAGE.y0 * k + oy, PAGE.x1 * k + ox, PAGE.y1 * k + oy];
      const off = Math.max(...drawn.map((b) => Math.max(...b.map((v, i) => Math.abs(v - want[i])))));
      check(off <= SHAKE * k + 6, `${tag}: on the page's edges (at worst ${off.toFixed(1)} px off, shake included)`);
      const step = Math.max(...drawn.slice(1).map((b, n) => Math.max(...b.map((v, i) => Math.abs(v - drawn[n][i])))));
      check(step <= SHAKE * 2 * k + 2, `${tag}: and never jumps (biggest move ${step.toFixed(1)} px)`);
      check((await thumbs(page)) === 1, `${tag}: Auto takes one photo of it (${await thumbs(page)})`);
      await page.screenshot({ path: join(OUT, `camera-outline-page-${tag}.png`) });
      check(errors.length === 0, `${tag}: page -- no page errors ${errors.join(" | ")}`);
    } catch (e) {
      fail.push(`${tag} page: stopped -- ${String(e.message || e).split("\n")[0]}`);
      await page.screenshot({ path: join(OUT, `camera-outline-FAILED-${tag}.png`) });
    }
    await browser.close();
  }
}
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
