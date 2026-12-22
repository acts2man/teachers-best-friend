// Writing class set, review round after PR #218 (branch ...-writing-camera).
// The first rebuild saved only the first student, got stuck after scoring, and
// never scored a new student in the first row. The three causes and their
// fixes, pinned here:
//
//   B1. save() in teacher-app.tsx sent the `revision` captured in its render
//       closure, so the 2nd..Nth per-student save in a class set re-sent the
//       revision the 1st started from and the server 409'd it ("changed in
//       another tab"). Fixed (round 3) by a loop-only saveWriting that chains on
//       the revision each save returns; the app-wide revisionRef that round 2
//       tried was reverted because it stopped same-tab stale saves from 409-ing.
//       Round 4: the loop must also not revert student edits made elsewhere --
//       it folds onto the latest ws.students (real foldWritingStudent), adding
//       only the students this run created.
//   B2/G5. A scored writing row carries no `responses` on its scan group (its
//       scores live on the assessment, keyed to rubric traits), so
//       pagesWithoutRow -- which treats a row as saved only when it has
//       responses and a name -- kept every scored essay's pages "for the next
//       grading", wrongly offered to re-grade already-paid pages, and never
//       cleared the session. Fixed with writingRowSaved + a predicate arg.
//   B3. Students created for a "new" row exist only in the browser until a save
//       writes them; the writing scoring call checks its studentId against the
//       SAVED workspace, so a new student in the first row 400'd before any save
//       ran. Fixed by saving every new student first, then scoring.
//   SF4. "These are 2 different students" sent a class_scan answer-key request
//       even on a writing (rubric) test, where it always came back empty and
//       still cost a scan. For writing the split is a pure reshaping of pages.
//   SF5. Students already scored before a reload are skipped on resume; they
//       must count as scored (not "couldn't be scored"), and a student with a
//       NEW page must be re-scored with it, not skipped.
//
// Fails on 9813ec2 (save sent the closure revision; pagesWithoutRow had no
// predicate; writingRowSaved did not exist; gradeWritingAndSave scored before
// saving new students and skipped on writingScored alone; splitGroup always
// hit class_scan).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
function bundle(entry) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false,
    absWorkingDir: ROOT,
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const { alreadyAdded, alsoFiledTo, writingRowSaved, writingScored, replaceWritingResponses, foldWritingStudent, withCreatedWritingStudents } = bundle("lib/teacher-workflow.ts");
const { defaultRubric } = bundle("lib/writing-rubrics.ts");
const { pagesWithoutRow } = bundle("lib/scan-session.ts");
const { reconcileEvidence } = bundle("lib/teacher-data.ts");

const RUBRIC = defaultRubric("informational", 4);
function writingAssessment() {
  return {
    id: "a", classId: "c", title: "Essay", subject: "ELA", elaArea: "writing", grade: 4,
    framework: "California", createdAt: "", status: "Ready", source: "manual",
    targetStandards: [], uploadIds: [], questions: [], rubric: RUBRIC, responses: [], studentUploadIds: {},
  };
}
function scored(studentId, howMany = RUBRIC.length) {
  return RUBRIC.slice(0, howMany).map((d) => ({
    id: studentId + d.id, studentId, questionId: d.id, answer: "", correct: false,
    misconception: "", confidence: 100, verified: false, rubricScore: 3, match: 75,
  }));
}
const page = (bodyId) => ({ key: bodyId, label: "Page", bodyId, stripId: null, pages: 1 });

test("one paper saved to two students is found, with both", () => {
  const a = { studentUploadIds: { chloe: ["s2"], ella: ["s1", "s2"], ben: ["s3", "blank"], cy: ["s4", "blank"] } };
  assert.deepEqual(alsoFiledTo(a, "chloe", ["s2"]), ["ella"]);
  assert.deepEqual(alsoFiledTo(a, "ben", ["s3", "blank"]), [], "a blank page both have is not one paper");
  assert.deepEqual(alsoFiledTo(a, "amelia", ["s2"]), [], "not saved to them here");
  assert.deepEqual(alsoFiledTo({}, "ben", ["s3"]), []);
});

test("a new student whose pages are already saved under that name is not added again", () => {
  const on = (id, name) => ({ id, name });
  const students = [on("a", "Pat Quinn"), on("b", "Pat Quinn 2"), on("c", "Student 1")];
  const a = { studentUploadIds: { a: ["s0"], b: ["s1"], c: ["s2"] } };
  const who = (name, pages) => alreadyAdded(a, students, name, pages)?.id;
  assert.equal(who("Pat Quinn", ["s0"]), "a");
  assert.equal(who(" pat quinn ", ["s1"]), "b", "numbered when added");
  assert.equal(who("Pat Quinn", ["s9"]), undefined, "another child of that name");
  assert.equal(who("Pat", ["s0"]), undefined);
  assert.equal(who("Student 2", ["s2"]), undefined, "a corrected name is another student");
  assert.equal(who("Pat Quinn", []), undefined);
});

// --- B2 / SF5: writingRowSaved ---

test("writingRowSaved is true only once every trait is scored AND this row's pages are saved", () => {
  let a = writingAssessment();
  a = replaceWritingResponses(a, "s1", scored("s1"));
  assert.equal(writingScored(a, "s1"), true, "all traits have a suggested score");
  assert.equal(writingRowSaved(a, "s1", ["p1"]), false, "scored, but the page is not saved to the student yet");
  a = { ...a, studentUploadIds: { s1: ["p1"] } };
  assert.equal(writingRowSaved(a, "s1", ["p1"]), true, "scored and the page is saved -> done");
});

test("a student scored earlier but with a NEW page in this row is not skipped (SF5/G5)", () => {
  let a = writingAssessment();
  a = replaceWritingResponses(a, "s1", scored("s1"));
  a = { ...a, studentUploadIds: { s1: ["p1"] } };
  assert.equal(writingRowSaved(a, "s1", ["p1", "p2"]), false, "a page not yet saved means the row still needs scoring");
});

test("a half-scored student is not treated as saved", () => {
  let a = writingAssessment();
  a = { ...a, responses: scored("s1", RUBRIC.length - 1), studentUploadIds: { s1: ["p1"] } };
  assert.equal(writingScored(a, "s1"), false, "a trait is unscored");
  assert.equal(writingRowSaved(a, "s1", ["p1"]), false);
});

// --- B2: pagesWithoutRow with the writing predicate ---

test("without a predicate, every scored writing row still reads as ungraded (the bug it guards)", () => {
  const piles = [[page("p1")], [page("p2")]];
  const groups = [
    { key: "g1", name: "Ana", responses: [], studentId: "s1", pageUploadIds: ["p1"] },
    { key: "g2", name: "Ben", responses: [], studentId: "s2", pageUploadIds: ["p2"] },
  ];
  // Writing rows carry no `responses`, so the math default keeps both piles.
  assert.deepEqual(pagesWithoutRow(piles, groups).flat().map((p) => p.bodyId), ["p1", "p2"]);
});

test("with the writing predicate, a scored student's pages are covered and an unscored student's are kept", () => {
  const piles = [[page("p1")], [page("p2")]];
  const groups = [
    { key: "g1", name: "Ana", responses: [], studentId: "s1", pageUploadIds: ["p1"] },
    { key: "g2", name: "Ben", responses: [], studentId: "s2", pageUploadIds: ["p2"] },
  ];
  let a = writingAssessment();
  a = replaceWritingResponses(a, "s1", scored("s1"));
  a = { ...a, studentUploadIds: { s1: ["p1"] } };
  const rowSaved = (g) => !!g.studentId && writingRowSaved(a, g.studentId, g.pageUploadIds);
  assert.deepEqual(
    pagesWithoutRow(piles, groups, new Set(), rowSaved).flat().map((p) => p.bodyId),
    ["p2"],
    "s1 is scored+saved so its page is done; s2 is not, so its page is kept for the next grading",
  );
  // All scored -> nothing left -> the session is cleared, not kept.
  let both = writingAssessment();
  both = replaceWritingResponses(both, "s1", scored("s1"));
  both = replaceWritingResponses(both, "s2", scored("s2"));
  both = { ...both, studentUploadIds: { s1: ["p1"], s2: ["p2"] } };
  const allSaved = (g) => !!g.studentId && writingRowSaved(both, g.studentId, g.pageUploadIds);
  assert.deepEqual(pagesWithoutRow(piles, groups, new Set(), allSaved), [], "all scored -> session clears");
});

test("the math default is unchanged when no predicate is passed", () => {
  const piles = [[page("p1")], [page("p2")]];
  const rows = [
    { key: "g1", name: "Ana", responses: [{ questionId: "q1", answer: "1", verdict: "other" }], pageUploadIds: ["p1"] },
    { key: "g2", name: "Ben", responses: [], pageUploadIds: ["p2"] },
  ];
  assert.deepEqual(pagesWithoutRow(piles, rows).flat().map((p) => p.bodyId), ["p2"], "answers+name = saved; no answers = kept");
});

// --- source pins: the component wiring the behaviour above depends on ---

const APP = readFileSync("components/teacher-app.tsx", "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
const SCAN = readFileSync("components/teacher-class-scan.tsx", "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");

test("B2: there is NO app-wide revision ref; save() keeps closure-revision stale detection", () => {
  // Round 2 added an app-wide revisionRef so save() always sent the latest
  // revision -- which stopped same-tab stale saves from 409-ing and silently
  // restored an old rubric (round 3 BLOCKER 2). It is reverted: save() sends
  // the render-closure `revision` exactly as on main.
  assert.doesNotMatch(APP, /revisionRef/, "the app-wide revision ref is gone");
  assert.match(APP, /\.\.\.\(await packWorkspaceSave\(next,\s*revision\)\)/, "save() sends the closure revision");
});

test("B2: a loop-only saveWriting sends the caller's revision and returns the new revision+workspace", () => {
  assert.match(APP, /async function saveWriting\(/, "a loop-only chained save exists");
  assert.match(APP, /\.\.\.\(await packWorkspaceSave\(next,\s*sendRevision\)\)/, "saveWriting sends the revision the caller passes");
  assert.match(APP, /return \{ ok: true, revision: d\.revision, workspace: next \}/, "it returns the new revision and workspace");
  assert.match(APP, /return \{ ok: false, reason: "conflict" \}/, "a stale loop save still comes back as a conflict");
  assert.match(APP, /return \{ ok: false, reason: "locked" \}/, "a held lock is reported, not clobbered");
  assert.match(APP, /function latestSaved\(\)/, "the loop can read the latest saved workspace+revision");
});

const GRADE = SCAN.slice(SCAN.indexOf("async function gradeWritingAndSave("), SCAN.indexOf("async function saveAll("));

test("B3: every new student is saved before any scoring call, and the ids are written back onto the rows", () => {
  const createdSave = GRADE.indexOf("created.length &&");
  const loop = GRADE.indexOf("for (const row of rows)");
  assert.ok(createdSave > -1, "there is a pre-save guarded by created.length");
  assert.ok(loop > -1 && createdSave < loop, "it runs before the scoring loop");
  // The created ids are written back onto the matching-screen rows (B1b), so a
  // "new" row stops reading as studentId: null in `groups`.
  assert.match(GRADE, /setGroups\(\(prev\) =>[\s\S]*?\.\.\.g, studentId: r\.studentId/);
});

test("B1/B2: the resume-skip judges from the workspace the loop just saved, not the render's assessment", () => {
  // Round 2 read `next` (and the component rowSaved read the render `a`), which
  // never advanced inside the loop -> every row read as unscored and the
  // session was never cleared. Now it reads latestSaved().
  assert.match(GRADE, /latestSaved\(\)\.workspace\.assessments\.find/);
  assert.match(GRADE, /writingRowSaved\(current, row\.studentId, row\.pageUploadIds\)/);
  assert.doesNotMatch(GRADE, /writingRowSaved\(next, row\.studentId/, "the stale-`next` skip is gone");
  // The leftover-pages decision is computed from the saved workspace + the
  // rows' real ids, not the stale component rowSaved.
  assert.match(GRADE, /writingRowSaved\(savedAssessment, g\.studentId, g\.pageUploadIds\)/);
  assert.doesNotMatch(GRADE, /pagesWithoutRow\(piles, groups, discarded, rowSaved\)/, "the stale rowSaved path is gone from the writing loop");
});

test("B1: the loop folds via the shared foldWritingStudent/withCreatedWritingStudents, not an inline copy", () => {
  // The component must call the SAME fold the tests above exercise, so it builds
  // the saved students from the latest ws and keeps edits made elsewhere.
  assert.match(GRADE, /foldWritingStudent\(ws, a\.id, row, responses, created, reconcileEvidence/);
  assert.match(GRADE, /withCreatedWritingStudents\(ws, a\.id, created, reconcileEvidence\)/);
  // The stale pattern that copied name/note/evidence from the loop's starting
  // roster is gone.
  assert.doesNotMatch(GRADE, /keepOtherClassStudents\(ws\.students, students, roster\)/, "the stale-roster merge is gone from the writing loop");
});

test("SF5: students already scored count as scored, not as 'couldn't be scored'", () => {
  assert.match(GRADE, /alreadyScored\+\+/);
  assert.match(GRADE, /const scored = graded \+ alreadyScored/);
  assert.match(GRADE, /const failed = rows\.length - scored/);
});

test("SF4: a writing split reshapes the pages with no AI call", () => {
  const split = SCAN.slice(SCAN.indexOf("async function splitGroup("), SCAN.indexOf("function belongsToRun("));
  const branch = split.indexOf("if (writing)");
  // The non-writing (math/reading) path begins at setSplitting(g.key); the
  // writing branch must return before then, having made no AI call.
  const nonWriting = split.indexOf("setSplitting(g.key)");
  const classScan = split.indexOf('mode: "class_scan"');
  assert.ok(branch > -1, "splitGroup has a writing branch");
  assert.ok(nonWriting > -1 && branch < nonWriting, "the writing branch comes before the non-writing path");
  assert.ok(classScan > -1 && nonWriting < classScan, "the class_scan request is on the non-writing path");
  const body = split.slice(branch, nonWriting);
  assert.match(body, /return;/, "the writing branch returns");
  assert.doesNotMatch(body, /analyzeRequest/, "and never calls the model");
});

// --- integration: the loop's save-chaining wiring, modelled with the real lib
// functions and a fake saveWriting/latestSaved (not pagesWithoutRow alone) ---

function miniWorkspace() {
  return {
    activeClassId: "c", classes: [], lessons: [], resources: [], customStandards: [], groups: [],
    students: [
      { id: "s1", classId: "c", name: "Ana", color: "#1", evidence: [], notes: "" },
      { id: "s2", classId: "c", name: "Ben", color: "#2", evidence: [], notes: "" },
    ],
    assessments: [writingAssessment()],
  };
}
// These tests drive the REAL fold the component uses -- foldWritingStudent and
// withCreatedWritingStudents from lib/teacher-workflow.ts, not a copy -- through
// a model of the save transport (saveWriting/latestSaved/reload), which is the
// React/context part the loop genuinely owns. If the fold reverted the latest
// workspace (the round-4 bug), these fail.
const C = "c";
const stu = (id, name, extra = {}) => ({ id, classId: C, name, color: "#0", evidence: [], notes: "", ...extra });
// A tiny model of teacher-app's save transport: the server holds one revision,
// saveWriting 409s a stale one and advances on a match, latestSaved returns the
// server, reload() catches a lagging reader up. saveChained mirrors the loop:
// read latest, fold with the REAL fold, save; on conflict reload and retry.
function makeServer(workspace, revision = 7) {
  let server = { workspace, revision };
  let reader = () => server;
  const api = {
    latestSaved: () => reader(),
    reload: () => { reader = () => server; },
    saveWriting: (next, sendRevision) => {
      if (sendRevision !== server.revision) return { ok: false, reason: "conflict" };
      server = { workspace: next, revision: server.revision + 1 };
      return { ok: true, revision: server.revision, workspace: next };
    },
    // Another writer (another tab, or a same-tab save on a different path) moves
    // the server on without the loop's reader knowing yet.
    externalSave: (mutate) => { server = { workspace: mutate(server.workspace), revision: server.revision + 1 }; },
    lagReader: () => { const snap = server; reader = () => snap; },
    get server() { return server; },
  };
  const saveChained = async (build) => {
    for (let i = 0; i < 8; i++) {
      const l = api.latestSaved();
      const res = api.saveWriting(build(l.workspace), l.revision);
      if (res.ok) return true;
      if (res.reason === "conflict") { api.reload(); continue; }
      return false;
    }
    return false;
  };
  return { api, saveChained };
}

test("real fold: saves chain, a new student is added, a mid-run rubric edit survives, pages end covered", async () => {
  const { api, saveChained } = makeServer(miniWorkspace());
  const created = [stu("s3", "New Kid")];
  const rows = [
    { key: "g1", studentId: "s1", pageUploadIds: ["p1"] },
    { key: "g2", studentId: "s2", pageUploadIds: ["p2"] },
    { key: "g3", studentId: "s3", pageUploadIds: ["p3"] }, // the created student
  ];
  // Pre-save the new student via the REAL helper.
  assert.ok(await saveChained((ws) => withCreatedWritingStudents(ws, "a", created, reconcileEvidence)));
  for (let i = 0; i < rows.length; i++) {
    // Before student 2, the teacher saves a rubric edit on another path.
    if (i === 1) api.externalSave((ws) => ({ ...ws, assessments: ws.assessments.map((x) => (x.id === "a" ? { ...x, rubric: x.rubric.map((d, di) => (di === 0 ? { ...d, descriptor: "TEACHER EDIT" } : d)) } : x)) }));
    assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", rows[i], scored(rows[i].studentId), created, reconcileEvidence)), `student ${rows[i].studentId} saved`);
  }
  const finalWs = api.server.workspace;
  const finalA = finalWs.assessments.find((x) => x.id === "a");
  assert.equal(finalA.rubric[0].descriptor, "TEACHER EDIT", "the mid-run rubric edit was carried, not overwritten");
  for (const r of rows) assert.ok(writingRowSaved(finalA, r.studentId, r.pageUploadIds), `${r.studentId} scored+saved`);
  assert.ok(finalWs.students.some((s) => s.id === "s3"), "the new student is saved");
  const piles = [[page("p1")], [page("p2")], [page("p3")]];
  const rowGroups = rows.map((r) => ({ key: r.key, pageUploadIds: r.pageUploadIds, name: "x", responses: [], studentId: r.studentId }));
  const left = pagesWithoutRow(piles, rowGroups, new Set(), (g) => !!g.studentId && writingRowSaved(finalA, g.studentId, g.pageUploadIds));
  assert.deepEqual(left, [], "no pages are kept once every student has saved");
});

test("BLOCKER 1: a student renamed + noted elsewhere mid-run keeps the new name and note (same tab)", async () => {
  // Student C is on the roster; the loop starts. Before scoring C, the teacher
  // (same tab, another path) renames C and adds a note and evidence. The loop
  // then folds C's scores on -- and must keep the new name/note/evidence.
  const ws0 = { ...miniWorkspace(), students: [stu("s1", "Ana"), stu("s2", "Ben"), stu("c", "Cara")] };
  const { api, saveChained } = makeServer(ws0);
  const created = [];
  // Score s1 first.
  assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", { studentId: "s1", pageUploadIds: ["p1"] }, scored("s1"), created, reconcileEvidence)));
  // The edit lands on the server (same revision chain, no conflict): C renamed,
  // a note and a piece of evidence added.
  api.externalSave((ws) => ({ ...ws, students: ws.students.map((s) => (s.id === "c" ? { ...s, name: "Cara Nguyen", notes: "Needs a conference", evidence: [{ id: "e1", standard: "W.4.1", level: "On grade", source: "confirmed" }] } : s)) }));
  // Now the loop scores C.
  assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", { studentId: "c", pageUploadIds: ["pc"] }, scored("c"), created, reconcileEvidence)));
  const c = api.server.workspace.students.find((s) => s.id === "c");
  assert.equal(c.name, "Cara Nguyen", "the rename survived");
  assert.equal(c.notes, "Needs a conference", "the note survived");
  assert.equal(c.evidence.length, 1, "the evidence survived");
  assert.ok(writingRowSaved(api.server.workspace.assessments.find((x) => x.id === "a"), "c", ["pc"]), "C's scores saved too");
});

test("BLOCKER 1: a rename + note made in another tab survives the 409 -> reload -> re-fold path", async () => {
  const ws0 = { ...miniWorkspace(), students: [stu("s1", "Ana"), stu("c", "Cara")] };
  const { api, saveChained } = makeServer(ws0);
  const created = [];
  assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", { studentId: "s1", pageUploadIds: ["p1"] }, scored("s1"), created, reconcileEvidence)));
  // The loop's reader lags (it still holds the post-s1 snapshot); meanwhile
  // ANOTHER tab renames C and adds a note, moving the server on. The loop's
  // next save sends the stale revision -> 409 -> reload -> re-fold.
  api.lagReader();
  api.externalSave((ws) => ({ ...ws, students: ws.students.map((s) => (s.id === "c" ? { ...s, name: "Cara Nguyen", notes: "Reader this week" } : s)) }));
  assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", { studentId: "c", pageUploadIds: ["pc"] }, scored("c"), created, reconcileEvidence)), "recovered after the 409");
  const c = api.server.workspace.students.find((s) => s.id === "c");
  assert.equal(c.name, "Cara Nguyen", "the other tab's rename survived the re-fold");
  assert.equal(c.notes, "Reader this week", "the other tab's note survived the re-fold");
  assert.ok(writingRowSaved(api.server.workspace.assessments.find((x) => x.id === "a"), "c", ["pc"]));
});

test("BLOCKER 1: a student deleted elsewhere mid-run stays deleted (the loop does not re-add it)", async () => {
  const ws0 = { ...miniWorkspace(), students: [stu("s1", "Ana"), stu("c", "Cara")] };
  const { api, saveChained } = makeServer(ws0);
  const created = [];
  assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", { studentId: "s1", pageUploadIds: ["p1"] }, scored("s1"), created, reconcileEvidence)));
  // The teacher deletes C elsewhere.
  api.externalSave((ws) => ({ ...ws, students: ws.students.filter((s) => s.id !== "c") }));
  // The loop scores s1 again (resume-style) -- C must not come back.
  assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", { studentId: "s1", pageUploadIds: ["p1b"] }, scored("s1"), created, reconcileEvidence)));
  assert.ok(!api.server.workspace.students.some((s) => s.id === "c"), "the deleted student stayed deleted");
});

test("round 5: a student THIS run created, deleted elsewhere mid-run, stays deleted", async () => {
  const { api, saveChained } = makeServer(miniWorkspace());
  const created = [stu("s3", "Pat Quinn")];
  // The run saves its new student up front (the REAL helper).
  assert.ok(await saveChained((ws) => withCreatedWritingStudents(ws, "a", created, reconcileEvidence)));
  assert.ok(api.server.workspace.students.some((s) => s.id === "s3"), "the new student was saved before scoring");
  // Another tab deletes the new student.
  api.externalSave((ws) => ({ ...ws, students: ws.students.filter((s) => s.id !== "s3") }));
  // The loop scores the next student, passing `created` as the component does.
  assert.ok(await saveChained((ws) => foldWritingStudent(ws, "a", { studentId: "s1", pageUploadIds: ["p1"] }, scored("s1"), created, reconcileEvidence)));
  assert.ok(!api.server.workspace.students.some((s) => s.id === "s3"), "the deleted new student stayed deleted");
  assert.ok(writingRowSaved(api.server.workspace.assessments.find((x) => x.id === "a"), "s1", ["p1"]), "s1 still scored and saved");
});
