// Deleting a student deletes their scanned pages, as the delete dialog
// promises ("Their graded answers, evidence records, and scanned pages go
// with them"). A class scan, the one-student scan and the writing upload list
// each student's pages in BOTH `studentUploadIds` and the test's `uploadIds`.
// removeStudent used to unlink them from the first only, so the test kept
// naming them, `uploadsNoLongerUsed` returned nothing, and the screen never
// asked storage to delete anything (the under-delete #228/#229 fixed for
// classes). Proven when removing one student:
//   - returns exactly that student's pages for deletion;
//   - unlinks them from `uploadIds`, `studentUploadIds` and `studentOrder`;
//   - never returns the blank test, the answer key, another student's page
//     (including one with the same bytes) or a page a remaining answer's crop
//     points at;
//   - on a test from before assignmentUploadIds existed, unlinks and deletes
//     nothing from `uploadIds` (its blank cannot be told apart).
// Placeholder names only (R8).
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
function bundle(entry) {
  const r = buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  return m.exports;
}
const C = bundle("lib/teacher-classes.ts");

const resp = (id, studentId, extra = {}) => ({ id, studentId, questionId: "q1", answer: "4", correct: true, match: 100, misconception: "", confidence: 90, verified: true, ...extra });

const ws = ({ legacy = false } = {}) => ({
  classes: [{ id: "A", name: "Class A" }],
  students: [
    { id: "s1", classId: "A", name: "Student One", color: "#000", evidence: [], notes: "" },
    { id: "s2", classId: "A", name: "Student Two", color: "#000", evidence: [], notes: "" },
    { id: "s3", classId: "A", name: "Student Three", color: "#000", evidence: [], notes: "" },
  ],
  assessments: [{
    id: "t1", classId: "A", title: "T", subject: "Math", grade: 7, framework: "Common Core", createdAt: "", status: "Ready",
    questions: [{ id: "q1" }], source: "ai", targetStandards: [],
    uploadIds: ["blank", "p1a", "p1b", "shared", "crop3", "p2", "p3"],
    ...(legacy ? {} : { assignmentUploadIds: ["blank"] }),
    answerKeyUploadIds: ["key"],
    responses: [resp("r1", "s1"), resp("r2", "s2"), resp("r3", "s3", { answerRegion: { uploadId: "crop3", x: 0, y: 0, width: 1, height: 1 } })],
    // "shared": the same bytes scanned for s1 and s2 are one upload.
    // "crop3": listed for s1, but s3's answer crop points at it.
    studentUploadIds: { s1: ["p1a", "p1b", "shared", "crop3"], s2: ["p2", "shared"], s3: ["p3"] },
    studentOrder: ["s1", "s2", "s3"],
  }],
  lessons: [], groups: [{ id: "g1", classId: "A", name: "G", standard: "x", studentIds: ["s1", "s2"] }], resources: [], activeClassId: "A", settings: {},
});

test("deleting a student returns exactly their own pages for deletion", () => {
  const out = C.removeStudentAndPages(ws(), "s1");
  assert.deepEqual(out.uploadIds.sort(), ["p1a", "p1b"]);
});

test("their pages are unlinked from the test, and everything else stays", () => {
  const { workspace } = C.removeStudentAndPages(ws(), "s1");
  const a = workspace.assessments[0];
  assert.deepEqual(a.uploadIds, ["blank", "shared", "crop3", "p2", "p3"]);
  assert.deepEqual(Object.keys(a.studentUploadIds), ["s2", "s3"]);
  assert.deepEqual(a.studentOrder, ["s2", "s3"]);
  assert.deepEqual(a.responses.map((r) => r.studentId), ["s2", "s3"]);
  assert.deepEqual(a.answerKeyUploadIds, ["key"]);
  assert.deepEqual(workspace.students.map((s) => s.id), ["s2", "s3"]);
  assert.deepEqual(workspace.groups[0].studentIds, ["s2"]);
});

test("removeStudent still returns the workspace alone, now with the pages unlinked", () => {
  const next = C.removeStudent(ws(), "s1");
  assert.ok(!next.assessments[0].uploadIds.includes("p1a"));
  assert.deepEqual(C.uploadsNoLongerUsed(next, ["p1a", "p1b"]).sort(), ["p1a", "p1b"]);
});

test("a test from before assignmentUploadIds: nothing unlinked from uploadIds, nothing deleted", () => {
  const before = ws({ legacy: true });
  const out = C.removeStudentAndPages(before, "s1");
  assert.deepEqual(out.workspace.assessments[0].uploadIds, before.assessments[0].uploadIds);
  assert.deepEqual(out.uploadIds, []);
  assert.deepEqual(out.workspace.assessments[0].responses.map((r) => r.studentId), ["s2", "s3"]);
});

test("a page another test still uses is not deleted", () => {
  const w = ws();
  w.assessments.push({ ...w.assessments[0], id: "t2", uploadIds: ["p1b"], studentUploadIds: {}, responses: [], studentOrder: [] });
  const out = C.removeStudentAndPages(w, "s1");
  assert.deepEqual(out.uploadIds, ["p1a"]);
});

test("deleting a student who does not exist changes nothing and deletes nothing", () => {
  const before = ws();
  const out = C.removeStudentAndPages(before, "nobody");
  assert.deepEqual(out.workspace.assessments, before.assessments);
  assert.deepEqual(out.uploadIds, []);
});

// Review of #235: the database hands a test with no assignment pages back as
// assignmentUploadIds: [] (get_workspace_json coalesces it), never undefined,
// so the old-test guard must treat empty as absent -- or a student page with
// the blank test's bytes (one upload) deletes the blank test.
test("an old test as the database returns it (assignmentUploadIds: []) never deletes its blank test", () => {
  const w = ws();
  const a = w.assessments[0];
  a.assignmentUploadIds = [];
  a.studentUploadIds.s1 = ["blank", "p1a"];
  const out = C.removeStudentAndPages(w, "s1");
  assert.deepEqual(out.uploadIds, []);
  assert.ok(out.workspace.assessments[0].uploadIds.includes("blank"));
  assert.ok(out.workspace.assessments[0].uploadIds.includes("p1a"), "waits for the retention purge");
});

// Second review of #235: `!assignmentUploadIds?.length` alone made every
// writing test "old" (a writing test never has assignment pages), so deleting
// a student deleted none of their essay photos. Only a test made before
// assignment pages were recorded (15 Oct 2026) can hide its blank in uploadIds.
const writing = (createdAt) => {
  const w = ws();
  const a = w.assessments[0];
  Object.assign(a, { subject: "ELA", elaArea: "writing", rubric: [{ id: "t1" }], createdAt, assignmentUploadIds: [], answerKeyUploadIds: [] });
  a.uploadIds = ["p1a", "p1b", "shared", "crop3", "p2", "p3"];
  return w;
};
test("a writing test made after 15 Oct, as the database returns it: the student's essay pages are deleted", () => {
  const out = C.removeStudentAndPages(writing("2026-11-26T09:00:00.000Z"), "s1");
  assert.deepEqual(out.uploadIds.sort(), ["p1a", "p1b"]);
  assert.deepEqual(out.workspace.assessments[0].uploadIds, ["shared", "crop3", "p2", "p3"]);
});
test("a writing test made before 15 Oct is treated as old: nothing unlinked, nothing deleted", () => {
  const out = C.removeStudentAndPages(writing("2026-10-01T09:00:00.000Z"), "s1");
  assert.deepEqual(out.uploadIds, []);
});
test("blankMayHideInUploadIds: assignment pages, date, and a missing date", () => {
  assert.equal(C.blankMayHideInUploadIds({ assignmentUploadIds: ["b"], createdAt: "" }), false);
  assert.equal(C.blankMayHideInUploadIds({ assignmentUploadIds: [], createdAt: "2026-10-15T00:00:00.000Z" }), false);
  assert.equal(C.blankMayHideInUploadIds({ assignmentUploadIds: [], createdAt: "2026-10-14T23:59:59.000Z" }), true);
  assert.equal(C.blankMayHideInUploadIds({ assignmentUploadIds: undefined, createdAt: undefined }), true);
});
