// Remove from roster deletes the student's scanned pages (as its dialog says).
// The demo test is laid out the way a class scan saves it: every student's
// pages in BOTH studentUploadIds and uploadIds, plus a blank test and a page
// the second student shares (identical bytes are one upload). Proven when,
// at 390x844 and 1366x768, removing the first student:
//   - saves a workspace with that student gone and their own pages unlinked
//     from uploadIds, the blank and the shared page still linked;
//   - THEN asks storage to delete exactly their own pages (one POST
//     /api/uploads/delete), and nothing else.
// Placeholder names only (R8).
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
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const browser = await chromium.launch({ executablePath: CHROMIUM });
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const tag = `${W}x${H}`;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const [first, second] = w.students;
  const a = w.assessments.find((x) => x.id === "math-demo");
  a.assignmentUploadIds = ["blank"];
  a.uploadIds = ["blank", "mine-1", "mine-2", "shared", "theirs"];
  a.studentUploadIds = { [first.id]: ["mine-1", "mine-2", "shared"], [second.id]: ["theirs", "shared"] };
  let saved = null;
  let savedAt = 0;
  const deletes = [];
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  await ctx.route("**/api/workspace", (r) => {
    if (r.request().method() === "GET") return r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
    saved = JSON.parse(r.request().postData() || "{}").workspace;
    savedAt = Date.now();
    return r.fulfill(json({ revision: 8 }));
  });
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 150, used: 20, remaining: 130, can_scan: true })));
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", (r) => r.fulfill(json({ state: null, revision: 0 })));
  await ctx.route("**/api/uploads/delete**", (r) => {
    const ids = JSON.parse(r.request().postData() || "{}").ids || [];
    deletes.push({ ids, at: Date.now() });
    return r.fulfill(json({ deleted: ids, missing: [], failed: [], kept: [] }));
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/students?id=${first.id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Remove from roster" }).click();
    await page.getByRole("button", { name: "Remove student" }).click();
    await page.waitForURL(/\/students$/, { timeout: 10000 });
    await page.waitForTimeout(800);
    const t = saved?.assessments?.find((x) => x.id === "math-demo");
    check(!!saved && !saved.students.some((s) => s.id === first.id), `${tag}: the save removes the student`);
    check(!!t && JSON.stringify(t.uploadIds) === JSON.stringify(["blank", "shared", "theirs"]), `${tag}: their own pages are unlinked from the test; the blank and the shared page stay (${JSON.stringify(t?.uploadIds)})`);
    check(deletes.length === 1, `${tag}: one delete request (${deletes.length})`);
    const ids = (deletes[0]?.ids || []).slice().sort();
    check(JSON.stringify(ids) === JSON.stringify(["mine-1", "mine-2"]), `${tag}: it deletes exactly their own pages (${JSON.stringify(ids)})`);
    check(!!deletes[0] && deletes[0].at >= savedAt, `${tag}: and only after the save`);
    check(errors.length === 0, `${tag}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${tag}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await page.screenshot({ path: join(OUT, `remove-student-photos-FAILED-${W}.png`) });
  }
  await ctx.close();
}
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
