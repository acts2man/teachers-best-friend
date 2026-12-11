// The scan-sync misfiling bug (Dec 2026). Two devices on one account are on the
// matching screen. One corrects which student a page belongs to; the account
// copy is rewritten by the other device on an ordinary save. Before the fix the
// merge kept one side's matching whole (`server.groups ?? local.groups`), so the
// fresh correction was replaced by the stale account copy -- the teacher's page
// was refiled under the wrong child, silently -- and she then graded it as that
// child's. Saves are debounced and the poll runs every 15s, so a local
// correction is routinely newer than the account; this reproduces that window.
//
// TWO real tabs on ONE account, with the route's 409 revision semantics enforced
// (a single tab cannot see this bug). The scan session is a shared, stateful
// store both tabs hit, exactly as the real endpoint keeps it: PUT is conditional
// on the revision the tab last saw and returns 409 with the newer copy when the
// other tab saved first, which is the merge path under test.
//
// Page-to-student is asserted BY UPLOAD ID -- the student the row for upload u2
// resolves to, read out of the account's groups and out of tab A's own picker --
// never a substring of a name somewhere in the box. Three students could swap
// pages without moving a name count; this pins each page to its student.
//
// Deterministic ordering: tab B saves first (we wait for the account revision to
// bump), THEN tab A corrects on its now-stale view, so tab A's save genuinely
// 409s and the merge runs. We also force extra polls afterwards (focus) to prove
// the merged result holds, not that it is briefly right then clobbered.
//
// Measured: on origin/main every page-to-student assertion below FAILS (the
// stale account copy wins, or the one-sided row is dropped); on the fix they all
// pass. At 412x915 (Android-sized, touch, Brave/Android UA) and 1366x768.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const CHROMIUM = chromiumPath();
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);
const BRAVE_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36";
const TRAITS = [
  { id: "t1", name: "Answer", max: 4, descriptor: "States a clear claim", standard: "W.4.1" },
  { id: "t2", name: "Cite Evidence", max: 4, descriptor: "Uses text evidence", standard: "RI.4.1" },
];

const FIXTURE = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
// Three roster students the three seeded rows start matched to, plus two spare
// students (not used by any row) to correct a page to -- so a correction never
// collides with another row.
const R = FIXTURE.students.slice(0, 3).map((s) => ({ id: s.id, name: s.name }));
const SPARE = FIXTURE.students.slice(3, 5).map((s) => ({ id: s.id, name: s.name }));

// A saved matching with three students, one page each: row gi holds page ui,
// matched to roster student R[i]. No editedAt: nobody has corrected anything yet.
function seedSession() {
  return {
    v: 1,
    piles: R.map((_, i) => [{ key: "pk" + i, label: "Page " + (i + 1), bodyId: "u" + i, stripId: null, pages: 1 }]),
    progress: null,
    groups: R.map((s, i) => ({
      key: "g" + i, group: i, studentId: s.id, name: s.name, detectedName: s.name,
      pageUploadIds: ["u" + i], pageIndexes: [i], candidateIds: [], matchConfidence: 95,
      suggestedId: null, nameUploadId: null, nameBox: null, unassigned: false, responses: [], seenFits: [],
    })),
    discarded: [],
    pageUploadIds: R.map((_, i) => "u" + i),
    grading: null,
  };
}

// One shared account store for both tabs, and the real 409 revision rule.
function makeShared() {
  const store = { state: seedSession(), revision: 3 };
  const ctl = { transformB: null };
  function handler(tag) {
    return async (r) => {
      const m = r.request().method();
      if (m === "GET") return r.fulfill(json({ state: store.state, revision: store.revision }));
      if (m === "PUT") {
        const body = JSON.parse(r.request().postData() || "{}");
        let state = body.state;
        // Scenario 4 only: tab B's device no longer has the row tab A is about
        // to correct (it removed that page). Its save therefore writes an
        // account copy that lacks the row -- the merge must not then drop it.
        if (tag === "B" && ctl.transformB) state = ctl.transformB(state);
        if (store.revision !== body.baseRevision)
          return r.fulfill(json({ state: store.state, revision: store.revision }, 409));
        store.state = state;
        store.revision++;
        return r.fulfill(json({ revision: store.revision }));
      }
      store.state = null;
      store.revision = 0;
      return r.fulfill(json({ ok: true }));
    };
  }
  return { store, ctl, handler };
}

async function openTab(browser, view, handler) {
  const base = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  base.classes = base.classes.map((c) => ({ ...c, demo: false, gradingMode: "percentage" }));
  base.assessments = [
    {
      id: "writing-demo", classId: base.activeClassId, title: "Opinion essay", subject: "ELA", elaArea: "writing",
      grade: base.classes[0].grade, framework: base.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready",
      uploadIds: [], source: "manual", targetStandards: [], questions: [], genre: "informational", rubric: TRAITS, responses: [],
    },
    ...base.assessments,
  ];
  const ws = { served: base, revision: 7 };
  const ctx = await browser.newContext({
    viewport: { width: view.W, height: view.H }, isMobile: view.mobile, hasTouch: view.mobile,
    permissions: ["camera"], ...(view.ua ? { userAgent: view.ua } : {}),
  });
  await ctx.route("**/api/workspace", (r) =>
    r.request().method() === "GET"
      ? r.fulfill(json({ workspace: ws.served, revision: ws.revision, aiReady: true, authProvider: "supabase", impersonating: null }))
      : r.fulfill(json({ revision: ++ws.revision })),
  );
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/reserve", (r) => r.fulfill(json({ charged: 0, alreadyPaid: 1, remaining: 400 })));
  await ctx.route("**/api/scans/release", (r) => r.fulfill(json({ ok: true })));
  await ctx.route("**/api/analyze", (r) => r.fulfill(json({ result: {} })));
  await ctx.route("**/api/uploads/**", (r) => r.fulfill({ status: 204, body: "" })); // thumbnails: no real bytes needed
  await ctx.route("**/api/scans/session**", handler);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(`${BASE}/assessments?id=writing-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
  return { ctx, page, errors };
}

const rows = (page) => page.locator(".class-scan-row.name-match-row");
const rowByUpload = (page, u) => page.locator(".name-match-row", { has: page.locator(`img[src="/api/uploads/${u}"]`) });

async function matchingUp(page) {
  await page.locator(".class-scan-groups").first().waitFor({ timeout: 15000 });
}
/** Correct the row holding page `u` to a specific student, through the picker. */
async function correct(page, u, studentName) {
  const row = rowByUpload(page, u);
  await row.locator("[role=combobox]").first().click();
  await page.getByRole("option", { name: new RegExp("^" + studentName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
  await page.waitForTimeout(50);
}
/** The student the row for page `u` currently shows in tab A's own picker. */
async function shownStudent(page, u) {
  return (await rowByUpload(page, u).locator("[role=combobox]").first().innerText()).replace(/\s+/g, " ").trim();
}
/** The studentId the account has filed page `u` under (by upload id, not name). */
function accountStudent(store, u) {
  const g = (store.state?.groups ?? []).find((g) => (g.pageUploadIds ?? []).includes(u));
  return g ? g.studentId : undefined;
}
async function waitRevision(store, want, ms = 8000) {
  const until = Date.now() + ms;
  while (store.revision < want && Date.now() < until) await sleep(50);
  return store.revision >= want;
}
/** Force tab A to reconcile the way its 15s idle poll would, so we prove the
 * merged result holds rather than being briefly right then overwritten. */
async function forcePoll(page) {
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
    await sleep(300);
  }
}

const browser = await chromium.launch({ executablePath: CHROMIUM });

for (const [W, H, mobile, ua] of [[412, 915, true, BRAVE_ANDROID], [1366, 768, false, null]]) {
  const tag = `${W}x${H}`;
  const view = { W, H, mobile, ua };

  // 1. A correction survives a stale account copy. Tab B saves (rewriting the
  //    account, leaving page u2 on its old student); THEN tab A corrects u2.
  //    25s-of-polling later u2 is still on A's student, in tab A AND the account.
  try {
    const { store, handler } = makeShared();
    const A = await openTab(browser, view, handler("A"));
    const B = await openTab(browser, view, handler("B"));
    await matchingUp(A.page); await matchingUp(B.page);
    check((await rows(A.page).count()) === 3, `${tag} 1: both tabs load the three-student matching`);
    // B rewrites the account on an ordinary save (correcting a DIFFERENT row).
    await correct(B.page, "u1", SPARE[0].name);
    check(await waitRevision(store, 4), `${tag} 1: tab B's save reached the account first`);
    // A, still on its pre-B view, corrects u2 -> Ella; its save 409s and merges.
    await correct(A.page, "u2", "Ella S.");
    check(await waitRevision(store, 5), `${tag} 1: tab A's correction merged and saved`);
    await forcePoll(A.page);
    check(accountStudent(store, "u2") === "s5", `${tag} 1: the account has u2 on Ella (s5), not the stale student (${accountStudent(store, "u2")})`);
    check((await shownStudent(A.page, "u2")).includes("Ella S."), `${tag} 1: tab A still shows u2 on Ella ("${await shownStudent(A.page, "u2")}")`);
    check(!(await shownStudent(A.page, "u2")).includes(R[2].name), `${tag} 1: and NOT back on the stale student ${R[2].name}`);
    check(A.errors.length === 0 && B.errors.length === 0, `${tag} 1: no page errors${[...A.errors, ...B.errors][0] ? " -- " + [...A.errors, ...B.errors][0] : ""}`);
    await A.ctx.close(); await B.ctx.close();
  } catch (e) {
    fail.push(`${tag} 1: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 2. Two tabs correct DIFFERENT rows; both corrections survive.
  try {
    const { store, handler } = makeShared();
    const A = await openTab(browser, view, handler("A"));
    const B = await openTab(browser, view, handler("B"));
    await matchingUp(A.page); await matchingUp(B.page);
    await correct(B.page, "u0", SPARE[0].name); // Daniel K.
    check(await waitRevision(store, 4), `${tag} 2: tab B's edit of u0 reached the account`);
    await correct(A.page, "u2", "Ella S.");
    check(await waitRevision(store, 5), `${tag} 2: tab A's edit of u2 merged and saved`);
    await forcePoll(A.page);
    check(accountStudent(store, "u0") === SPARE[0].id, `${tag} 2: tab B's edit of u0 is kept (${accountStudent(store, "u0")})`);
    check(accountStudent(store, "u2") === "s5", `${tag} 2: tab A's edit of u2 is kept (${accountStudent(store, "u2")})`);
    check((await shownStudent(A.page, "u2")).includes("Ella S."), `${tag} 2: tab A shows its own edit on u2`);
    check(A.errors.length === 0 && B.errors.length === 0, `${tag} 2: no page errors`);
    await A.ctx.close(); await B.ctx.close();
  } catch (e) {
    fail.push(`${tag} 2: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 3. Same-row conflict: the LATER edit wins, deterministically, and the
  //    earlier is not resurrected. Tab B edits u2 first (earlier); tab A edits
  //    the same page later. The later edit (A's) must stand.
  try {
    const { store, handler } = makeShared();
    const A = await openTab(browser, view, handler("A"));
    const B = await openTab(browser, view, handler("B"));
    await matchingUp(A.page); await matchingUp(B.page);
    await correct(B.page, "u2", "Ella S.");          // earlier edit: u2 -> s5
    check(await waitRevision(store, 4), `${tag} 3: tab B's earlier edit of u2 reached the account`);
    await sleep(60); // ensure A's editedAt is strictly later than B's
    await correct(A.page, "u2", SPARE[0].name);       // later edit: u2 -> Daniel (s4)
    check(await waitRevision(store, 5), `${tag} 3: tab A's later edit merged and saved`);
    await forcePoll(A.page);
    check(accountStudent(store, "u2") === SPARE[0].id, `${tag} 3: the later edit wins -- u2 is Daniel (${accountStudent(store, "u2")})`);
    check(accountStudent(store, "u2") !== "s5", `${tag} 3: the earlier edit (Ella) is not resurrected`);
    check((await shownStudent(A.page, "u2")).includes(SPARE[0].name), `${tag} 3: tab A shows the winning (later) student`);
    check(A.errors.length === 0 && B.errors.length === 0, `${tag} 3: no page errors`);
    await A.ctx.close(); await B.ctx.close();
  } catch (e) {
    fail.push(`${tag} 3: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }

  // 4. A row that exists in only one tab is not dropped. Tab B's device no
  //    longer has u2's row (it removed that page), so its save writes an account
  //    copy without it. Tab A, which still holds u2 and corrects it, must keep
  //    the row through the merge -- a page the teacher paid to upload.
  try {
    const { store, ctl, handler } = makeShared();
    ctl.transformB = (state) => {
      if (!state?.groups) return state;
      return {
        ...state,
        groups: state.groups.filter((g) => !(g.pageUploadIds ?? []).includes("u2")),
        pageUploadIds: (state.pageUploadIds ?? []).filter((u) => u !== "u2"),
      };
    };
    const A = await openTab(browser, view, handler("A"));
    const B = await openTab(browser, view, handler("B"));
    await matchingUp(A.page); await matchingUp(B.page);
    await correct(B.page, "u0", SPARE[0].name); // B saves; transform drops u2's row from the account copy
    check(await waitRevision(store, 4), `${tag} 4: tab B wrote an account copy missing u2's row`);
    check(accountStudent(store, "u2") === undefined, `${tag} 4: (sanity) the account copy no longer has u2`);
    await correct(A.page, "u2", "Ella S.");
    check(await waitRevision(store, 5), `${tag} 4: tab A's correction merged and saved`);
    await forcePoll(A.page);
    check(accountStudent(store, "u2") === "s5", `${tag} 4: u2's row is kept, on A's student (${accountStudent(store, "u2")})`);
    check((await rowByUpload(A.page, "u2").count()) === 1, `${tag} 4: tab A still shows the u2 row`);
    check((await shownStudent(A.page, "u2")).includes("Ella S."), `${tag} 4: tab A's u2 row is on Ella`);
    check(A.errors.length === 0 && B.errors.length === 0, `${tag} 4: no page errors`);
    await A.ctx.close(); await B.ctx.close();
  } catch (e) {
    fail.push(`${tag} 4: stopped -- ${String(e.message || e).split("\n")[0]}`);
  }
}

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
