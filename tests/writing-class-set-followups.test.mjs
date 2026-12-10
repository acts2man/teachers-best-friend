// Writing class set, review follow-ups after PR #220 (round 3):
//   1. BLOCKER -- a "new" row is matched to its student by a client id minted
//      when the row was built (newStudentId), NEVER by name. Two off-roster
//      papers that read the same name keep their own ids, so a new "Amelia R."
//      can never be folded into an existing "Amelia R." and overwrite her
//      scores. savedWritingStudentId (the name matcher) is gone.
//   2. SF2 -- a row whose student was deleted mid-run has its pages counted as
//      covered, so they are NOT kept for the next grading; the "removed during
//      scanning" message is the only thing shown for it.
//   3. SF3 -- the deletion can land DURING the scoring call, so the roster is
//      re-checked after analyze returns and before the fold; a gone student is
//      counted as removed, never saved under the deleted id.
//   4. SF5 -- "(N new)" counts every row whose final id is its newStudentId and
//      survived to the saved roster, across all passes -- so a student created
//      on an earlier pass that a resume continues is still counted.
//   foldWritingStudent keeps the no-`created` arity from #218.
//
// Fails on b372209 (the PR #220 tip this round reviewed): resolveScannedGroups
// had no newStudentId; gradeWritingAndSave matched new rows by name
// (savedWritingStudentId), so two same-name papers merged; a removed row's
// pages were kept (no removedKeys); there was no post-scoring roster re-check;
// and "(N new)" counted created.length, under-counting on a resume.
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
const { foldWritingStudent, writingRowSaved } = bundle("lib/teacher-workflow.ts");
const { resolveScannedGroups } = bundle("lib/teacher-class-scan.ts");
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

// --- 1: id-based new-student matching (never by name) ---

test("BLOCKER: two off-roster papers with the SAME name get distinct new ids", () => {
  // Two groups, one page each, both read "Amelia R." -- a name not on the
  // roster. Neither strong-matches, so both are studentId: null, and each is
  // handed its OWN newStudentId. The grading loop keys the student off that id,
  // so the two papers become two students instead of one overwriting the other.
  const names = [
    { page: 0, name: "Amelia R.", confidence: 95 },
    { page: 1, name: "Amelia R.", confidence: 95 },
  ];
  const rows = resolveScannedGroups([[0], [1]], names, [], ["u0", "u1"], [], [null, null]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].studentId, null, "no roster match -> new row");
  assert.equal(rows[1].studentId, null, "no roster match -> new row");
  assert.ok(rows[0].newStudentId && rows[1].newStudentId, "each new row carries a client id");
  assert.notEqual(rows[0].newStudentId, rows[1].newStudentId, "the two same-name papers do NOT share an id");
});

test("resolveScannedGroups gives every row a unique newStudentId", () => {
  const rows = resolveScannedGroups([[0], [1], [2]], [], [], ["u0", "u1", "u2"], [], []);
  const ids = rows.map((r) => r.newStudentId);
  assert.equal(new Set(ids).size, ids.length, "all ids distinct");
  assert.ok(ids.every((id) => typeof id === "string" && id.length > 0), "all ids present");
});

// --- foldWritingStudent keeps the no-`created` arity (from #218) ---

test("foldWritingStudent folds with the no-`created` arity", () => {
  let ws = { activeClassId: C, classes: [], lessons: [], resources: [], customStandards: [], groups: [], students: [stu("s1", "Ana")], assessments: [writingAssessment()] };
  ws = foldWritingStudent(ws, "a", { studentId: "s1", pageUploadIds: ["p1"] }, scored("s1"), reconcileEvidence);
  const a = ws.assessments.find((x) => x.id === "a");
  assert.ok(writingRowSaved(a, "s1", ["p1"]), "the student's pages and scores folded in");
  assert.equal(ws.students.length, 1, "no student was added or dropped");
});

test("foldWritingStudent never re-adds a student missing from ws.students (deletion sticks)", () => {
  let ws = { activeClassId: C, classes: [], lessons: [], resources: [], customStandards: [], groups: [], students: [stu("s1", "Ana")], assessments: [writingAssessment()] };
  ws = foldWritingStudent(ws, "a", { studentId: "s3", pageUploadIds: ["p3"] }, scored("s3"), reconcileEvidence);
  assert.ok(!ws.students.some((s) => s.id === "s3"), "the deleted student was not re-added");
});

// --- source pins: the component wiring for items 1-4 ---

const SCAN = readFileSync("components/teacher-class-scan.tsx", "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
const GRADE = SCAN.slice(SCAN.indexOf("async function gradeWritingAndSave("), SCAN.indexOf("async function saveAll("));

test("1: a new row takes its newStudentId, with no name comparison anywhere", () => {
  assert.match(GRADE, /studentId = g\.newStudentId/);
  // The name matcher is gone -- a new student is never found by name again.
  assert.doesNotMatch(GRADE, /savedWritingStudentId/, "the name-based matcher is not used");
  assert.doesNotMatch(SCAN, /savedWritingStudentId/, "and is not imported");
  // The new student is created WITH that id, not a fresh crypto id.
  assert.match(GRADE, /id: studentId,\s*classId: classroom\.id/);
});

test("2 (SF2): a row removed mid-run has its pages counted as covered, not kept", () => {
  assert.match(GRADE, /const removedKeys = new Set<string>\(\)/);
  // The leftover-pages predicate treats a removed row's key as covered.
  assert.match(GRADE, /removedKeys\.has\(g\.key\) \|\|\s*\(!!g\.studentId && writingRowSaved\(/);
});

test("3 (SF3): the roster is re-checked AFTER the scoring call, before folding", () => {
  // stillOnRoster is consulted twice: once before scoring, once after analyze
  // returns and before the fold. Both paths count the row as removed.
  const checks = [...GRADE.matchAll(/if \(!stillOnRoster\(\)\) \{\s*removed\+\+;\s*removedKeys\.add\(row\.key\);\s*continue;/g)];
  assert.equal(checks.length, 2, "a removed-row check both before and after the scoring call");
  // The post-scoring check sits after the analyze call.
  const analyze = GRADE.indexOf("analyzeRequest(");
  const secondCheck = GRADE.indexOf("if (!stillOnRoster())", GRADE.indexOf("if (!stillOnRoster())") + 1);
  assert.ok(analyze > -1 && secondCheck > analyze, "the second check is after the scoring call");
});

test("4 (SF5): '(N new)' counts rows whose id is their newStudentId, across passes", () => {
  // Not created.length -- a student created on an earlier pass is already in the
  // saved roster on a resume, so created would miss it. A row is new when its
  // final id equals its newStudentId and that id survived to the saved roster.
  assert.match(GRADE, /const newSaved = kept\.filter\(\(g\) => \{\s*const id = g\.studentId \|\| g\.newStudentId;\s*return id === g\.newStudentId && savedStudentIds\.has\(id\) && !removedKeys\.has\(g\.key\);/);
  assert.match(GRADE, /newSaved \? " \(" \+ newSaved \+ " new\)"/);
  assert.doesNotMatch(GRADE, /created\.filter\(\(s\) => savedStudentIds\.has\(s\.id\)\)\.length/, "the created-only count is gone");
  // The removed students still get one plain message.
  assert.match(GRADE, /removed > 0/);
  assert.match(GRADE, /removed during scanning, so their pages weren’t scored/);
});
