// "Remove from this class" deletes the removed class's photos (found while
// fixing class delete, #146 / PR 228). A class scan, the one-student scan and
// the writing upload list each student's pages in BOTH `studentUploadIds` and
// the test's `uploadIds`. removeFromClass used to unlink them from the first
// only, so `uploadsNoLongerUsed` saw them still named by the test and deleted
// nothing. Proven when, on a test shared by two classes and laid out the way
// a class scan saves it, removing one class:
//   - returns exactly that class's students' pages for deletion;
//   - unlinks them from `uploadIds` and `studentUploadIds`;
//   - never returns the blank test, the answer key, or any page of the class
//     that keeps the test, including a page both classes share (one upload
//     per content hash) and a page an answer crop still points at.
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
const ev = (id, assessmentId) => ({ id, standard: "7.RP.1", score: 100, date: "2026-11-01", source: "T", assessmentId });

// Class A (a1, a2) and Class B (b1, b2) share test t1, made in A. The class
// scan saved every student's pages into uploadIds as well as studentUploadIds.
const ws = () => ({
  classes: [{ id: "A", name: "Class A" }, { id: "B", name: "Class B" }],
  students: [
    { id: "a1", classId: "A", name: "Student One", color: "#000", evidence: [ev("e1", "t1")], notes: "" },
    { id: "a2", classId: "A", name: "Student Two", color: "#000", evidence: [ev("e2", "t1")], notes: "" },
    { id: "b1", classId: "B", name: "Student Three", color: "#000", evidence: [ev("e3", "t1")], notes: "" },
    { id: "b2", classId: "B", name: "Student Four", color: "#000", evidence: [ev("e4", "t1")], notes: "" },
  ],
  assessments: [{
    id: "t1", classId: "A", classIds: ["B"], title: "T", subject: "Math", grade: 7, framework: "Common Core", createdAt: "", status: "Ready",
    questions: [{ id: "q1" }], source: "ai", targetStandards: [],
    uploadIds: ["blank", "pa1", "pa1b", "pa2", "pb1", "pb2", "shared", "cropB"],
    assignmentUploadIds: ["blank"],
    answerKeyUploadIds: ["key"],
    responses: [
      resp("r1", "a1"), resp("r2", "a2"),
      resp("r3", "b1"), resp("r4", "b2", { answerRegion: { uploadId: "cropB", x: 0, y: 0, w: 1, h: 1 } }),
    ],
    // "shared": the same bytes scanned for a2 and b1 are one upload.
    // "cropB": a page b2's answer crop still points at, listed for a2.
    studentUploadIds: { a1: ["pa1", "pa1b"], a2: ["pa2", "shared", "cropB"], b1: ["pb1", "shared"], b2: ["pb2"] },
    studentOrder: ["a1", "a2", "b1", "b2"],
  }],
  lessons: [], groups: [], resources: [], activeClassId: "A", settings: {},
});

test("removing class A from a class-scanned shared test deletes A's pages and only A's", () => {
  const out = C.removeFromClass(ws(), "t1", "A");
  assert.ok(out);
  assert.deepEqual([...out.uploadIds].sort(), ["pa1", "pa1b", "pa2"], "A's own pages are deleted");
  const t = out.workspace.assessments[0];
  assert.deepEqual([...t.uploadIds].sort(), ["blank", "cropB", "pb1", "pb2", "shared"], "A's pages are unlinked from uploadIds; the shared page stays for b1 and the crop page for b2's answer");
  assert.deepEqual(t.studentUploadIds, { b1: ["pb1", "shared"], b2: ["pb2"] });
  assert.deepEqual(t.answerKeyUploadIds, ["key"]);
  assert.deepEqual(t.assignmentUploadIds, ["blank"]);
  assert.equal(t.classId, "B");
  assert.deepEqual(t.responses.map((r) => r.id), ["r3", "r4"]);
});

test("removing class B deletes B's pages, keeps A's, the key, the blank test and a page A's student shares", () => {
  const out = C.removeFromClass(ws(), "t1", "B");
  assert.deepEqual([...out.uploadIds].sort(), ["pb1", "pb2"]);
  const t = out.workspace.assessments[0];
  assert.deepEqual([...t.uploadIds].sort(), ["blank", "cropB", "pa1", "pa1b", "pa2", "shared"]);
  assert.deepEqual(t.studentUploadIds, { a1: ["pa1", "pa1b"], a2: ["pa2", "shared", "cropB"] });
  // cropB leaves with b2's answer, but a2 still lists it, so it is kept.
  assert.ok(!out.uploadIds.includes("cropB"));
});

test("every page returned for deletion belonged to the removed class and nothing left names it", () => {
  for (const cls of ["A", "B"]) {
    const w = ws();
    const leaving = new Set(w.students.filter((s) => s.classId === cls).map((s) => s.id));
    const theirs = new Set(Object.entries(w.assessments[0].studentUploadIds).filter(([id]) => leaving.has(id)).flatMap(([, l]) => l));
    const out = C.removeFromClass(w, "t1", cls);
    assert.ok(out.uploadIds.length > 0, cls + ": something is deleted");
    for (const id of out.uploadIds) assert.ok(theirs.has(id), cls + ": " + id + " was not the removed class's page");
    assert.deepEqual(C.uploadsNoLongerUsed(out.workspace, out.uploadIds), [...out.uploadIds], cls + ": nothing left in the workspace names a deleted page");
  }
});

test("a page whose bytes match the blank test, the key or a remaining answer's crop is never unlinked or deleted", () => {
  const w = ws();
  const t = w.assessments[0];
  // Identical files are one upload: a1 "scanned" the blank and the key, and
  // a2's page is the one b2's answer crop points at.
  t.uploadIds = ["blank", "key", "pa1", "cropB", "pb1", "pb2", "shared", "pa2"];
  t.studentUploadIds = { a1: ["pa1", "blank", "key"], a2: ["pa2", "cropB"], b1: ["pb1", "shared"], b2: ["pb2"] };
  const out = C.removeFromClass(w, "t1", "A");
  assert.deepEqual([...out.uploadIds].sort(), ["pa1", "pa2"]);
  const left = out.workspace.assessments[0].uploadIds;
  for (const id of ["blank", "key", "cropB", "pb1", "pb2", "shared"]) assert.ok(left.includes(id), id + " stays linked");
});

test("a test made before assignmentUploadIds existed unlinks and deletes nothing (its blank pages can't be told apart)", () => {
  const w = ws();
  const t = w.assessments[0];
  delete t.assignmentUploadIds;
  t.studentUploadIds.a1 = ["pa1", "blank"];
  const out = C.removeFromClass(w, "t1", "A");
  assert.deepEqual(out.uploadIds, [], "the old behaviour: nothing deleted, never the blank test");
  assert.ok(out.workspace.assessments[0].uploadIds.includes("blank"));
  assert.deepEqual(out.workspace.assessments[0].studentUploadIds, { b1: ["pb1", "shared"], b2: ["pb2"] }, "the students' answers and page lists still go");
});

test("a test with no student pages listed in uploadIds still deletes the removed class's pages", () => {
  const w = ws();
  w.assessments[0].uploadIds = ["blank"];
  const out = C.removeFromClass(w, "t1", "A");
  assert.deepEqual([...out.uploadIds].sort(), ["pa1", "pa1b", "pa2"]);
  assert.deepEqual(out.workspace.assessments[0].uploadIds, ["blank"]);
});

// Review of #235: the database hands a test with no assignment pages back as
// assignmentUploadIds: [] (get_workspace_json coalesces it), never undefined.
// The guard above checked `=== undefined` only, so on real data it never
// fired, and a removed student's page with the blank test's bytes deleted
// the blank test.
test("an old test as the database returns it (assignmentUploadIds: []) never deletes its blank test", () => {
  const w = ws();
  const t = w.assessments[0];
  t.assignmentUploadIds = [];
  t.studentUploadIds.a1 = ["pa1", "blank"];
  const out = C.removeFromClass(w, "t1", "A");
  assert.deepEqual(out.uploadIds, [], "nothing deleted, never the blank test");
  assert.ok(out.workspace.assessments[0].uploadIds.includes("blank"));
});

test("a shared writing test made after 15 Oct (assignmentUploadIds: []) deletes the removed class's essays (second review of #235)", () => {
  const w = ws();
  const t = w.assessments[0];
  Object.assign(t, { subject: "ELA", elaArea: "writing", createdAt: "2026-11-26T09:00:00.000Z", assignmentUploadIds: [], answerKeyUploadIds: [] });
  t.uploadIds = t.uploadIds.filter((u) => u !== "blank");
  const out = C.removeFromClass(w, "t1", "A");
  assert.deepEqual([...out.uploadIds].sort(), ["pa1", "pa1b", "pa2"]);
});
