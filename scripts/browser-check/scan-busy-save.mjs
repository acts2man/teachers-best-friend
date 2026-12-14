// Two devices, one account: a device that is merely BUSY must not overwrite the
// other device's correction. `revision` is the `baseRevision` of every PUT, so
// a device that advances it for state it never applied gets its next save
// accepted unconditionally -- no 409, no merge, no restamp -- and the other
// device's work is replaced with nothing said. An earlier attempt at the
// lagging-device fix did exactly that: a page the teacher had just moved to
// Amelia R. went back to Ethan W. in the account and on both screens
// (review of #225, round 2). `paused` is adding || scanning || saving ||
// cameraOpen || pendingUploads > 0, and the matching row's student picker is
// NOT disabled during a save, so this needs no network fault.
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
const S = (name) => workspace.students.find((s) => s.name === name).id;
const nameOf = (id) => (id ? workspace.students.find((s) => s.id === id)?.name : "(none)");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function group(pageUploadIds, studentId, over = {}) {
  return {
    key: randomUUID(), rev: 1, opId: randomUUID(), studentId,
    name: studentId ? workspace.students.find((s) => s.id === studentId).name : "",
    pageIndexes: pageUploadIds.map((_, i) => i),
    detectedName: "", confidence: 80, pageUploadIds, candidateIds: [],
    responses: pageUploadIds.map(() => ({ questionId: "math-demo-q1", answer: "x", finalAnswer: "x", correct: true, match: 100, confidence: 100, verified: false, misconception: "" })),
    matchConfidence: 90, suggestedId: null, nameUploadId: null, nameBox: null, ...over,
  };
}
function sessionOf(groups, over = {}) {
  const ids = groups.flatMap((g) => g.pageUploadIds);
  return {
    v: 1,
    piles: [ids.map((id) => ({ key: "k-" + id, label: "Page", bodyId: id, stripId: null, pages: 1 }))],
    progress: null, groups, discarded: groups.filter((g) => g.setAside).map((g) => g.key),
    pageUploadIds: ids, grading: null, ...over,
  };
}
function makeShared(state, revision = 5) {
  const store = { state, revision, puts: 0, conflicts: 0, log: [] };
  const t0 = Date.now();
  const handlerFor = (label) => (route) => {
    const req = route.request();
    const m = req.method();
    const at = `${((Date.now() - t0) / 1000).toFixed(1)}s ${label}`;
    if (m === "GET") {
      store.log.push(`${at} GET -> rev=${store.revision}`);
      return route.fulfill(json({ state: store.state, revision: store.revision }));
    }
    if (m === "DELETE") { store.state = null; store.revision = 0; return route.fulfill(json({ ok: true })); }
    const body = JSON.parse(req.postData() || "{}");
    if (store.state && store.revision !== body.baseRevision) {
      store.conflicts++;
      store.log.push(`${at} PUT base=${body.baseRevision} server=${store.revision} -> 409 (merge path)`);
      return route.fulfill(json({ state: store.state, revision: store.revision }, 409));
    }
    store.state = body.state;
    store.revision = body.baseRevision + 1;
    store.puts++;
    store.log.push(`${at} PUT base=${body.baseRevision} -> ACCEPTED rev=${store.revision} (NO merge)`);
    return route.fulfill(json({ revision: store.revision }));
  };
  return { store, handlerFor };
}

// The assessment's grades are served not-yet-confirmed so "Confirm & save"
// does not stop on the replace-grades question (same trick as scan-ops.mjs).
function unverified() {
  const w = JSON.parse(JSON.stringify(workspace));
  const a = w.assessments.find((x) => x.id === "math-demo");
  a.responses = a.responses.map((r) => ({ ...r, verified: false }));
  return w;
}

async function openTab(browser, handler, { wsPost } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  let current = unverified();
  await ctx.route("**/api/workspace", async (r) => {
    if (r.request().method() === "GET")
      return r.fulfill(json({ workspace: current, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
    if (wsPost) {
      const verdict = await wsPost();
      if (verdict && verdict.fail) return r.fulfill(json({ error: "nope" }, 500));
    }
    const body = JSON.parse(r.request().postData() || "{}");
    current = body.workspace;
    return r.fulfill(json({ revision: 8 }));
  });
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/uploads/**", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", handler);
  const page = await ctx.newPage();
  return { ctx, page, workspaceOf: () => current };
}
async function openMatching(tab) {
  await tab.page.goto(`${BASE}/assessments?id=math-demo&tab=responses`, { waitUntil: "networkidle" });
  await tab.page.locator(".name-match-row").first().waitFor({ timeout: 20000 });
}
const rowByUpload = (page, id) =>
  page.locator(".name-match-row", { has: page.locator(`img[src="/api/uploads/${id}"]`) });
async function correctTo(page, uploadId, studentName) {
  const row = rowByUpload(page, uploadId);
  await row.locator('[role="combobox"]').click();
  await page.getByRole("option", { name: new RegExp("^" + studentName.replace(/[.]/g, "\\.")) }).first().click();
  await page.waitForTimeout(50);
}
const shownStudent = async (page, uploadId) =>
  (await rowByUpload(page, uploadId).locator('[role="combobox"]').innerText()).trim();
const forcePoll = (page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
const accountStudentId = (store, uploadId) => {
  const g = (store.state?.groups ?? []).find((x) => x.pageUploadIds.includes(uploadId));
  return g ? g.studentId : undefined;
};

const browser = await chromium.launch({ executablePath: CHROMIUM });
{
  const P1 = "pg-m1", P2 = "pg-m2", P3 = "pg-m3";
  const { store, handlerFor } = makeShared(
    sessionOf([group([P1], S("Chloe M.")), group([P2], S("Ethan W.")), group([P3], S("Benjamin L."))]),
  );
  // B's workspace POST hangs, then fails: `saving` (and so `paused`) is held
  // true for the window, and a failed save leaves the matching screen up.
  let hold = false;
  const wsPost = async () => {
    if (!hold) return { fail: false };
    await sleep(11000);
    return { fail: true };
  };
  const A = await openTab(browser, handlerFor("COMPUTER"));
  const B = await openTab(browser, handlerFor("PHONE"), { wsPost });
  await openMatching(A);
  await openMatching(B);
  await B.page.waitForTimeout(800);

  // The phone taps Confirm & save. The save hangs for 5 s, so `saving` --
  // one of the five things `paused` covers -- is true for that window.
  hold = true;
  await B.page.getByRole("button", { name: /Confirm & save/ }).click();
  await B.page.waitForTimeout(400);

  // While the phone is busy, the teacher's other device corrects pg-m2.
  await correctTo(A.page, P2, "Amelia R.");
  await A.page.waitForTimeout(4500);
  const revAfterA = store.revision;
  console.log("computer's correction landed; account rev =", revAfterA, "pg-m2 ->", nameOf(accountStudentId(store, P2)));
  check(accountStudentId(store, P2) === S("Amelia R."), `the computer's correction is in the account first (pg-m2 -> ${nameOf(accountStudentId(store, P2))})`);

  // The phone polls while busy: it LEARNS the revision without applying it.
  await forcePoll(B.page);
  await B.page.waitForTimeout(500);

  // STILL SAVING (paused). The row's student picker is not disabled while
  // `saving` is true (teacher-class-scan.tsx: the picker has no disabled prop;
  // only Split and Confirm & save are gated), so the teacher goes on fixing
  // names while the save spins. Her change is a LOCAL change made while paused.
  const phonePutsBefore = store.log.filter((l) => l.includes("PHONE PUT")).length;
  const serverRevBeforePhoneEdit = store.revision;
  const stillUp = await rowByUpload(B.page, P1).count();
  check(stillUp === 1, `the phone still shows its matching screen while the save runs (rows for pg-m1: ${stillUp})`);
  const beforeShown = await shownStudent(B.page, P2);
  console.log("phone still shows pg-m2 as:", beforeShown, "(it never applied the computer's correction -- it was busy)");
  await correctTo(B.page, P1, "Ella S.");
  // The save effect fires 800 ms after the change -- while still paused.
  await B.page.waitForTimeout(2500);
  const duringShown = await shownStudent(B.page, P1);
  console.log("phone shows pg-m1 as:", duringShown, "while still saving");
  hold = false;
  await B.page.waitForTimeout(2500);

  const phonePuts = store.log.filter((l) => l.includes("PHONE PUT")).slice(phonePutsBefore);
  console.log("server rev before the phone's edit:", serverRevBeforePhoneEdit);
  console.log("the phone's writes for that edit:", JSON.stringify(phonePuts, null, 1));
  check(phonePuts.some((l) => l.includes("409")), `the phone's write went through the MERGE path (409) rather than overwriting: ${phonePuts.join(" | ") || "no write at all"}`);
  const p1 = accountStudentId(store, P1);
  const p2 = accountStudentId(store, P2);
  check(p1 === S("Ella S."), `ACCOUNT: pg-m1 is on ${nameOf(p1)} (want Ella S. -- the phone's correction)`);
  check(p2 === S("Amelia R."), `ACCOUNT: pg-m2 is STILL on ${nameOf(p2)} (want Amelia R. -- the computer's correction must not be wiped)`);

  // And what the teacher sees on the computer once it polls again.
  await forcePoll(A.page);
  await A.page.waitForTimeout(2000);
  const onA = await shownStudent(A.page, P2);
  check(onA.startsWith("Amelia"), `SCREEN of the computer: pg-m2 shows ${onA} (want Amelia R.)`);
  console.log("--- account log ---");
  for (const l of store.log) console.log("   " + l);
  console.log(`409s (merge paths taken): ${store.conflicts}`);
  await A.page.screenshot({ path: join(OUT, "zz-paused-computer.png") });
  await B.page.screenshot({ path: join(OUT, "zz-paused-phone.png") });
  await A.ctx.close();
  await B.ctx.close();
}
await browser.close();
console.log("=== SCAN BUSY SAVE ===");
for (const p of pass) console.log("  OK   " + p);
for (const f of fail) console.log("  FAIL " + f);
console.log(`\n${pass.length}/${pass.length + fail.length} assertions passed`);
process.exit(fail.length ? 1 : 0);
