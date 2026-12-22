// The public pages (rebuilt 22 Dec 2026), at 1366x768, 820x1180, 390x844 and a
// phone on its side: nothing scrolls sideways, no page error or missing file,
// the menu reaches every page, links shared from the old one-page site still
// arrive, and the home page's 3D stack either runs or leaves its picture up.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3180";
const PAGES = ["/", "/for-teachers", "/for-districts", "/pricing", "/contact", "/legal/privacy"];
const MENU = [["For teachers", "/for-teachers"], ["For districts", "/for-districts"], ["Pricing", "/pricing"], ["Home", "/"]];

let pass = 0;
const failures = [];
const check = (ok, name, detail) => {
  if (ok) pass++;
  else failures.push(name + (detail === undefined ? "" : " -- " + JSON.stringify(detail).slice(0, 400)));
  console.log((ok ? "  ok    " : "  FAIL  ") + name);
};

const browser = await chromium.launch({ executablePath: chromiumPath() });
try {
  for (const [width, height] of [[1366, 768], [820, 1180], [390, 844], [844, 390]]) {
    const at = `${width}x${height}`;
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    const wrong = [];
    page.on("pageerror", (e) => wrong.push(String(e).slice(0, 200)));
    page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(BASE)) wrong.push(`${r.status()} ${r.url()}`); });
    for (const path of PAGES) {
      await page.goto(BASE + path, { waitUntil: "load" });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(wide <= 1, `${at} ${path}: does not scroll sideways`, wide);
      const h1 = await page.locator("h1").count();
      check(h1 === 1, `${at} ${path}: one main heading`, h1);
    }
    await page.goto(BASE + "/", { waitUntil: "load" });
    for (const [name, path] of MENU) {
      const burger = page.locator(".m-burger");
      if (await burger.isVisible()) await burger.click();
      await page.locator("header nav").getByRole("link", { name, exact: true }).click();
      await page.waitForURL(BASE + path);
      check(true, `${at}: the menu opens ${name}`);
    }
    check(!wrong.length, `${at}: no page errors or missing files`, wrong);
    await ctx.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  for (const [old, now] of [["#pricing", "/pricing"], ["#districts", "/for-districts"], ["#privacy", "/for-districts"], ["#how", "/for-teachers"], ["#coverage", "/for-teachers#coverage"]]) {
    await page.goto("about:blank");
    await page.goto(BASE + "/" + old);
    await page.waitForURL(BASE + now);
    check(true, `the old link /${old} arrives at ${now}`);
  }
  const under = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 600));
    return document.querySelector("#coverage h2").getBoundingClientRect().top - document.querySelector("header").getBoundingClientRect().bottom;
  });
  check(under > 0 && under < 700, "the coverage heading is in view, clear of the top bar", under);

  // Scrolled through, each chapter's words show in turn.
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.waitForTimeout(1500);
  for (let i = 0; i < 5; i++) {
    await page.evaluate((k) => {
      const e = document.querySelector(".ls");
      scrollTo({ top: e.offsetTop + (e.offsetHeight - innerHeight) * Math.min(1, k / 4.4), behavior: "instant" });
    }, i);
    const shown = await page.waitForFunction((k) => {
      const o = [...document.querySelectorAll(".ls-cap")].map((c) => Number(getComputedStyle(c).opacity));
      return o[k] > 0.95 && o.filter((x) => x > 0.05).length === 1;
    }, i, { timeout: 15000 }).then(() => true, () => false);
    check(shown, `home: chapter ${i + 1} shows on its own`);
  }

  // The steps are down the right side, and each one goes to its chapter.
  const rail = page.getByRole("navigation", { name: "Steps in the story" });
  const box = await rail.boundingBox();
  check(box && box.x > 1366 * 0.8 && box.y > 100 && box.y + box.height < 768 - 100, "home: the steps are on the right, halfway down", box);
  await rail.getByRole("button", { name: "Group" }).click();
  const went = await page.waitForFunction(() => {
    const c = document.querySelectorAll(".ls-cap");
    return Number(getComputedStyle(c[2]).opacity) > 0.95 && document.querySelector('.ls-rail [aria-current="step"]')?.textContent === "Group";
  }, null, { timeout: 40000 }).then(() => true, () => false);
  check(went, "home: pressing a step goes to it");

  // Turning the wheel plays as one glide: forward only, spread over many frames.
  await page.waitForTimeout(2500);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForFunction(() => Number(document.querySelector(".ls-rail").style.getPropertyValue("--at")) === 0, null, { timeout: 40000 });
  await page.evaluate(() => {
    window.steps = [];
    const e = document.querySelector(".ls-rail");
    const go = () => { window.steps.push(Number(e.style.getPropertyValue("--at"))); window.watching = requestAnimationFrame(go); };
    go();
  });
  await page.mouse.move(700, 400);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(60); }
  await page.waitForTimeout(3000);
  const glide = await page.evaluate(() => { cancelAnimationFrame(window.watching); return window.steps; });
  const moves = glide.slice(1).map((v, i) => v - glide[i]).filter((v) => v !== 0);
  check(moves.length >= 5 && moves.every((v) => v > 0), "home: the wheel moves the story in one glide", { moves: moves.length, back: moves.filter((v) => v < 0).length });

  // A step pressed while the story plays itself wins, and the page stays there.
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.getByRole("button", { name: "Watch it happen" }).click();
  await page.waitForTimeout(1500);
  await rail.getByRole("button", { name: "Reteach" }).click();
  await page.waitForTimeout(6000);
  const rest = await page.evaluate(async () => {
    const a = scrollY;
    await new Promise((r) => setTimeout(r, 1200));
    const e = document.querySelector(".ls");
    return { a, b: scrollY, want: ((e.offsetHeight - innerHeight) * 4) / 4.4 };
  });
  check(rest.a === rest.b && Math.abs(rest.b - rest.want) < 3, "home: a step pressed during the playback stays put", rest);
  await ctx.close();

  // Phones and tablets: the 3D scene keeps clear of the menu bar and the words.
  // Papers are the only near-white thing drawn on the canvas.
  for (const [width, height] of [[390, 664], [360, 640], [390, 844], [820, 1180], [800, 600]]) {
    const small = await browser.newContext({ viewport: { width, height } });
    const p = await small.newPage();
    await p.goto(BASE + "/", { waitUntil: "load" });
    const live = await p.waitForSelector(".ls.is-live", { timeout: 30000 }).then(() => true, () => false);
    if (!live) {
      // Only a browser with no 3D at all may skip this: then there is no scene to measure.
      const can = await p.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
      if (can) check(false, `${width}x${height}: the 3D scene starts`);
      else console.log(`  skip  ${width}x${height}: this browser has no 3D`);
      await small.close();
      continue;
    }
    for (let i = 0; i < 5; i++) {
      await p.evaluate((k) => {
        const e = document.querySelector(".ls");
        scrollTo({ top: e.offsetTop + (e.offsetHeight - innerHeight) * Math.min(1, k / 4.4), behavior: "instant" });
      }, i);
      await p.waitForFunction((k) => Number(getComputedStyle(document.querySelectorAll(".ls-cap")[k]).opacity) > 0.99, i, { timeout: 40000 }).catch(() => {});
      await p.waitForTimeout(700);
      const [barEnd, wordsStart] = await p.evaluate((k) => {
        const c = document.querySelectorAll(".ls-cap")[k];
        return [document.querySelector("header").getBoundingClientRect().bottom, c.getBoundingClientRect().top];
      }, i);
      const style = await p.addStyleTag({ content: "header,.ls-cap,.ls-rail,.ls-still{visibility:hidden!important}.ls-cap *{visibility:hidden!important}.ls-stage{background:#000!important}" });
      const png = (await p.screenshot()).toString("base64");
      await style.evaluate((s) => s.remove());
      const [top, bottom] = await p.evaluate(async (src) => {
        const img = await createImageBitmap(await (await fetch("data:image/png;base64," + src)).blob());
        const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
        c.drawImage(img, 0, 0);
        const d = c.getImageData(0, 0, img.width, img.height).data;
        let a = -1, b = -1;
        for (let y = 0; y < img.height; y++) {
          let n = 0;
          for (let x = 0; x < img.width; x++) { const o = (y * img.width + x) * 4; if (Math.min(d[o], d[o + 1], d[o + 2]) > 150) n++; }
          if (n > 6) { if (a < 0) a = y; b = y; }
        }
        return [a, b];
      }, png);
      check(top > barEnd && bottom < wordsStart && bottom - top > 60, `${width}x${height} chapter ${i + 1}: the scene is clear of the bar and the words`, { barEnd, top, bottom, wordsStart });
    }
    await small.close();
  }

  // The 3D files blocked: the words and the picture of the stack stay.
  const blocked = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await blocked.route("**/images/stack/sheets.webp", (r) => r.abort());
  const plain = await blocked.newPage();
  await plain.goto(BASE + "/", { waitUntil: "load" });
  await plain.waitForTimeout(2000);
  const left = await plain.evaluate(() => ({
    live: document.querySelector(".ls").classList.contains("is-live"),
    picture: document.querySelector(".ls-still img").naturalWidth > 0 && getComputedStyle(document.querySelector(".ls-still img")).opacity === "1",
    words: getComputedStyle(document.querySelector(".ls-cap")).opacity === "1",
  }));
  check(!left.live && left.picture && left.words, "home: with the 3D blocked, the picture and the words stay", left);
  await blocked.close();
} finally {
  await browser.close();
}
console.log(`\n${pass} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
process.exit(failures.length ? 1 : 0);
