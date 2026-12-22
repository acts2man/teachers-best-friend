// Whose paper is this? (22 Dec 2026). The class scan must ask, never guess:
//   1. two students' papers in one pile (a forgotten "Next student") are not
//      pre-filled, cannot be saved unanswered, and split onto the right two;
//   2. a paper with no readable name is not saved as an invented student;
//   3. a whole class in one PDF -- pages compressed as office scanners do it
//      (JBIG2, JPEG 2000, JPEG) -- is sorted page by page, and a PDF with a
//      page that will not draw is refused, not graded as a blank sheet;
//   4. a file that did not upload, or was on its way, is still reported after
//      a reload, and the notice outlives Save;
//   5. two PDFs that share an identical page keep it as two pages;
//   6. a nameless paper in a stack is not filed under the student before it.
//   7. undo keeps the teacher's answer, and keeps a question still open;
// The fake AI answers every question with the name of the page file it was
// sent, so a paper filed under the wrong child shows in what is saved. Demo
// workspace, placeholder names, /api/* mocked.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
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

/** Page pictures "p1.jpg".. , each different, so no two are the same upload. */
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

/** A small PDF with one line of text a page. */
function pdf(lines) {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids = lines.map((line) => {
    const text = `BT /F 30 Tf 60 700 Td (${line}) Tj ET`;
    objs.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${objs.length} 0 R /Resources << /Font << /F 3 0 R >> >> >>`);
    return objs.length + " 0 R";
  });
  objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(" ")}] >>`;
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("");
  return Buffer.from(out + `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

async function open({ names, refuse, hold, writing }) {
  const w = JSON.parse(FIXTURE);
  // A writing test: undo takes a page off a row and keeps the row.
  if (writing) w.assessments = [{ id: "ela-writing", classId: w.activeClassId, title: "Essay", subject: "ELA", elaArea: "writing", grade: w.classes[0].grade, framework: w.classes[0].framework, createdAt: "2026-11-17T00:00:00Z", status: "Ready", uploadIds: [], source: "manual", targetStandards: [], questions: [], genre: "informational", rubric: [{ id: "t1", name: "Answer", max: 4, descriptor: "x", standard: "W.4.1" }], responses: [] }, ...w.assessments];
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  w.assessments = w.assessments.map((a) => (a.id === "ela-demo" ? { ...a, responses: [], studentUploadIds: {}, uploadIds: [], studentOrder: [] } : a));
  const roster = w.students.length;
  const st = { w, roster, files: [], shas: [], hold, bodies: [], grades: 0, session: { state: null, revision: 0 }, refuse };
  const qids = w.assessments.find((a) => a.id === "ela-demo").questions.filter((q) => !q.excluded).map((q) => q.id);
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route("**/api/**", async (r) => {
    const q = r.request();
    const path = new URL(q.url()).pathname;
    const post = q.method() !== "GET";
    if (path === "/api/workspace") {
      if (!post) return r.fulfill(json({ workspace: st.w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
      st.w = q.postDataJSON().workspace;
      st.saved = true;
      return r.fulfill(json({ revision: 8 }));
    }
    if (path === "/api/quota") return r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true }));
    if (path === "/api/uploads" && post) {
      const buf = q.postDataBuffer();
      const name = buf.toString("latin1").match(/filename="([^"]+)"/)[1];
      if (st.refuse && name.startsWith(st.refuse)) return r.fulfill(json({ error: "Not this one." }, 400));
      st.bodies.push({ name, bytes: buf.subarray(buf.indexOf("\r\n\r\n") + 4) });
      if (st.hold && name.startsWith(st.hold)) return; // never answered
      // As the server does: identical bytes are one upload.
      const sha = createHash("sha256").update(st.bodies.at(-1).bytes.toString("latin1").replace(/\r\n--[^\r]*--\r\n$/, ""), "latin1").digest("hex");
      const known = st.shas.indexOf(sha);
      if (known < 0) { st.shas.push(sha); st.files.push(name.replace(/\.\w+$/, "")); }
      const id = "u" + (known < 0 ? st.files.length : known + 1);
      return r.fulfill(json({ id, name, size: buf.length, mime: "image/jpeg", pages: 1 }));
    }
    if (path.startsWith("/api/uploads")) return r.fulfill(json({ error: "no" }, 404));
    if (path === "/api/scans/reserve") return r.fulfill(json({ charged: 1, alreadyPaid: 0, remaining: 400 }));
    if (path === "/api/scans/session") {
      if (q.method() === "PUT" || q.method() === "POST") st.session = { state: q.postDataJSON().state, revision: st.session.revision + 1 };
      if (q.method() === "DELETE") st.session = { state: null, revision: 0 };
      return r.fulfill(json(st.session));
    }
    if (path === "/api/analyze") {
      const p = q.postDataJSON();
      const of = (id) => st.files[Number(id.slice(1)) - 1];
      if (p.mode === "name_strip")
        return r.fulfill(json({ result: { pages: p.uploadIds.map((id, page) => ({ page, name: names[of(id).replace(/-name$/, "")] ?? "", confidence: names[of(id).replace(/-name$/, "")] ? 95 : 0, box: null })) } }));
      st.grades++;
      return r.fulfill(json({ result: { groups: p.pageGroups.map((pages, group) => {
        const from = pages.map((i) => of(p.uploadIds[i])).join("+");
        return { group, nameSeen: "", responses: qids.map((questionId) => ({ questionId, verdict: "other", answer: from, finalAnswer: from })) };
      }) } }));
    }
    return r.fulfill(json({ ok: true }));
  });
  const page = await ctx.newPage();
  await page.goto(BASE + "/assessments?id=" + (writing ? "ela-writing" : "ela-demo") + "&tab=responses");
  await page.locator(".class-scan-panel").waitFor();
  await page.waitForTimeout(700);
  const save = page.locator("button").filter({ hasText: /^Confirm & save/ }).first();
  const rows = page.locator(".name-match-row");
  return {
    ctx, page, st, save, rows,
    pile: (...n) => page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles(n.map(file)),
    pilePdf: (name, buffer) => page.locator('input[aria-label="Choose pages of this student\'s work"]').setInputFiles({ name, mimeType: "application/pdf", buffer }),
    stackPages: (...n) => page.locator('input[aria-label^="Upload a whole stack"]').setInputFiles(n.map(file)),
    undo: async () => {
      const more = page.locator(".class-scan-panel details.more-options").first();
      if (!(await more.evaluate((e) => e.open))) await more.locator("summary").click();
      await more.locator("button", { hasText: "Undo last" }).click();
      await page.waitForTimeout(400);
    },
    next: async () => {
      const more = page.locator(".class-scan-panel details.more-options").first();
      if (!(await more.evaluate((e) => e.open))) await more.locator("summary").click();
      await more.locator("button", { hasText: "Next student" }).click();
    },
    stack: (f) => page.locator('input[aria-label^="Upload a whole stack"]').setInputFiles(join(HERE, "fixtures", f)),
    gradeButton: (n) => page.locator(".class-scan-panel button").filter({ hasText: new RegExp("^Grade " + n + " page") }).first(),
    whose: () => rows.evaluateAll((els) => els.map((e) => e.dataset.studentId)),
    /** Whose name each page's answers were saved under. */
    filed: () => Object.fromEntries([...new Set(st.w.assessments.find((a) => a.id === "ela-demo").responses.map((r) => r.answer + "|" + (st.w.students.find((s) => s.id === r.studentId)?.name ?? "?")))].map((x) => x.split("|"))),
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function scenario(name, opts, run) {
  const t = await open(opts);
  try {
    await run(t, (c, m) => check(c, name + ": " + m));
  } catch (e) {
    fail.push(`${name}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await t.page.screenshot({ path: join(HERE, "out", "unsure-papers-FAILED.png") }).catch(() => {});
  }
  await t.ctx.close();
}

await Promise.all([
  scenario("two students in one pile", { names: { p1: "Amelia R.", p3: "Benjamin L." } }, async (t, ok) => {
    await t.pile(1, 2, 3, 4);
    await t.gradeButton(4).click();
    await t.save.waitFor();
    ok(same(await t.whose(), [""]), "nobody is pre-filled");
    ok(/“Amelia R.” and “Benjamin L.”/.test(await t.rows.first().innerText()), "both names are shown");
    ok(await t.save.isDisabled(), "it cannot be saved unanswered");
    // The question outlives a reload, which loses the name reads.
    await t.page.waitForTimeout(1500);
    await t.page.reload();
    await t.save.waitFor();
    ok((await t.save.isDisabled()) && same(await t.whose(), [""]), "still asked after a reload");
    ok((await t.page.locator(".name-match-split").count()) === 1, "and can still be split");
  }),
  scenario("two students in one pile, split", { names: { p1: "Amelia R.", p3: "Benjamin L." } }, async (t, ok) => {
    await t.pile(1, 2, 3, 4);
    await t.gradeButton(4).click();
    await t.page.locator(".name-match-split").click();
    await t.page.waitForFunction(() => document.querySelectorAll(".name-match-row").length === 2);
    await t.save.click();
    await t.page.waitForTimeout(1200);
    ok(same(t.filed(), { "p1+p2": "Amelia R.", "p3+p4": "Benjamin L." }), "each half is saved to its own student " + JSON.stringify(t.filed()));
  }),
  scenario("no readable name", { names: {} }, async (t, ok) => {
    await t.pile(1);
    await t.gradeButton(1).click();
    await t.save.waitFor();
    ok(await t.save.isDisabled(), "it cannot be saved unanswered");
    ok(/couldn’t be read clearly/.test(await t.rows.first().innerText()), "the reason is said");
  }),
  scenario("a class set in one PDF", { names: { "scanned-class page 1": "Amelia R.", "scanned-class page 2": "Benjamin L.", "scanned-class page 3": "Chloe M." } }, async (t, ok) => {
    await t.stack("scanned-class.pdf");
    await t.save.waitFor();
    ok((await t.rows.count()) === 3, "three papers");
    await t.save.click();
    await t.page.waitForTimeout(1200);
    ok(same(t.filed(), { "scanned-class page 1": "Amelia R.", "scanned-class page 2": "Benjamin L.", "scanned-class page 3": "Chloe M." }), "each page is its own student's " + JSON.stringify(t.filed()));
    ok(t.st.w.students.length === t.st.roster, "no student is invented");
    // Each picture has both ink and paper on it: a decoder that failed draws one colour.
    for (const { name, bytes } of t.st.bodies.filter((b) => !b.name.includes("-name"))) {
      const spread = await maker.evaluate(async (b64) => {
        const bmp = await createImageBitmap(await (await fetch("data:image/jpeg;base64," + b64)).blob());
        const x = Object.assign(document.createElement("canvas"), { width: 200, height: 260 }).getContext("2d");
        x.drawImage(bmp, 0, 0, 200, 260);
        const d = x.getImageData(0, 0, 200, 260).data;
        let lo = 255, hi = 0;
        for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
        return hi - lo;
      }, bytes.toString("base64"));
      ok(spread > 100, `${name} was drawn, not left blank (${spread})`);
    }
  }),
  scenario("a PDF page that will not draw", { names: {} }, async (t, ok) => {
    await t.stack("undecodable.pdf");
    await t.page.locator("[data-sonner-toast]", { hasText: "couldn't be opened" }).waitFor();
    ok(t.st.files.length === 0 && t.st.grades === 0, "nothing is uploaded or graded");
  }),
  scenario("a file that did not upload, then a reload", { names: { p1: "Amelia R." }, refuse: "p2" }, async (t, ok) => {
    await t.pile(1, 2);
    await t.page.locator(".failed-pages").waitFor();
    await t.page.waitForTimeout(1200);
    await t.page.reload();
    const lost = t.page.locator(".lost-pages");
    await lost.waitFor();
    ok((await lost.innerText()).includes("p2.jpg"), "the missing page is named");
    await t.gradeButton(1).click();
    await t.page.waitForTimeout(500);
    ok(t.st.grades === 0, "grading waits for the teacher");
    await lost.locator("button").click();
    await t.gradeButton(1).click();
    await t.save.waitFor();
    ok(t.st.grades === 1, "and goes ahead once they have answered");
  }),
  scenario("the lost-page notice, with the matching open", { names: { p1: "Amelia R." }, refuse: "p2" }, async (t, ok) => {
    await t.pile(1);
    await t.gradeButton(1).click();
    await t.save.waitFor();
    await t.pile(2).catch(() => {});
    await t.page.locator(".failed-pages").waitFor();
    await t.page.waitForTimeout(1500);
    await t.page.reload();
    await t.page.locator(".lost-pages").waitFor();
    await t.save.click();
    await t.page.waitForTimeout(800);
    ok(!t.st.saved && (await t.page.locator(".lost-pages").count()) === 1, "Save waits for it to be answered");
    await t.page.locator(".lost-pages button").click();
    await t.save.click();
    await t.page.waitForTimeout(800);
    ok(t.st.saved, "then saves");
  }),
  scenario("a reload in the middle of an upload", { names: { p1: "Amelia R." }, hold: "p2" }, async (t, ok) => {
    await t.pile(1, 2);
    await t.page.waitForTimeout(1500);
    await t.page.reload();
    const lost = t.page.locator(".lost-pages");
    await lost.waitFor();
    const text = await lost.innerText();
    ok(text.includes("p2.jpg") && !text.includes("p1.jpg"), "names the page that was on its way, and only that one");
  }),
  scenario("two PDFs that share a page", { names: { "ana page 1": "Amelia R.", "ben page 1": "Benjamin L." } }, async (t, ok) => {
    await t.pilePdf("ana.pdf", pdf(["Amelia", "Blank page two"]));
    await t.gradeButton(2).waitFor();
    await t.next();
    await t.pilePdf("ben.pdf", pdf(["Benjamin", "Blank page two"]));
    await t.gradeButton(4).click();
    await t.save.waitFor();
    const ids = (await t.rows.evaluateAll((els) => els.map((e) => e.dataset.uploadIds))).join(" ").split(" ");
    ok(ids.length === 4 && new Set(ids).size === 4, "four pages, four uploads " + ids.join(","));
  }),
  scenario("a nameless paper in a stack", { names: { p1: "Amelia R.", p2: "Benjamin L.", p3: "Chloe M.", p5: "Daniel K." } }, async (t, ok) => {
    await t.stackPages(1, 2, 3, 4, 5);
    await t.save.waitFor();
    ok(same(await t.whose(), ["s1", "s2", "", "s4"]) && (await t.save.isDisabled()), "it is asked about, not filed under the last name");
    ok(/more than the others/.test(await t.rows.nth(2).innerText()), "the reason is said");
    await t.page.locator(".name-match-split").click();
    await t.page.waitForFunction(() => document.querySelectorAll(".name-match-row").length === 5);
    ok(same(await t.whose(), ["s1", "s2", "s3", "", "s4"]) && (await t.save.isDisabled()), "split off, it is still the teacher's to match");
  }),
  scenario("undo after the teacher answered", { writing: true, names: { p1: "Amelia R.", p2: "Benjamin L." } }, async (t, ok) => {
    await t.pile(1, 2);
    await t.page.locator(".class-scan-panel button").filter({ hasText: /^(Grade|Match|Read)/ }).first().click();
    await t.rows.first().waitFor();
    ok(same(await t.whose(), [""]), "two names are asked about");
    await t.rows.first().locator("[role=combobox]").first().click();
    await t.page.getByRole("option", { name: /Chloe M/ }).click();
    await t.undo();
    ok(same(await t.whose(), ["s3"]), "the teacher's own choice stands");
  }),
  scenario("undo on a paper that is still too long", { writing: true, names: { p1: "Amelia R.", p2: "Benjamin L.", p3: "Chloe M.", p4: "Daniel K." } }, async (t, ok) => {
    await t.stackPages(1, 2, 3, 4, 5, 6);
    await t.rows.first().waitFor();
    ok(same(await t.whose(), ["s1", "s2", "s3", ""]), "asked about with two extra pages");
    await t.undo();
    ok(same(await t.whose(), ["s1", "s2", "s3", ""]), "and with one");
    await t.undo();
    ok(same(await t.whose(), ["s1", "s2", "s3", "s4"]), "matched once it is as long as the others");
  }),
]);
await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
