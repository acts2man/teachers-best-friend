// Two devices, one account: the teacher's LATER correction on a device that has
// fallen BEHIND must survive. `rev` is stamped from the highest revision a
// device has seen, so a pinned device stamps low; without restampPendingOps
// lifting its unsent operations above the account's revision, the other
// device's EARLIER edit won and the page was filed under the wrong child
// (review of #225). The lag here is DEEP on purpose -- the pinned tab is
// several revisions back, so its row rev is strictly below the other's. A
// shallow lag proves nothing: it passes with and without the fix.
// Assertions are PAGE-TO-STUDENT by upload id, in the account and on screen.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const OUT = join(process.cwd(), "scripts/browser-check/out");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3180";
const CHROMIUM = chromiumPath();
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const workspace = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
const S = (n) => workspace.students.find((s) => s.name === n).id;
const nameOf = (id) => (id ? workspace.students.find((s) => s.id === id)?.name : "(none)");

function group(ids, studentId, over = {}) {
  return {
    key: randomUUID(), rev: 1, opId: randomUUID(), studentId,
    name: studentId ? workspace.students.find((s) => s.id === studentId).name : "",
    pageIndexes: ids.map((_, i) => i), detectedName: "", confidence: 80,
    pageUploadIds: ids, candidateIds: [],
    responses: ids.map(() => ({ questionId: "math-demo-q1", answer: "x", finalAnswer: "x", correct: true, match: 100, confidence: 100, verified: false, misconception: "" })),
    matchConfidence: 90, suggestedId: null, nameUploadId: null, nameBox: null, ...over,
  };
}
function sessionOf(groups) {
  const ids = groups.flatMap((g) => g.pageUploadIds);
  return {
    v: 1,
    piles: [ids.map((id) => ({ key: "k-" + id, label: "Page", bodyId: id, stripId: null, pages: 1 }))],
    progress: null, groups, discarded: [], pageUploadIds: ids, grading: null,
  };
}
function makeShared(state, revision = 5) {
  const store = { state, revision, log: [], gated: 0, conflicts: 0 };
  const t0 = Date.now();
  const handlerFor = (label, gate = () => false) => (route) => {
    const req = route.request();
    const m = req.method();
    const at = `${((Date.now() - t0) / 1000).toFixed(1)}s ${label}`;
    if (gate(m)) { store.gated++; store.log.push(`${at} ${m} -> 500 (pinned)`); return route.fulfill({ status: 500, contentType: "application/json", body: "{}" }); }
    if (m === "GET") { store.log.push(`${at} GET -> rev=${store.revision}`); return route.fulfill(json({ state: store.state, revision: store.revision })); }
    if (m === "DELETE") { store.state = null; store.revision = 0; return route.fulfill(json({ ok: true })); }
    const body = JSON.parse(req.postData() || "{}");
    if (store.state && store.revision !== body.baseRevision) {
      store.conflicts++;
      store.log.push(`${at} PUT base=${body.baseRevision} server=${store.revision} -> 409`);
      return route.fulfill(json({ state: store.state, revision: store.revision }, 409));
    }
    store.state = body.state; store.revision = body.baseRevision + 1;
    store.log.push(`${at} PUT base=${body.baseRevision} -> ACCEPTED rev=${store.revision}`);
    return route.fulfill(json({ revision: store.revision }));
  };
  return { store, handlerFor };
}
async function openTab(browser, handler) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  let current = JSON.parse(JSON.stringify(workspace));
  await ctx.route("**/api/workspace", (r) => {
    if (r.request().method() === "GET")
      return r.fulfill(json({ workspace: current, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
    current = JSON.parse(r.request().postData() || "{}").workspace;
    return r.fulfill(json({ revision: 8 }));
  });
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/uploads/**", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", handler);
  const page = await ctx.newPage();
  return { ctx, page };
}
const rowByUpload = (page, id) => page.locator(".name-match-row", { has: page.locator(`img[src="/api/uploads/${id}"]`) });
async function openMatching(tab) {
  await tab.page.goto(`${BASE}/assessments?id=math-demo&tab=responses`, { waitUntil: "networkidle" });
  await tab.page.locator(".name-match-row").first().waitFor({ timeout: 20000 });
}
async function correctTo(page, uploadId, studentName) {
  const row = rowByUpload(page, uploadId);
  await row.locator('[role="combobox"]').click();
  await page.getByRole("option", { name: new RegExp("^" + studentName.replace(/[.]/g, "\\.")) }).first().click();
  await page.waitForTimeout(50);
}
const shownStudent = async (page, id) => (await rowByUpload(page, id).locator('[role="combobox"]').innerText()).trim();
const forcePoll = (page) => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
const acct = (store, id) => { const g = (store.state?.groups ?? []).find((x) => x.pageUploadIds.includes(id)); return g ? g.studentId : undefined; };
const acctRev = (store, id) => { const g = (store.state?.groups ?? []).find((x) => x.pageUploadIds.includes(id)); return g?.rev; };

const browser = await chromium.launch({ executablePath: CHROMIUM });
{
  const P1 = "pg-d1", P2 = "pg-d2", P3 = "pg-d3";
  const { store, handlerFor } = makeShared(sessionOf([group([P1], S("Chloe M.")), group([P2], S("Ethan W.")), group([P3], S("Benjamin L."))]));
  let pinned = false;
  const A = await openTab(browser, handlerFor("COMPUTER"));
  const B = await openTab(browser, handlerFor("PHONE", (m) => pinned && m === "GET"));
  await openMatching(A);
  await openMatching(B);
  await B.page.waitForTimeout(2600); // let both tabs' first writes settle

  // The phone is pinned from here: every poll fails (an ordinary mobile drop).
  pinned = true;
  await forcePoll(B.page);
  await B.page.waitForTimeout(500);
  check(store.gated > 0, `the phone's polls really fail (${store.gated} x 500)`);
  const phoneRevAtPin = store.revision;

  // The computer works on: three edits to OTHER rows push the account's
  // revision well above where the phone is pinned...
  await correctTo(A.page, P2, "Amelia R.");
  await A.page.waitForTimeout(1300);
  await correctTo(A.page, P3, "Ethan W.");
  await A.page.waitForTimeout(1300);
  await correctTo(A.page, P2, "Grace T.");
  await A.page.waitForTimeout(1300);
  // ...and then corrects pg-d1 to Daniel K. -- stamped from a high revision.
  await correctTo(A.page, P1, "Daniel K.");
  await A.page.waitForTimeout(1600);
  const danielRev = acctRev(store, P1);
  console.log(`phone pinned at account rev ${phoneRevAtPin}; account now rev ${store.revision}; the computer's pg-d1 row rev=${danielRev}`);
  check(acct(store, P1) === S("Daniel K."), `the computer's earlier correction is in the account (pg-d1 -> ${nameOf(acct(store, P1))})`);

  // LATER, on the pinned phone, the teacher corrects the SAME page to Ella S.
  await correctTo(B.page, P1, "Ella S.");
  await B.page.waitForTimeout(1800);

  // The phone reconnects, polls, merges, saves.
  pinned = false;
  await forcePoll(B.page);
  await B.page.waitForTimeout(2500);
  await forcePoll(A.page);
  await A.page.waitForTimeout(2200);
  await forcePoll(B.page);
  await B.page.waitForTimeout(2000);

  const a1 = acct(store, P1);
  check(a1 === S("Ella S."), `ACCOUNT: pg-d1 is on ${nameOf(a1)} (want Ella S. -- the teacher's LATER correction on the pinned phone)`);
  const rows = (store.state?.groups ?? []).filter((g) => g.pageUploadIds.includes(P1));
  check(rows.length === 1, `pg-d1 is on exactly one row (${rows.length})`);
  const sB = await shownStudent(B.page, P1);
  const sA = await shownStudent(A.page, P1);
  check(sB.startsWith("Ella"), `SCREEN of the phone: pg-d1 shows ${sB} (want Ella S.)`);
  check(sA.startsWith("Ella"), `SCREEN of the computer: pg-d1 shows ${sA} (want Ella S.)`);
  check(acct(store, P2) === S("Grace T."), `the computer's other edits survive too (pg-d2 -> ${nameOf(acct(store, P2))}, want Grace T.)`);
  console.log("--- account log ---");
  for (const l of store.log) console.log("   " + l);
  await A.ctx.close();
  await B.ctx.close();
}
await browser.close();
console.log("=== SCAN LAG ===");
for (const p of pass) console.log("  OK   " + p);
for (const f of fail) console.log("  FAIL " + f);
console.log(`\n${pass.length}/${pass.length + fail.length} assertions passed`);
process.exit(fail.length ? 1 : 0);
