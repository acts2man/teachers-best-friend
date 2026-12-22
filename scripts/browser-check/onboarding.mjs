// First-login welcome, set-up list and guided walkthrough (Troy, 22 Dec 2026),
// at 390x844 and 1280x800, tapping what each step says to tap.
//
// Proven when: a new account gets the welcome, makes a class and is walked
// through every step in order with the lit thing really on screen and clear of
// the card; nothing but the lit thing can be tapped; no AI request is made and
// the only saves are the class and where the teacher is with onboarding; it
// ends in their own class with "done" saved, and in their own class too when it
// is declined or ended early; stopping part-way, a refresh, Back through a test
// and starting again all work, with slow saves and a failed one; what is covered
// is out of a screen reader's reach; someone viewing the account gets none of
// it; and a teacher who already had an account is never sent through it.
// Sample data; every /api call is mocked, and a save from an older copy is
// refused as the server does.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const SHOTS = process.env.SHOTS;
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const fixture = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (ok, m, detail) => (ok ? pass : fail).push(m + (ok || detail === undefined ? "" : " -- " + JSON.stringify(detail).slice(0, 400)));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ executablePath: chromiumPath() });

async function open(phone, onboarding, extra = {}) {
  const state = { w: structuredClone(fixture), revision: 7, saves: [], ai: 0, errors: [], refused: 0, failNext: false, delay: extra.delay ?? 250 };
  if (onboarding) state.w.settings.onboarding = onboarding;
  Object.assign(state.w, extra.workspace);
  const ctx = await browser.newContext({ viewport: extra.size ?? (phone ? { width: Number(process.env.PHONE_W || 390), height: Number(process.env.PHONE_H || 844) } : { width: 1280, height: 800 }), isMobile: phone, hasTouch: phone, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route("**/api/**", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/workspace") {
      if (r.request().method() === "GET")
        return r.fulfill(json({ workspace: state.w, revision: state.revision, aiReady: true, authProvider: "supabase", impersonating: extra.impersonating ?? null }));
      const sent = r.request().postDataJSON();
      await new Promise((go) => setTimeout(go, state.delay));
      if (state.failNext) {
        state.failNext = false;
        return r.fulfill(json({ error: "Not saved." }, 500));
      }
      if (sent.revision !== state.revision) {
        state.refused++;
        return r.fulfill(json({ error: "This classroom changed in another tab." }, 409));
      }
      state.w = sent.workspace;
      state.saves.push(state.w);
      return r.fulfill(json({ revision: ++state.revision }));
    }
    if (path.startsWith("/api/analyze")) state.ai++;
    if (path === "/api/quota") return r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true }));
    if (path === "/api/scans/session") return r.fulfill(json({ state: null, revision: 0 }));
    if (path === "/api/events") return r.fulfill({ status: 204, body: "" });
    return r.fulfill(json({}, 503));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => state.errors.push(String(e).slice(0, 200)));
  return { ctx, page, state, tag: phone ? "phone" : "computer" };
}
const stepOf = (page) => page.locator(".tour").getAttribute("data-step");
const waitStep = (page, id) => page.waitForSelector(`.tour[data-step="${id}"] .tour-card`);
const press = (page, phone, x, y) => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));

/** The lit box and the card once they have stopped moving. */
async function settled(page) {
  let last = "";
  for (let i = 0; i < 30; i++) {
    const now = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { light: r(".tour-light"), card: r(".tour-card"), vw: innerWidth, vh: innerHeight, tap: !!document.querySelector(".tour-tap"), lost: /isn’t on your screen/.test(document.querySelector("#tour-text")?.textContent ?? "") };
    });
    if (JSON.stringify(now) === last && i > 5) return now;
    last = JSON.stringify(now);
    await page.waitForTimeout(110);
  }
  return JSON.parse(last);
}

/** Goes through every step, tapping what it says to tap. */
async function walk({ page, tag }, phone, by = "tap", clear = true) {
  const seen = [];
  for (let n = 0; n < 40; n++) {
    await page.waitForSelector(".tour-card");
    const id = await stepOf(page);
    const s = await settled(page);
    seen.push(id);
    if (SHOTS && by === "tap") await page.screenshot({ path: join(SHOTS, `${tag}-${String(n + 1).padStart(2, "0")}-${id}.png`) });
    const c = s.card;
    if (c.x < 0 || c.y < 0 || c.x + c.w > s.vw + 1 || c.y + c.h > s.vh + 1) check(false, `${tag}: ${id}: the card is fully on screen`, s);
    if (s.lost) check(false, `${tag}: ${id}: its target was found`, s);
    if (id === "finish") break;
    const l = s.light;
    const x = l.x + l.w / 2;
    const y = l.y + l.h / 2;
    const covered = Math.max(0, Math.min(l.x + l.w, c.x + c.w) - Math.max(l.x, c.x)) * Math.max(0, Math.min(l.y + l.h, c.y + c.h) - Math.max(l.y, c.y));
    if (clear) if (covered > l.w * l.h * 0.5 || (s.tap && covered > 0)) check(false, `${tag}: ${id}: the card is clear of what is lit`, s);
    if (l.h < (clear ? 20 : 8)) check(false, `${tag}: ${id}: what is lit is in view`, s);
    if (s.tap && by === "tap") await press(page, phone, x, y);
    else await page.locator(".tour-actions .action").click();
    await page.waitForFunction((was) => document.querySelector(".tour")?.getAttribute("data-step") !== was, id, { timeout: 12000 });
    // One part on its own closes at its end.
    if (!(await page.locator(".tour").count())) break;
  }
  return seen;
}

async function newTeacher(phone) {
  const t = await open(phone, { status: "new", at: "2026-12-22T00:00:00.000Z" });
  const { page, state, tag, ctx } = t;
  try {
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    const box = page.getByRole("dialog");
    await box.getByText("Welcome to GradeLume").waitFor();
    if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: join(SHOTS, `${tag}-00a-welcome.png`) }); }
    await box.getByLabel("What should we call you?").fill("Ms. Rivera");
    await box.getByRole("button", { name: "Continue" }).click();
    await box.getByLabel("Class name").fill("Period 3 · Math");
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${tag}-00b-class.png`) });
    await box.getByRole("button", { name: "Create class" }).click();
    await box.getByRole("button", { name: "Show me around" }).waitFor();
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${tag}-00c-look.png`) });
    check(state.w.classes.length === 2 && state.w.classes[1].name === "Period 3 · Math" && !state.w.classes[1].demo, `${tag}: the welcome makes the teacher's class`);
    check(state.w.settings.teacherName === "Ms. Rivera", `${tag}: and keeps their name`);
    check(state.w.activeClassId === "demo", `${tag}: the sample class stays open for the walkthrough`);
    await box.getByRole("button", { name: "Show me around" }).click();

    // Only the lit thing can be tapped, and on a step that explains, not even that.
    await waitStep(page, "start");
    const s = await settled(page);
    const under = await page.evaluate(({ x, y, w, h }) => [[x + w / 2, y + h / 2], [x + w - 80, y + 60], [innerWidth / 2, 20]].map(([a, b]) => !!document.elementFromPoint(a, b)?.closest(".tour")), s.light);
    check(under.every(Boolean), `${tag}: the screen behind an explaining step cannot be tapped`, under);

    const seen = await walk(t, phone);
    const want = ["start", "class", "credits", ...(phone ? ["menu"] : []), "go-classes", "class-card", "go-roster", "add-students", "student", "views", "go-scan", "scan-steps", "scan-standards", "go-library", "go-tests", "go-test", "test-tabs", "go-key", "go-work", "work-steps", "go-lessons", "grid", "plan", "go-reports", "report", "go-guide", "replay", "finish"];
    check(JSON.stringify(seen) === JSON.stringify(want), `${tag}: all ${want.length} steps come up in order`, seen);
    await page.getByRole("button", { name: "Finish" }).click();
    await page.waitForURL("**/app");
    await page.locator(".setup-list").waitFor();
    check(!(await page.locator(".tour").count()), `${tag}: the walkthrough is gone when it is finished`);
    check(state.w.settings.onboarding.status === "done", `${tag}: finished is saved to the account`);
    check(state.w.activeClassId === state.w.classes[1].id, `${tag}: it ends in the teacher's own class`);
    check(state.ai === 0, `${tag}: no AI request was made`, state.ai);
    check(state.saves.length === 3, `${tag}: three saves: the class, started, done`, state.saves.length);
    const kept = (w) => JSON.stringify([w.students, w.assessments, w.lessons]);
    check(kept(state.w) === kept(fixture), `${tag}: no student, test or lesson was added or changed`);
    if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: join(SHOTS, `${tag}-99-setup.png`) }); }
    await page.locator(".setup-list").getByRole("button", { name: "Do this next" }).click();
    await page.waitForURL("**/students");
    check(true, `${tag}: the set-up list leads to the roster next`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".view-enter").waitFor();
    await page.waitForTimeout(500);
    check(!(await page.locator(".tour, [role=dialog]").count()), `${tag}: it does not come back`);
    const side = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check(!side, `${tag}: nothing scrolls sideways`);
    check(!state.errors.length, `${tag}: no page errors`, state.errors);
  } catch (e) {
    check(false, `${tag}: new teacher`, String(e).slice(0, 300));
    await page.screenshot({ path: join(OUT, `onboarding-${tag}-failed.png`) }).catch(() => {});
  }
  await ctx.close();
}

async function stopAndReturn(phone) {
  const t = await open(phone, { status: "new", at: "2026-12-22T00:00:00.000Z" });
  const { page, state, ctx } = t;
  const tag = t.tag + ", stopping";
  try {
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Skip setup" }).click();
    await page.locator(".setup-list").waitFor();
    await page.waitForTimeout(700);
    check(state.w.settings.onboarding.status === "skipped" && state.w.classes.length === 1, `${tag}: skipping the welcome is saved and makes nothing`);
    await page.locator(".setup-list").getByRole("button", { name: "Show me around" }).click();
    await waitStep(page, "start");
    await page.locator(".tour-actions .action").click();
    await waitStep(page, "class");
    await page.getByRole("button", { name: "Back" }).click();
    await waitStep(page, "start");
    check(true, `${tag}: Back goes back`);
    await page.locator(".tour-actions .action").click();
    await waitStep(page, "class");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitStep(page, "class");
    check(true, `${tag}: a refresh carries on at the same step`);
    // The keyboard: Tab stays on the card and what is lit, Escape ends it.
    let out = 0;
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      if (!(await page.evaluate(() => !!document.activeElement?.closest(".tour-card,[data-tour]")))) out++;
    }
    check(!out, `${tag}: Tab stays inside`, out);
    await page.keyboard.press("Escape");
    await page.locator(".tour").waitFor({ state: "detached" });
    await page.waitForTimeout(700);
    check(state.w.settings.onboarding.status === "skipped", `${tag}: ending part-way is saved`);
    // One part of it, from How to use; and the browser's own Back in the middle.
    await page.goto(`${BASE}/guide`, { waitUntil: "domcontentloaded" });
    await page.locator(".walkthrough-replay").getByRole("button", { name: "Lesson Planning" }).click();
    await waitStep(page, "go-lessons");
    const s = await settled(page);
    await press(page, phone, s.light.x + s.light.w / 2, s.light.y + s.light.h / 2);
    await waitStep(page, "grid");
    await page.goBack();
    await page.waitForURL("**/lessons", { timeout: 8000 });
    await page.waitForFunction(() => document.querySelector(".tour[data-step=grid] .tour-light"), null, { timeout: 8000 });
    check(true, `${tag}: leaving a step's screen brings the teacher back to it`);
    const before = state.saves.length;
    await page.locator(".tour-actions .action").click();
    await waitStep(page, "plan");
    await page.getByRole("button", { name: "Finish" }).click();
    await page.locator(".tour").waitFor({ state: "detached" });
    await page.waitForTimeout(500);
    check(state.saves.length === before && state.w.settings.onboarding.status === "skipped", `${tag}: one part ends with that part, and is not called the whole app`);
    check(!state.errors.length, `${tag}: no page errors`, state.errors);
  } catch (e) {
    check(false, tag, String(e).slice(0, 300));
    await page.screenshot({ path: join(OUT, `onboarding-${t.tag}-stop-failed.png`) }).catch(() => {});
  }
  await ctx.close();
}

async function existingTeacher(phone) {
  // Their own class, with nobody in it: every step that needs data steps aside.
  const mine = { id: "mine", name: "Period 1", grade: 4, framework: "California", demo: false };
  const t = await open(phone, null, { workspace: { classes: [mine], activeClassId: "mine", students: [], assessments: [] } });
  const { page, state, ctx } = t;
  const tag = t.tag + ", existing teacher";
  try {
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.locator(".getting-started").waitFor();
    await page.waitForTimeout(600);
    check(!(await page.locator(".tour, [role=dialog], .setup-list").count()), `${tag}: is not sent through it`);
    await page.getByRole("button", { name: "Show me around" }).click();
    const seen = await walk(t, phone, "next");
    check(!seen.some((x) => ["go-test", "test-tabs", "student", "report"].includes(x)) && seen.at(-1) === "finish", `${tag}: an empty class is walked with Next alone, ${seen.length} steps`, seen);
    await page.getByRole("button", { name: "Finish" }).click();
    await page.waitForURL("**/app");
    await page.waitForTimeout(900);
    check(state.w.settings.onboarding?.status === "done" && state.saves.length === 1 && state.ai === 0, `${tag}: only "done" is saved`, state.saves.length);
    check(!(await page.locator(".setup-list").count()), `${tag}: and no set-up list appears`);
    check(!state.errors.length, `${tag}: no page errors`, state.errors);
  } catch (e) {
    check(false, tag, String(e).slice(0, 300));
    await page.screenshot({ path: join(OUT, `onboarding-${t.tag}-existing-failed.png`) }).catch(() => {});
  }
  await ctx.close();

  // With the sample class, answered with Next alone: it makes the tap itself.
  const n = await open(phone, null);
  try {
    await n.page.goto(`${BASE}/guide`, { waitUntil: "domcontentloaded" });
    await n.page.locator(".walkthrough-replay").getByRole("button", { name: "Grading" }).click();
    const seen = await walk(n, phone, "next");
    check(seen.includes("work-steps") && n.state.ai === 0, `${t.tag}: Next alone opens the sample test and its tabs`, seen);
  } catch (e) {
    check(false, `${t.tag}: Next alone in the sample class`, String(e).slice(0, 300));
  }
  await n.ctx.close();

  const v = await open(phone, { status: "new", at: "2026-12-22T00:00:00.000Z" }, { impersonating: { teacherEmail: "demo@example.com" } });
  await v.page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
  await v.page.locator(".view-enter").waitFor();
  await v.page.waitForTimeout(500);
  check(!(await v.page.getByText("Welcome to GradeLume").count()) && !v.state.saves.length, `${t.tag}: someone viewing a new teacher's account does not get their welcome`);
  await v.ctx.close();
}

const NEW = { status: "new", at: "2026-12-22T00:00:00.000Z" };
const run = (name, phone, onboarding, extra, body) => async () => {
  const t = await open(phone, onboarding, extra);
  const tag = `${t.tag}, ${name}`;
  try {
    await body(t, (ok, m, detail) => check(ok, `${tag}: ${m}`, detail));
    check(!t.state.refused && !t.state.ai && !t.state.errors.length, `${tag}: no refused save, AI request or page error`, [t.state.refused, t.state.ai, t.state.errors]);
  } catch (e) {
    check(false, tag, String(e).slice(0, 300));
    await t.page.screenshot({ path: join(OUT, `onboarding-${t.tag}-${name.replace(/\W+/g, "-")}-failed.png`) }).catch(() => {});
  }
  await t.ctx.close();
};
const makeClass = async (page) => {
  await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Class name").fill("Period 3");
  await page.getByRole("button", { name: "Create class" }).click();
  await page.getByRole("button", { name: "Show me around" }).waitFor();
};
const tapLit = async (page, phone) => {
  const s = await settled(page);
  await press(page, phone, s.light.x + s.light.w / 2, s.light.y + s.light.h / 2);
};
const ended = async (page) => {
  await page.locator(".tour").waitFor({ state: "detached" });
  await page.waitForTimeout(1200);
};
const inOwn = (state) => state.w.activeClassId === state.w.classes.find((c) => !c.demo)?.id;

const endings = (phone) => [
  run("declined after making a class", phone, NEW, {}, async ({ page, state }, ok) => {
    await makeClass(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "look around myself" }).waitFor();
    ok(!(await page.getByLabel("Class name").count()), "a refresh does not ask for the class again");
    await page.getByRole("button", { name: "look around myself" }).click();
    await page.waitForTimeout(900);
    ok(inOwn(state) && state.w.settings.onboarding.status === "skipped", "ends in their own class");
  }),
  run("ended on the sample test", phone, NEW, { delay: 700 }, async ({ page, state }, ok) => {
    await makeClass(page);
    await page.getByRole("button", { name: "Show me around" }).click();
    for (let id = "start"; id !== "go-key"; ) {
      await waitStep(page, id);
      await settled(page);
      await page.locator(".tour-actions .action").click();
      await page.waitForFunction((was) => document.querySelector(".tour")?.getAttribute("data-step") !== was, id);
      id = await stepOf(page);
    }
    await waitStep(page, "go-key");
    await page.getByRole("button", { name: "End walkthrough" }).click();
    await ended(page);
    ok(inOwn(state) && state.w.settings.onboarding.status === "skipped", "ends in their own class");
    ok(!state.w.settings.lastWorkedOn && !(await page.evaluate(() => localStorage.getItem("tbf:last-worked-on"))), "the sample test is not kept as where they left off");
    ok(!(await page.locator("[inert]").count()), "the page is given back");
  }),
  run("a save that fails", phone, NEW, {}, async ({ page, state }, ok) => {
    await makeClass(page);
    state.failNext = true;
    await page.getByRole("button", { name: "Show me around" }).click();
    await waitStep(page, "start");
    for (const id of phone ? ["start", "class", "credits", "menu", "go-classes"] : ["start", "class", "credits", "go-classes"]) {
      await waitStep(page, id);
      await settled(page);
      await page.locator(".tour-actions .action").click();
    }
    await waitStep(page, "class-card");
    await page.getByRole("button", { name: "End walkthrough" }).click();
    await ended(page);
    ok(!(await page.getByRole("dialog").count()), "the welcome does not come back up");
    ok(inOwn(state) && state.w.settings.onboarding.status === "skipped", "and the ending is saved");
  }),
  run("tab closed part-way", phone, NEW, {}, async ({ page, state, ctx }, ok) => {
    await makeClass(page);
    await page.getByRole("button", { name: "Show me around" }).click();
    await waitStep(page, "start");
    ok(state.w.activeClassId === "demo" && state.w.settings.onboarding.status === "started", "is in the sample class while it runs");
    await page.close();
    const next = await ctx.newPage();
    await next.goto(`${BASE}/scan`, { waitUntil: "domcontentloaded" });
    await next.locator(".view-enter").waitFor();
    await next.waitForTimeout(1200);
    ok(inOwn(state) && state.w.settings.onboarding.status === "skipped" && !(await next.locator(".tour").count()), "opens in their own class next time");
  }),
  run("changing their mind during a slow save", phone, NEW, { delay: 1500 }, async ({ page, state }, ok) => {
    await makeClass(page);
    await page.getByRole("button", { name: "Show me around" }).click();
    await page.keyboard.press("Escape");
    ok(await page.getByRole("button", { name: "look around myself" }).isDisabled(), "the other answer waits");
    await waitStep(page, "start");
    await page.getByRole("button", { name: "End walkthrough" }).click();
    await ended(page);
    await page.waitForTimeout(800);
    ok(inOwn(state) && state.w.settings.onboarding.status === "skipped", "and then it can be ended");
  }),
  run("someone else's left in the tab", phone, NEW, {}, async ({ page }, ok) => {
    await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => sessionStorage.setItem("gradelume:walkthrough", JSON.stringify({ step: "grid", at: Date.now() })));
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.getByText("Welcome to GradeLume").waitFor();
    ok(!(await page.locator(".tour").count()), "a new account gets its welcome first");
  }),
  run("shown around again from their own class", phone, { status: "skipped", at: NEW.at }, { workspace: { classes: [...fixture.classes, { id: "a", name: "A", grade: 4, framework: "California", demo: false }, { id: "b", name: "B", grade: 4, framework: "California", demo: false }], activeClassId: "b" } }, async ({ page, state }, ok) => {
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.locator(".setup-list").getByRole("button", { name: "Show me around" }).click();
    await waitStep(page, "start");
    ok(state.w.activeClassId === "demo", "uses the sample class");
    while ((await stepOf(page)) !== "go-classes") {
      const id = await stepOf(page);
      await settled(page);
      await page.locator(".tour-actions .action").click();
      await page.waitForFunction((was) => document.querySelector(".tour")?.getAttribute("data-step") !== was, id);
      await page.waitForSelector(".tour-card");
    }
    await settled(page);
    await page.getByRole("button", { name: "End walkthrough" }).click();
    await ended(page);
    ok(state.w.activeClassId === "b" && !state.w.settings.onboarding.home, "and goes back to the class they were in");
    ok(!phone || !(await page.locator('[data-tour="nav-classes"]').isVisible()), "with the menu closed again");
  }),
  run("tab closed when shown around again", phone, { status: "started", at: NEW.at, home: "b" }, { workspace: { classes: [...fixture.classes, { id: "a", name: "A", grade: 4, framework: "California", demo: false }, { id: "b", name: "B", grade: 4, framework: "California", demo: false }] } }, async ({ page, state }, ok) => {
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.locator(".setup-list").waitFor();
    await page.waitForTimeout(1000);
    ok(state.w.activeClassId === "b", "opens in the class it was started from");
  }),
  run("started again from How to use", phone, { status: "skipped", at: NEW.at }, { delay: 700 }, async ({ page, state }, ok) => {
    await page.goto(`${BASE}/guide`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Start the walkthrough" }).click();
    await waitStep(page, "start");
    await page.keyboard.press("Escape");
    await ended(page);
    await page.getByRole("button", { name: "Hide this list" }).click();
    await page.waitForTimeout(1000);
    ok(state.w.settings.onboarding.hideSteps === true, "the next save after it goes through");
  }),
  run("Back through the test", phone, null, {}, async ({ page }, ok) => {
    await page.goto(`${BASE}/guide`, { waitUntil: "domcontentloaded" });
    // Someone in the middle of the whole walkthrough, not one part of it.
    await page.evaluate(() => sessionStorage.setItem("gradelume:walkthrough", JSON.stringify({ step: "go-lessons", at: Date.now() })));
    await page.reload({ waitUntil: "domcontentloaded" });
    const seen = [];
    let slowest = 0;
    for (let i = 0; i < 12; i++) {
      await page.waitForSelector(".tour-card");
      const s = await settled(page);
      const id = await stepOf(page);
      seen.push(id);
      if (s.lost) ok(false, `${id} is found`);
      if (id === "go-library") break;
      const at = Date.now();
      await page.getByRole("button", { name: "Back" }).click();
      await page.waitForFunction((was) => document.querySelector(".tour")?.getAttribute("data-step") !== was, id);
      await page.waitForSelector(".tour-card");
      slowest = Math.max(slowest, Date.now() - at);
    }
    ok(JSON.stringify(seen) === JSON.stringify(["go-lessons", "go-test", "go-tests", "go-library"]), "goes back past the closed test to the list it is opened from", seen);
    ok(slowest < 4000, "and there is always a card to answer", slowest);
    // Forward again and back from inside the open test.
    for (const id of ["go-library", "go-tests", "go-test"]) {
      await waitStep(page, id);
      await tapLit(page, phone);
    }
    await waitStep(page, "test-tabs");
    await settled(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.waitForSelector('.tour[data-step="go-test"] .tour-light');
    ok(true, "Back from an open test shows the list again");
  }),
  run("screen reader", phone, null, {}, async ({ page }, ok) => {
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Show me around" }).click();
    await waitStep(page, "start");
    const reach = () => page.evaluate(() => [...document.querySelectorAll("a[href],button,input,select,[role=combobox]")].filter((e) => !e.closest("[inert],.tour") && e.getClientRects().length).map((e) => e.closest("[data-tour]")?.dataset.tour ?? e.textContent.slice(0, 30)));
    let left = await reach();
    ok(!left.length, "nothing behind an explaining step can be reached", left);
    while ((await stepOf(page)) !== "go-classes") {
      const id = await stepOf(page);
      await settled(page);
      await page.locator(".tour-actions .action").click();
      await page.waitForFunction((was) => document.querySelector(".tour")?.getAttribute("data-step") !== was, id);
      await page.waitForSelector(".tour-card");
    }
    await settled(page);
    left = await reach();
    ok(left.length === 1 && left[0] === "nav-classes", "only the lit thing can be reached on a step to tap", left);
  }),
  run("viewed by someone else", phone, NEW, { impersonating: { teacherEmail: "demo@example.com" } }, async ({ page, state }, ok) => {
    await page.goto(`${BASE}/guide`, { waitUntil: "domcontentloaded" });
    await page.locator(".view-enter").waitFor();
    ok(!(await page.locator(".walkthrough-replay").count()), "How to use has no start button");
    await page.evaluate(() => sessionStorage.setItem("gradelume:walkthrough", JSON.stringify({ step: "start", at: Date.now() })));
    await page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await page.locator(".view-enter").waitFor();
    await page.waitForTimeout(700);
    ok(!(await page.locator(".tour, .setup-list, .getting-started, [role=dialog]").count()) && !state.saves.length, "no welcome, list or walkthrough, even one left running");
  }),
];
// Small and sideways phones, answered with Next: never off the screen or stuck.
const sizes = [[667, 331], [844, 340], [375, 553], [320, 568], [568, 232]].map(([width, height]) =>
  run(`${width}x${height}`, true, null, { size: { width, height } }, async (t, ok) => {
    await t.page.goto(`${BASE}/app`, { waitUntil: "domcontentloaded" });
    await t.page.getByRole("button", { name: "Show me around" }).click();
    const seen = await walk({ page: t.page, tag: `phone ${width}x${height}` }, true, "next", false);
    ok(seen.at(-1) === "finish", `reaches the end, ${seen.length} steps`, seen);
  }));

// A few at a time: all at once starves a small machine and clicks time out.
const jobs = [...[false, true].flatMap((phone) => [() => newTeacher(phone), () => stopAndReturn(phone), () => existingTeacher(phone), ...endings(phone)]), ...sizes];
await Promise.all(Array.from({ length: 5 }, async () => {
  while (jobs.length) await jobs.shift()();
}));
await browser.close();
for (const x of pass) console.log("PASS", x);
for (const x of fail) console.log("FAIL", x);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
