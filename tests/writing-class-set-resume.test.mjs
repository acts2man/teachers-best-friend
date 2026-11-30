// Writing class set, review round after PR #218 (branch ...-writing-camera).
// The first rebuild saved only the first student, got stuck after scoring, and
// never scored a new student in the first row. The three causes and their
// fixes, pinned here:
//
//   B1. save() in teacher-app.tsx sent the `revision` captured in its render
//       closure, so the 2nd..Nth per-student save in a class set re-sent the
//       revision the 1st started from and the server 409'd it ("changed in
//       another tab"). Fixed with a revisionRef advanced on every save.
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
const { writingRowSaved, writingScored, replaceWritingResponses } = bundle("lib/teacher-workflow.ts");
const { defaultRubric } = bundle("lib/writing-rubrics.ts");
const { pagesWithoutRow } = bundle("lib/scan-session.ts");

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

test("B1: save() sends the latest revision from a ref, not the render-closure revision", () => {
  assert.match(APP, /const\s+revisionRef\s*=\s*useRef\(revision\)/, "a ref seeded from the current revision");
  assert.match(APP, /body:\s*JSON\.stringify\(\{\s*workspace:\s*next,\s*revision:\s*revisionRef\.current\s*\}\)/, "the PUT body reads the ref");
  assert.match(APP, /revisionRef\.current\s*=\s*d\.revision/, "save advances the ref on success");
  assert.doesNotMatch(APP, /JSON\.stringify\(\{\s*workspace:\s*next,\s*revision\s*\}\)/, "the stale closure revision is gone from the PUT body");
});

const GRADE = SCAN.slice(SCAN.indexOf("async function gradeWritingAndSave("), SCAN.indexOf("async function saveAll("));

test("B3: every new student is saved before any scoring call", () => {
  const createdSave = GRADE.indexOf("if (created.length)");
  const loop = GRADE.indexOf("for (const row of rows)");
  assert.ok(createdSave > -1, "there is a save guarded by created.length");
  assert.ok(loop > -1 && createdSave < loop, "it runs before the scoring loop");
  // and that pre-save carries the whole roster (new students included).
  const preSave = GRADE.slice(createdSave, loop);
  assert.match(preSave, /keepOtherClassStudents\(w\.students, students, roster\)/);
});

test("B2/SF5: the resume-skip tests this row's saved pages, not just that the student was ever scored", () => {
  assert.match(GRADE, /writingRowSaved\(next, row\.studentId, row\.pageUploadIds\)/);
  assert.doesNotMatch(GRADE, /writingScored\(next, row\.studentId\)/, "the pages-blind skip is gone");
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
