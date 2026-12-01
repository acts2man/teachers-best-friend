// Writing class set, review follow-ups after PR #218:
//   1. New students' ids are written onto the matching-screen rows only AFTER
//      the up-front withCreatedWritingStudents save SUCCEEDS -- so a failed save
//      never leaves a row pointing at a student that was never saved. And a
//      resume (a reload between that save and the scan-session sync) matches an
//      already-saved student by exact name instead of creating a duplicate
//      (savedWritingStudentId).
//   2. A row whose student was deleted elsewhere mid-run is counted as removed,
//      not as "(N new)" and not as "couldn't be scored"; a single plain message
//      says the student was removed.
//   3. foldWritingStudent no longer takes a `created` argument.
//
// Fails on b5aa8a2 (origin/main): the ids were written before the save;
// gradeWritingAndSave created a fresh student for every null row (no
// savedWritingStudentId); a deleted student counted as failed and toward
// "(N new)"; and foldWritingStudent still took `created` as its 5th argument.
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
const { savedWritingStudentId, foldWritingStudent, writingRowSaved } = bundle("lib/teacher-workflow.ts");
const { defaultRubric } = bundle("lib/writing-rubrics.ts");
const { reconcileEvidence } = bundle("lib/teacher-data.ts");

const RUBRIC = defaultRubric("informational", 4);
const C = "c";
const stu = (id, name, extra = {}) => ({ id, classId: C, name, color: "#0", evidence: [], notes: "", ...extra });
function writingAssessment() {
  return {
    id: "a", classId: C, title: "Essay", subject: "ELA", elaArea: "writing", grade: 4,
    framework: "California", createdAt: "", status: "Ready", source: "manual",
    targetStandards: [], uploadIds: [], questions: [], rubric: RUBRIC, responses: [], studentUploadIds: {},
  };
}
function scored(studentId) {
  return RUBRIC.map((d) => ({
    id: studentId + d.id, studentId, questionId: d.id, answer: "", correct: false,
    misconception: "", confidence: 100, verified: false, rubricScore: 3, match: 75,
  }));
}

// --- 1b: savedWritingStudentId (the resume-dedup helper) ---

test("savedWritingStudentId reuses an existing student with the exact name in the class", () => {
  const roster = [stu("s1", "Ana Lopez"), stu("s2", "Ben Ortiz")];
  assert.equal(savedWritingStudentId(roster, C, "Ana Lopez"), "s1");
  assert.equal(savedWritingStudentId(roster, C, "  ana   lopez "), "s1", "trim + case + inner spaces are normalized");
});

test("savedWritingStudentId returns null with no match, an empty name, or a different class", () => {
  const roster = [stu("s1", "Ana Lopez")];
  assert.equal(savedWritingStudentId(roster, C, "Nobody Here"), null);
  assert.equal(savedWritingStudentId(roster, C, "   "), null);
  assert.equal(savedWritingStudentId([stu("s1", "Ana Lopez", { classId: "other" })], C, "Ana Lopez"), null, "a student in another class is not reused");
});

test("savedWritingStudentId returns null when two class students share the name (teacher resolves)", () => {
  const roster = [stu("s1", "Ana Lopez"), stu("s2", "Ana Lopez")];
  assert.equal(savedWritingStudentId(roster, C, "Ana Lopez"), null, "an ambiguous duplicate name is left for the teacher");
});

test("resume: a saved 'new' student is reused, not duplicated", () => {
  // Last run created + saved "Pat Quinn" (s3); the scan session came back before
  // syncing the id, so the row is studentId:null with that name. The loop's
  // row-id step reuses s3 instead of minting a second student.
  const roster = [stu("s1", "Ana"), stu("s2", "Ben"), stu("s3", "Pat Quinn")];
  const rowName = "Pat Quinn";
  const reused = savedWritingStudentId(roster, C, rowName);
  assert.equal(reused, "s3", "the row resolves to the already-saved student");
});

// --- 3: foldWritingStudent no longer takes `created` ---

test("foldWritingStudent folds with the new (no-`created`) arity", () => {
  // Called exactly as the component now does: (ws, id, row, responses,
  // reconcile, replaceConfirmed?). On main this bound `reconcile` to the
  // `created` slot and threw when it tried to call the missing reconcile.
  let ws = { activeClassId: C, classes: [], lessons: [], resources: [], customStandards: [], groups: [], students: [stu("s1", "Ana")], assessments: [writingAssessment()] };
  ws = foldWritingStudent(ws, "a", { studentId: "s1", pageUploadIds: ["p1"] }, scored("s1"), reconcileEvidence);
  const a = ws.assessments.find((x) => x.id === "a");
  assert.ok(writingRowSaved(a, "s1", ["p1"]), "the student's pages and scores folded in");
  assert.equal(ws.students.length, 1, "no student was added or dropped");
});

test("foldWritingStudent never re-adds a student missing from ws.students (deletion sticks)", () => {
  // s3 is NOT in ws.students (deleted elsewhere). Folding its row must not
  // resurrect it -- the fold builds the roster from ws.students only.
  let ws = { activeClassId: C, classes: [], lessons: [], resources: [], customStandards: [], groups: [], students: [stu("s1", "Ana")], assessments: [writingAssessment()] };
  ws = foldWritingStudent(ws, "a", { studentId: "s3", pageUploadIds: ["p3"] }, scored("s3"), reconcileEvidence);
  assert.ok(!ws.students.some((s) => s.id === "s3"), "the deleted student was not re-added");
});

// --- source pins: the component wiring for items 1 and 2 ---

const SCAN = readFileSync("components/teacher-class-scan.tsx", "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
const GRADE = SCAN.slice(SCAN.indexOf("async function gradeWritingAndSave("), SCAN.indexOf("async function saveAll("));

test("1b: a 'new' row reuses an already-saved student before creating one", () => {
  assert.match(GRADE, /savedWritingStudentId\(savedRoster, classroom\.id, g\.name\)/);
  // The reuse is checked before crypto.randomUUID() mints a new id.
  const reuse = GRADE.indexOf("savedWritingStudentId(");
  const mint = GRADE.indexOf("crypto.randomUUID()");
  assert.ok(reuse > -1 && mint > -1 && reuse < mint, "the reuse check comes before minting a new id");
});

test("1a: the created ids are written onto the rows only AFTER the up-front save", () => {
  const save = GRADE.indexOf("withCreatedWritingStudents(ws, a.id, created, reconcileEvidence)");
  const writeback = GRADE.indexOf("studentId: r.studentId");
  const loop = GRADE.indexOf("for (const row of rows)");
  assert.ok(save > -1 && writeback > -1, "both the save and the id writeback are present");
  assert.ok(save < writeback, "the writeback runs after the created-students save");
  assert.ok(writeback < loop, "and before the scoring loop");
});

test("2: a student deleted mid-run is counted as removed, out of 'new' and 'couldn't be scored'", () => {
  // The loop detects a row whose student is gone from the saved workspace.
  assert.match(GRADE, /if \(!latestSaved\(\)\.workspace\.students\.some\(\(s\) => s\.id === row\.studentId\)\) \{\s*removed\+\+/);
  // removed is excluded from the failed count...
  assert.match(GRADE, /const failed = rows\.length - scored - removed/);
  // ...and from the "(N new)" count, which now uses only new students that
  // survived to the saved workspace.
  assert.match(GRADE, /const newSaved = created\.filter\(\(s\) => savedStudentIds\.has\(s\.id\)\)\.length/);
  assert.match(GRADE, /newSaved \? " \(" \+ newSaved \+ " new\)"/);
  assert.doesNotMatch(GRADE, /created\.length \? " \(" \+ created\.length \+ " new\)"/, "the raw created count is no longer announced as new");
  // ...and reported with one plain message.
  assert.match(GRADE, /removed > 0/);
  assert.match(GRADE, /removed during scanning, so their pages weren’t scored/);
});
