// One class scan open in two places (22 Dec 2026). Two "devices" are two
// browser profiles, two "tabs" share one; all use one account that keeps the
// route's rule: one save per revision, 409 with the newer scan otherwise.
//   1. corrections to different papers on two devices both stand, on both;
//   2. one paper given to two students is asked about on both, and cannot be
//      saved until someone answers;
//   3. two tabs grading one scan send the class once, and so do two devices;
//      the other says so, and shows the students afterwards;
//   4. pages added on both devices at once stay with their own student;
//   5. "Start over" beside a save on its way clears the scan for good;
//   6. a name spelled two ways is a question with a one-tap suggestion;
//   7. an answer given offline does not land on a paper of the next scan;
//   8. leaving the page while it grades and coming back is not "another tab";
//   9. a PDF that cannot be opened and is too big to send is refused at once;
//  10. saving a class just after a correction on the other device shows the
//      correction and saves nothing until it is tapped again;
//  11. "Start over" takes only the pages that were on that screen;
//  12. a match changed on the other device while the class is being saved, or
//      its essays scored, is said and stays on screen, never dropped.
// Every check is by page id, not by what a row looks like. Demo workspace,
// placeholder names, /api/* mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL || "http://127.0.0.1:3180";
const FIXTURE = readFileSync(join(HERE, "out", "fixture.json"), "utf8");
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
const browser = await chromium.launch({ executablePath: chromiumPath() });

const maker = await browser.newPage();
const pictures = await maker.evaluate(() =>
  [1, 2, 3, 4, 5, 6].map((n) => {
    const c = document.createElement("canvas");
    c.width = 600;
    c.height = 800;
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, 600, 800);
    x.fillStyle = "#111";
    x.font = "40px sans-serif";
    x.fillText("Page " + n, 40, 80 + n * 20);
    return c.toDataURL("image/jpeg").split(",")[1];
  }),
);
const file = (n) => ({ name: "p" + n + ".jpg", mimeType: "image/jpeg", buffer: Buffer.from(pictures[n - 1], "base64") });

const base = JSON.parse(FIXTURE);
base.classes = base.classes.map((c) => ({ ...c, demo: false }));
base.assessments = base.assessments.map((a) => (a.id === "ela-demo" ? { ...a, responses: [], studentUploadIds: {}, uploadIds: [], studentOrder: [] } : a));
const idOf = (name) => base.students.find((s) => s.name === name).id;
const qids = base.assessments.find((a) => a.id === "ela-demo").questions.filter((q) => !q.excluded).map((q) => q.id);

const page = (id) => ({ key: "k-" + id, label: "Page", bodyId: id, stripId: null, pages: 1 });
const row = (i, name, over = {}) => ({
  key: "group-" + i, studentId: idOf(name), name, pageUploadIds: ["s" + i], pageIndexes: [i], detectedName: name, confidence: 95,
  responses: qids.map((questionId) => ({ questionId, verdict: "other", answer: "s" + i, finalAnswer: "s" + i })), candidateIds: [],
  matchConfidence: 95, suggestedId: null, nameUploadId: null, nameBox: null, unassigned: false, ...over,
});
const matching = (...groups) => ({
  v: 1, piles: groups.map((g) => g.pageUploadIds.map(page)), progress: null, groups, discarded: [], pageUploadIds: groups.flatMap((g) => g.pageUploadIds), grading: null,
});

/** The account two devices share. */
function account({ state = null, names = {}, gradeMs = 0 } = {}) {
  return { session: { state, revision: state ? 5 : 0, scan: state ? "first" : null }, first: 1000, files: [], uploads: 0, graded: [], names, gradeMs, holdPut: null, workspace: base, saveMs: 0 };
}
async function device(a) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  ctx.on("requestfinished", (q) => {
    if (q.url().includes("/api/scans/session")) slowest = Math.max(slowest, q.timing().responseEnd);
  });
  await ctx.route("**/api/**", async (r) => {
    const q = r.request();
    const path = new URL(q.url()).pathname;
    if (path === "/api/workspace" && q.method() !== "GET") await new Promise((done) => setTimeout(done, a.saveMs));
    if (path === "/api/workspace")
      return r.fulfill(json(q.method() === "GET" ? { workspace: a.workspace, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null } : { revision: 8 }));
    if (path === "/api/quota") return r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true }));
    if (path === "/api/uploads" && q.method() === "POST") {
      a.uploads++;
      const name = q.postDataBuffer().toString("latin1").match(/filename="([^"]+)"/)[1].replace(/\.\w+$/, "");
      if (!a.files.includes(name)) a.files.push(name);
      return r.fulfill(json({ id: "u" + (a.files.indexOf(name) + 1), name, size: 1, mime: "image/jpeg", pages: 1 }));
    }
    if (path.startsWith("/api/uploads")) return r.fulfill(json({ error: "no" }, 404));
    if (path === "/api/scans/reserve") return r.fulfill(json({ charged: 1, alreadyPaid: 0, remaining: 400 }));
    if (path === "/api/scans/session") {
      const s = a.session;
      if (q.method() === "GET") return r.fulfill(json(a.unseen ?? s));
      if (q.method() === "DELETE") {
        // A clear is for the scan it names and the pages that were on screen, as in the route.
        const of = new URL(q.url()).searchParams;
        if (!s.state || s.scan !== of.get("scan")) return r.fulfill(json({ ok: true }));
        const seen = (of.get("pages") ?? "").split(",");
        const piles = s.state.piles.map((p) => p.filter((x) => !seen.includes(x.bodyId.slice(0, 12)))).filter((p) => p.length);
        const rest = { v: 1, piles, progress: null, groups: null, discarded: [], pageUploadIds: [], grading: null };
        a.session = piles.length ? { state: rest, revision: (a.first += 1000), scan: "rest" + a.first } : { state: null, revision: 0, scan: null };
        return r.fulfill(json({ ok: true }));
      }
      const body = q.postDataJSON();
      if (a.holdPut) {
        const go = a.holdPut;
        a.holdPut = null;
        await go;
      }
      const now = a.session;
      if (now.state ? now.revision !== body.baseRevision : body.baseRevision > 0) return r.fulfill(json(now, 409)).catch(() => {});
      a.session = { state: body.state, revision: now.state ? now.revision + 1 : (a.first += 1000), scan: now.scan ?? body.scan };
      return r.fulfill(json({ revision: a.session.revision, scan: a.session.scan })).catch(() => {});
    }
    if (path === "/api/analyze") {
      const p = q.postDataJSON();
      const of = (id) => a.files[Number(id.slice(1)) - 1] ?? id;
      if (p.mode === "name_strip")
        return r.fulfill(json({ result: { pages: p.uploadIds.map((id, i) => {
          const name = a.names[of(id).replace(/-name$/, "")] ?? "";
          return { page: i, name, confidence: name ? 95 : 0, box: null };
        }) } }));
      a.graded.push(...p.uploadIds.map(of));
      await new Promise((done) => setTimeout(done, a.gradeMs));
      return r.fulfill(json({ result: { groups: p.pageGroups.map((pages, group) => ({
        group, nameSeen: "", responses: qids.map((questionId) => ({ questionId, verdict: "other", answer: "x", finalAnswer: "x" })),
      })) } })).catch(() => {});
    }
    return r.fulfill(json({ ok: true }));
  });
  return ctx;
}
async function tab(ctx) {
  const page = await ctx.newPage();
  await page.goto(BASE + "/assessments?id=ela-demo&tab=responses");
  await page.locator(".class-scan-panel").waitFor();
  await page.waitForTimeout(700);
  const more = async (label) => {
    const menu = page.locator(".class-scan-panel details.more-options").first();
    if (!(await menu.evaluate((e) => e.open))) await menu.locator("summary").click();
    await menu.locator("button", { hasText: label }).click();
  };
  const rowFor = (i) => page.locator(".name-match-row").nth(i);
  return {
    page,
    save: page.locator("button").filter({ hasText: /^(Confirm & save|Score )/ }).first(),
    rowFor,
    choose: async (i, name) => {
      await rowFor(i).locator('[role="combobox"]').click();
      await page.getByRole("option", { name: new RegExp("^" + name.replace(/\./g, "\\.")) }).first().click();
    },
    pick: (...n) => page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles(n.map(file)),
    pickPdf: (name, buffer) => page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name, mimeType: "application/pdf", buffer }),
    next: () => more("Next student"),
    more,
    grade: page.locator(".class-scan-panel button").filter({ hasText: /^Grade \d+ page/ }).first(),
    whose: () => page.locator(".name-match-row").evaluateAll((els) => els.map((e) => e.dataset.studentId)),
    look: () => page.evaluate(() => window.dispatchEvent(new Event("focus"))),
  };
}
async function until(what, ms = 25000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await what()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
// A few at a time. All at once, a busy machine can leave a device waiting past
// the 10 seconds after which the app goes ahead without the account's answer
// (PATIENCE_MS in use-scan-session.ts), and two devices then both grade: the
// app doing what it should, reported as a failure. The slowest wait is printed.
const AT_ONCE = 4;
let running = 0;
const queue = [];
let slowest = 0;
async function scenario(name, run) {
  if (running >= AT_ONCE) await new Promise((go) => queue.push(go));
  else running++;
  try {
    await runScenario(name, run);
  } finally {
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}
async function runScenario(name, run) {
  const open = [];
  const make = async (a) => {
    const ctx = await device(a);
    open.push(ctx);
    return ctx;
  };
  try {
    await run(make, (c, m) => check(c, name + ": " + m));
  } catch (e) {
    fail.push(`${name}: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
  for (const ctx of open) await ctx.close();
}
const three = () => matching(row(0, "Amelia R."), row(1, "Benjamin L."), row(2, "Chloe M."));
const accountWhose = (a) => (a.session.state?.groups ?? []).map((g) => g.studentId);

await Promise.all([
  scenario("two papers corrected on two devices", async (make, ok) => {
    const a = account({ state: three() });
    const [one, two] = [await tab(await make(a)), await tab(await make(a))];
    await Promise.all([one.choose(0, "Ella S."), two.choose(1, "Ethan W.")]);
    const want = [idOf("Ella S."), idOf("Ethan W."), idOf("Chloe M.")];
    ok(await until(() => same(accountWhose(a), want)), "the account has both " + JSON.stringify(accountWhose(a)));
    ok(await until(async () => same(await one.whose(), want) && same(await two.whose(), want)), "both screens show both");
  }),
  scenario("one paper given to two students", async (make, ok) => {
    const a = account({ state: three() });
    const [one, two] = [await tab(await make(a)), await tab(await make(a))];
    await Promise.all([one.choose(0, "Ella S."), two.choose(0, "Ethan W.")]);
    for (const t of [one, two]) {
      ok(await until(async () => /matched differently on your two devices/.test(await t.rowFor(0).innerText())), "the row asks");
      const text = await t.rowFor(0).innerText();
      ok(/“Ella S\.”/.test(text) && /“Ethan W\.”/.test(text), "and names both");
      ok(await t.save.isDisabled(), "it cannot be saved unanswered");
    }
    await one.choose(0, "Ethan W.");
    const want = [idOf("Ethan W."), idOf("Benjamin L."), idOf("Chloe M.")];
    ok(await until(async () => same(await two.whose(), want) && (await two.save.isEnabled())), "answered on one, it is answered on the other");
  }),
  scenario("two tabs grade one scan", async (make, ok) => {
    const a = account({ names: { p1: "Amelia R.", p2: "Benjamin L." }, gradeMs: 4000 });
    const ctx = await make(a);
    const one = await tab(ctx);
    await one.pick(1);
    await one.next();
    await one.pick(2);
    await until(() => a.session.state?.piles.flat().length === 2);
    const two = await tab(ctx);
    await two.grade.waitFor();
    await Promise.all([one.grade.click(), two.grade.click()]);
    ok(await until(async () => (await Promise.all([one, two].map((t) => t.page.getByText("being graded in another tab").count()))).filter(Boolean).length === 1, 5000), "one tab says the other is grading");
    ok(await until(async () => (await one.whose()).length === 2 && (await two.whose()).length === 2), "both show the students");
    await one.page.waitForTimeout(7000);
    ok(same([...a.graded].sort(), ["p1", "p2"]), "each page was graded once " + JSON.stringify(a.graded));
  }),
  scenario("the grading tab is closed", async (make, ok) => {
    const a = account({ names: { p1: "Amelia R." }, gradeMs: 3000 });
    const ctx = await make(a);
    const one = await tab(ctx);
    await one.pick(1);
    await until(() => a.session.state?.piles.flat().length === 1);
    const two = await tab(ctx);
    await one.grade.click();
    await one.page.waitForTimeout(1500);
    await two.grade.click({ timeout: 5000 }).catch(() => {});
    await one.page.close();
    ok(await until(async () => {
      if (await two.grade.isVisible().catch(() => false)) await two.grade.click({ timeout: 1000 }).catch(() => {});
      return (await two.whose()).length === 1;
    }, 40000), "the other tab can finish the grading");
  }),
  scenario("two devices grade one scan", async (make, ok) => {
    const a = account({ names: { p1: "Amelia R.", p2: "Benjamin L." }, gradeMs: 3000 });
    const one = await tab(await make(a));
    await one.pick(1);
    await one.next();
    await one.pick(2);
    await until(() => a.session.state?.piles.flat().length === 2);
    const two = await tab(await make(a));
    await two.grade.waitFor();
    await Promise.all([one.grade.click(), two.grade.click()]);
    ok(await until(async () => (await one.whose()).length === 2 && (await two.whose()).length === 2), "both show the students");
    ok(same([...a.graded].sort(), ["p1", "p2"]), "each page was graded once " + JSON.stringify(a.graded));
  }),
  scenario("pages added on two devices at once", async (make, ok) => {
    const a = account();
    const one = await tab(await make(a));
    await one.pick(1);
    await until(() => a.session.state?.piles.flat().length === 1);
    const two = await tab(await make(a));
    await two.next();
    await Promise.all([one.pick(2), two.pick(3)]);
    ok(await until(() => a.session.state?.piles.flat().length === 3), "all three pages are kept");
    await one.page.waitForTimeout(4000);
    const of = (b) => a.files[Number(b.slice(1)) - 1];
    const piles = a.session.state.piles.map((p) => p.map((x) => of(x.bodyId))).filter((p) => p.length);
    ok(same(piles, [["p1", "p2"], ["p3"]]), "each with its own student " + JSON.stringify(piles));
  }),
  scenario("Start over beside a save", async (make, ok) => {
    const a = account();
    const one = await tab(await make(a));
    await one.pick(1);
    await until(() => a.session.state?.piles.flat().length === 1);
    let go;
    a.holdPut = new Promise((r) => (go = r));
    await one.pick(2);
    ok(await until(() => a.holdPut === null), "a save is on its way");
    await one.more("Start over");
    await one.page.getByRole("alertdialog").getByRole("button", { name: "Start over" }).click();
    await one.page.waitForTimeout(500);
    go();
    await one.page.waitForTimeout(6000);
    await one.look();
    await one.page.waitForTimeout(1500);
    ok(a.session.state === null, "the account has no scan");
    ok((await one.grade.count()) === 0 || !(await one.grade.isVisible()), "nor has the screen");
  }),
  scenario("a new scan on one device, an old answer on the other", async (make, ok) => {
    const unread = (id) => matching(row(0, "Amelia R.", { studentId: null, name: "", detectedName: "", unassigned: "unread", pageUploadIds: [id] }));
    const a = account({ state: unread("old") });
    const ctx = await make(a);
    const two = await tab(ctx);
    await two.rowFor(0).waitFor();
    await ctx.setOffline(true);
    await ctx.route("**/api/scans/session**", (r) => r.abort());
    await two.choose(0, "Ella S.");
    await two.page.waitForTimeout(1500);
    a.session = { state: unread("new"), revision: 90000, scan: "second" };
    await ctx.unroute("**/api/scans/session**");
    await ctx.setOffline(false);
    await two.look();
    await two.page.waitForTimeout(6000);
    const [g] = a.session.state.groups;
    ok(g.pageUploadIds[0] === "new" && g.studentId === null && !!g.unassigned, "the new paper is still a question " + JSON.stringify([g.pageUploadIds, g.studentId]));
    ok(same(await two.whose(), [""]) && (await two.save.isDisabled()), "on the screen too");
  }),
  scenario("saving just after a correction elsewhere", async (make, ok) => {
    const a = account({ state: three() });
    const [one, two] = [await tab(await make(a)), await tab(await make(a))];
    await one.look();
    await one.page.waitForTimeout(500);
    // The other device's answer reaches the account; this screen has not asked since.
    a.session = { ...a.session, revision: a.session.revision + 1, state: { ...a.session.state, groups: a.session.state.groups.map((g, i) => (i ? g : { ...g, studentId: idOf("Ella S."), name: "Ella S." })) } };
    await one.save.click();
    ok(await until(async () => (await one.page.getByText("Nothing is saved yet").count()) > 0, 5000), "it says nothing is saved yet");
    ok(same(await one.whose(), [idOf("Ella S."), idOf("Benjamin L."), idOf("Chloe M.")]), "and shows the correction");
    ok(a.session.state !== null, "the scan is still there");
    await one.save.click();
    ok(await until(() => a.session.state === null, 15000), "a second tap saves it");
    ok(await until(async () => (await two.whose()).length === 0), "and it goes from the other device");
  }),
  scenario("a match changed elsewhere while the class is saved", async (make, ok) => {
    const a = account({ state: three() });
    a.saveMs = 3000;
    const [one, two] = [await tab(await make(a)), await tab(await make(a))];
    await one.save.click();
    await one.page.waitForTimeout(1200);
    const held = a.session;
    ok(held.state.grading !== null, "the account says it is being saved");
    await two.look();
    ok(await until(() => two.save.isDisabled(), 5000), "the other device cannot save it too");
    ok(await two.rowFor(0).locator('[role="combobox"]').isDisabled(), "nor change a match");
    // One made a moment before it was told.
    a.session = { ...a.session, revision: a.session.revision + 1, state: { ...a.session.state, groups: a.session.state.groups.map((g, i) => (i ? g : { ...g, studentId: idOf("Ella S."), name: "Ella S." })) } };
    ok(await until(async () => (await one.page.getByText("1 paper was changed on your other device while this class was being saved").count()) > 0, 10000), "it says so");
    ok((await one.page.getByText("Check the scores of Amelia R.").count()) > 0, "and whose scores to check");
    ok(same(await one.whose(), [idOf("Ella S."), idOf("Benjamin L."), idOf("Chloe M.")]), "and shows the new match");
    ok(await until(() => a.session.state !== null && a.session.state.grading === null, 8000), "the scan is kept, and nobody is saving it");
  }),
  scenario("a new student in a class changed while it is saved", async (make, ok) => {
    const a = account({ state: matching(row(0, "Amelia R.", { studentId: null, name: "Pat Quinn", detectedName: "Pat Quinn" }), row(1, "Benjamin L.")) });
    a.saveMs = 2000;
    const one = await tab(await make(a));
    await one.save.click();
    await one.page.waitForTimeout(1200);
    a.session = { ...a.session, revision: a.session.revision + 1, state: { ...a.session.state, groups: a.session.state.groups.map((g, i) => (i ? { ...g, studentId: idOf("Ella S."), name: "Ella S." } : g)) } };
    await one.page.getByText("1 paper was changed on your other device").waitFor({ timeout: 10000 });
    await one.page.waitForTimeout(500);
    const [pat] = await one.whose();
    ok(!!pat && !base.students.some((s) => s.id === pat), "the new student is matched to the one just added " + JSON.stringify(pat));
    await one.save.click();
    ok(await until(() => a.session.state === null, 15000), "a second tap finishes");
    ok((await one.page.getByText("(1 new)").count()) <= 1, "and adds nobody again");
  }),
  scenario("the same picture twice in one class", async (make, ok) => {
    const twin = { pageUploadIds: ["s0"] };
    const state = matching(row(0, "Amelia R.", twin), row(1, "Amelia R.", twin));
    const a = account({ state: { ...state, discarded: ["group-1"] } });
    const one = await tab(await make(a));
    await one.save.click();
    ok(await until(() => a.session.state === null, 8000), "with the copy discarded, it saves on the first tap");
  }),
  scenario("one picture under two students, open on two devices", async (make, ok) => {
    const a = account({ state: matching(row(0, "Amelia R."), row(1, "Benjamin L.", { pageUploadIds: ["s0"] }), row(2, "Chloe M.")) });
    const [one, two] = [await tab(await make(a)), await tab(await make(a))];
    await one.choose(2, "Ella S.");
    await one.page.waitForTimeout(2500);
    ok(same(await one.whose(), [idOf("Amelia R."), idOf("Benjamin L."), idOf("Ella S.")]), "a correction on one device drops neither student");
    await two.look();
    ok(await until(async () => same(await two.whose(), [idOf("Amelia R."), idOf("Benjamin L."), idOf("Ella S.")])), "on the other one too");
    await one.save.click();
    ok(await until(() => one.page.getByText("3 students graded").count(), 8000), "and all three are saved");
  }),
  scenario("the class finished elsewhere while this one is saving", async (make, ok) => {
    const a = account({ state: three() });
    a.saveMs = 3000;
    const one = await tab(await make(a));
    await one.save.click();
    await one.page.waitForTimeout(1200);
    a.session = { ...a.session, revision: a.session.revision + 1, state: null };
    ok(await until(() => one.page.getByText("so this one stopped").count(), 10000), "it says so");
    ok(await until(async () => (await one.whose()).length === 0), "and the scan goes from the screen");
  }),
  scenario("a scan that comes back after it was saved, then corrected", async (make, ok) => {
    const a = account({ state: three() });
    // Saved to Amelia before; now matched to Ella.
    a.workspace = { ...base, assessments: base.assessments.map((x) => (x.id === "ela-demo" ? { ...x, studentUploadIds: { ...x.studentUploadIds, [idOf("Amelia R.")]: ["s0"] } } : x)) };
    const one = await tab(await make(a));
    await one.choose(0, "Ella S.");
    await one.page.waitForTimeout(1200);
    await one.save.click();
    ok(await until(() => one.page.getByText("The same pages are saved to two students: Amelia R. and Ella S.").count(), 10000), "both students are named");
  }),
  scenario("Start over beside pages it has not seen", async (make, ok) => {
    const a = account();
    const one = await tab(await make(a));
    await one.pick(1);
    await until(() => a.session.state?.piles.flat().length === 1);
    a.files.push("p2");
    // This screen's checks are answered from before it, until it has been cleared.
    a.unseen = a.session;
    a.session = { ...a.session, revision: a.session.revision + 1, state: { ...a.session.state, piles: [...a.session.state.piles, [page("u2")]] } };
    await one.more("Start over");
    await one.page.getByRole("alertdialog").getByRole("button", { name: "Start over" }).click();
    await one.page.waitForTimeout(500);
    a.unseen = null;
    await one.page.waitForTimeout(6000);
    ok(same(a.session.state?.piles.flat().map((p) => p.bodyId), ["u2"]), "only the page that was on screen goes " + JSON.stringify(a.session.state?.piles));
  }),
  scenario("leaving while it grades, and coming back", async (make, ok) => {
    const a = account({ names: { p1: "Amelia R." }, gradeMs: 6000 });
    const one = await tab(await make(a));
    await one.pick(1);
    await until(() => a.session.state?.piles.flat().length === 1);
    await one.grade.click();
    await until(() => a.graded.length === 1);
    await one.page.locator('a[href^="/students"], a[href^="/classes"], a[href="/dashboard"]').first().click();
    await one.page.locator(".class-scan-panel").waitFor({ state: "detached" });
    await one.page.goBack();
    await one.page.locator(".class-scan-panel").waitFor();
    if (!(await until(async () => (await one.whose()).length === 1, 1500))) await one.grade.click().catch(() => {});
    await one.page.waitForTimeout(500);
    ok((await one.page.getByText("being graded in another tab").count()) === 0, "it is not called another tab");
    ok(await until(async () => (await one.whose()).length === 1), "and the student appears");
  }),
  scenario("a name spelled two ways", async (make, ok) => {
    const a = account({ names: { p1: "Benjamin Lopez", p2: "Benjamin Lopes" } });
    a.workspace = { ...base, students: base.students.map((s) => (s.name === "Benjamin L." ? { ...s, name: "Benjamin Lopez" } : s)) };
    const one = await tab(await make(a));
    await one.pick(1, 2);
    await one.grade.click();
    await one.save.waitFor();
    ok(await one.save.isDisabled(), "it is asked");
    const text = await one.rowFor(0).innerText();
    ok(/“Benjamin Lopez” and “Benjamin Lopes”/.test(text), "with both spellings");
    ok((await one.page.locator(".name-match-split").count()) === 1, "it can be split");
    await one.rowFor(0).locator("button", { hasText: "Use Benjamin Lopez" }).click();
    ok(await until(() => one.save.isEnabled(), 3000), "or answered with one tap");
    ok(same(await one.whose(), [idOf("Benjamin L.")]), "for that student");
  }),
  scenario("a PDF that cannot be opened", async (make, ok) => {
    const a = account();
    const one = await tab(await make(a));
    await one.pickPdf("huge.pdf", Buffer.concat([Buffer.from("%PDF-1.4\nbroken"), Buffer.alloc(5 * 1024 * 1024, 65)]));
    ok(await until(() => one.page.getByText(/huge\.pdf couldn't be opened here, and it is too big to send whole/).count(), 15000), "it says why, and what to do");
    await one.page.waitForTimeout(500);
    ok(a.uploads === 0, "nothing is uploaded");
    ok((await one.page.locator(".class-scan-panel button", { hasText: "Retry" }).count()) === 0, "and no Retry that could never work");
  }),
]);

await browser.close();
for (const p of pass) console.log("  ok   " + p);
for (const f of fail) console.log("  FAIL " + f);
console.log(`\n${pass.length} passed, ${fail.length} failed (slowest answer about a scan: ${Math.round(slowest)} ms)`);
process.exit(fail.length ? 1 : 0);
