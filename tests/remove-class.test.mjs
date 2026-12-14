// Removing a class (issue #146). Proven when removeClass, for a class A with a
// student a1 and a class B with a student b1:
//   - a test made in A and shared with B stays, now homed in B, with b1's
//     answers, pages and pile place, the blank test and the key; only a1's
//     answers, pages (studentUploadIds AND uploadIds) and pile place go, and
//     only a1's pages are deleted;
//   - a test made in B and shared with A: the same -- a1's pages are deleted
//     and unlinked, nothing of B's is touched;
//   - a test used only by A goes, and every page it held is deleted: blank
//     test, assignment pages, answer key, students' work;
//   - a page the same bytes also give another test is never deleted;
//   - (independent review of #228) a removed student's page that is also the
//     blank test of an older test, or another student's page, is never
//     deleted; a removed student's work on a test of B's only is cleared; a
//     class id that no longer exists is no home for a test; a deleted test's
//     answer crops are collected;
//   - the class's students, lessons, groups and resources go; another class's
//     lesson pointing at a deleted test is unlinked, not deleted;
//   - the screen deletes exactly what removeClass returns and clears the scan
//     in progress of each test that left with the class.
// Made-up data only (rule R8).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(m, m.exports);
  return m.exports;
}
const { removeClass } = bundle("lib/teacher-classes.ts");

const resp = (id, studentId) => ({ id, studentId, questionId: "q1", answer: "4", correct: true, match: 100, misconception: "", confidence: 90, verified: true });
const ev = (id, assessmentId) => ({ id, standard: "7.RP.1", score: 100, date: "2026-11-01", source: "T", assessmentId });
// A class scan lists each student's pages in uploadIds as well as in
// studentUploadIds (lib/teacher-class-scan.ts), so the fixture does too.
const t = (id, classId, classIds) => ({
  id, classId, classIds, title: id, subject: "Math", grade: 7, framework: "Common Core", createdAt: "", status: "Ready",
  questions: [{ id: "q1" }], source: "ai", targetStandards: [],
  uploadIds: [id + "-blank", id + "-pa", id + "-pb"],
  assignmentUploadIds: [id + "-assign"],
  answerKeyUploadIds: [id + "-key"],
  responses: [resp(id + "-ra", "a1"), resp(id + "-rb", "b1")],
  studentUploadIds: { a1: [id + "-pa"], b1: [id + "-pb"] },
  studentOrder: ["a1", "b1"],
});
const ws = (assessments) => ({
  classes: [{ id: "A", name: "Class A" }, { id: "B", name: "Class B" }],
  students: [
    { id: "a1", classId: "A", name: "Student One", color: "#000", evidence: assessments.map((a) => ev("ea-" + a.id, a.id)), notes: "" },
    { id: "b1", classId: "B", name: "Student Two", color: "#000", evidence: assessments.map((a) => ev("eb-" + a.id, a.id)), notes: "" },
  ],
  assessments,
  lessons: [{ id: "lA", classId: "A" }, { id: "lB", classId: "B", assessmentId: "solo" }],
  groups: [{ id: "gA", classId: "A", studentIds: ["a1"] }, { id: "gB", classId: "B", studentIds: ["b1"] }],
  resources: [{ id: "rA", classId: "A", uploadId: "res-a" }, { id: "rB", classId: "B", uploadId: "res-b" }],
  customStandards: [],
  activeClassId: "A",
  settings: {},
});
const sorted = (x) => [...x].sort();
// A test with only one student's work on it.
const only = (a, studentId) => ({
  ...a,
  uploadIds: a.uploadIds.filter((u) => !u.endsWith(studentId === "a1" ? "-pb" : "-pa")),
  responses: a.responses.filter((r) => r.studentId === studentId),
  studentUploadIds: { [studentId]: a.studentUploadIds[studentId] },
  studentOrder: [studentId],
});

test("a test made in A and shared with B: it stays with B, only A's student's pages go", () => {
  const out = removeClass(ws([t("sharedA", "A", ["B"])]), "A");
  assert.deepEqual(sorted(out.uploadIds), ["res-a", "sharedA-pa"]);
  assert.deepEqual(out.deletedAssessmentIds, []);
  const kept = out.workspace.assessments.find((a) => a.id === "sharedA");
  assert.equal(kept.classId, "B");
  assert.deepEqual(kept.classIds, []);
  assert.deepEqual(sorted(kept.uploadIds), ["sharedA-blank", "sharedA-pb"]);
  assert.deepEqual(kept.assignmentUploadIds, ["sharedA-assign"]);
  assert.deepEqual(kept.answerKeyUploadIds, ["sharedA-key"]);
  assert.deepEqual(kept.studentUploadIds, { b1: ["sharedA-pb"] });
  assert.deepEqual(kept.responses.map((r) => r.studentId), ["b1"]);
  assert.deepEqual(kept.studentOrder, ["b1"]);
});

test("a test made in B and shared with A: A's student's pages are deleted and unlinked", () => {
  const out = removeClass(ws([t("sharedB", "B", ["A"])]), "A");
  assert.deepEqual(sorted(out.uploadIds), ["res-a", "sharedB-pa"]);
  const kept = out.workspace.assessments.find((a) => a.id === "sharedB");
  assert.equal(kept.classId, "B");
  assert.deepEqual(kept.classIds, []);
  assert.deepEqual(sorted(kept.uploadIds), ["sharedB-blank", "sharedB-pb"]);
  assert.deepEqual(kept.studentUploadIds, { b1: ["sharedB-pb"] });
  assert.deepEqual(kept.responses.map((r) => r.studentId), ["b1"]);
  assert.deepEqual(kept.studentOrder, ["b1"]);
});

test("a test shared by three classes keeps its other two", () => {
  const w = ws([t("three", "A", ["B", "C"])]);
  w.classes.push({ id: "C", name: "Class C" });
  const kept = removeClass(w, "A").workspace.assessments[0];
  assert.equal(kept.classId, "B");
  assert.deepEqual(kept.classIds, ["C"]);
});

test("a test used only by A goes, with every page it held", () => {
  const out = removeClass(ws([t("solo", "A", [])]), "A");
  assert.deepEqual(out.deletedAssessmentIds, ["solo"]);
  assert.deepEqual(out.workspace.assessments, []);
  assert.deepEqual(sorted(out.uploadIds), ["res-a", "solo-assign", "solo-blank", "solo-key", "solo-pa", "solo-pb"]);
  // B's lesson pointed at it: the lesson stays, unlinked.
  assert.deepEqual(out.workspace.lessons, [{ id: "lB", classId: "B", assessmentId: undefined }]);
  assert.deepEqual(out.workspace.students.find((s) => s.id === "b1").evidence, []);
});

test("all three together, and a page another test still uses is never deleted", () => {
  const solo = t("solo", "A", []);
  const other = only(t("other", "B", []), "b1");
  other.uploadIds.push("solo-key"); // same bytes, one upload
  const out = removeClass(ws([t("sharedA", "A", ["B"]), t("sharedB", "B", ["A"]), solo, other]), "A");
  assert.deepEqual(sorted(out.uploadIds), [
    "res-a", "sharedA-pa", "sharedB-pa", "solo-assign", "solo-blank", "solo-pa", "solo-pb",
  ]);
  for (const id of out.uploadIds) assert.ok(!id.endsWith("-pb") || id.startsWith("solo"), id + ": B's work on a shared test");
  assert.deepEqual(sorted(out.workspace.assessments.map((a) => a.id)), ["other", "sharedA", "sharedB"]);
  assert.deepEqual(out.workspace.assessments.find((a) => a.id === "other"), other, "B's own test untouched");
});

test("independent review: a removed student's page with the same bytes as the blank test never deletes it", () => {
  // An older test keeps its blank pages in uploadIds only (no assignment
  // pages); one upload per content hash means a student's page can be that
  // same id.
  const old = { ...t("old", "A", ["B"]), assignmentUploadIds: undefined, studentUploadIds: { a1: ["old-blank"], b1: ["old-pb"] } };
  const out = removeClass(ws([old]), "A");
  assert.deepEqual(out.uploadIds, ["res-a"]);
  assert.ok(out.workspace.assessments[0].uploadIds.includes("old-blank"), "B's blank test stays");
  // With assignment pages of its own, the blank test is not in uploadIds'
  // role, so a1's page is unlinked and deleted -- unless B's student uses it.
  const shared = { ...t("s", "A", ["B"]), studentUploadIds: { a1: ["s-pa", "s-both"], b1: ["s-pb", "s-both"] } };
  shared.uploadIds.push("s-both");
  const out2 = removeClass(ws([shared]), "A");
  assert.deepEqual(sorted(out2.uploadIds), ["res-a", "s-pa"]);
  assert.ok(out2.workspace.assessments[0].uploadIds.includes("s-both"), "still B's student's page");
});

test("independent review: a removed student's work on a test of B's only is cleared too", () => {
  const out = removeClass(ws([t("bOnly", "B", [])]), "A");
  const kept = out.workspace.assessments[0];
  assert.equal(kept.classId, "B");
  assert.deepEqual(kept.responses.map((r) => r.studentId), ["b1"]);
  assert.deepEqual(kept.studentUploadIds, { b1: ["bOnly-pb"] });
  assert.deepEqual(kept.studentOrder, ["b1"]);
  assert.deepEqual(sorted(out.uploadIds), ["bOnly-pa", "res-a"]);
});

test("independent review: a class id that no longer exists is not a home for the test", () => {
  const out = removeClass(ws([t("ghost", "A", ["Z"])]), "A");
  assert.deepEqual(out.deletedAssessmentIds, ["ghost"]);
  assert.deepEqual(out.workspace.assessments, []);
});

test("a deleted test's answer crops are collected, and a crop another test keeps is not deleted", () => {
  const solo = t("solo", "A", []);
  solo.responses[0] = { ...solo.responses[0], answerRegion: { uploadId: "crop-solo", x: 0, y: 0, width: 1, height: 1 } };
  const keeper = only(t("keep", "B", []), "b1");
  keeper.responses[0] = { ...keeper.responses[0], answerRegion: { uploadId: "solo-key", x: 0, y: 0, width: 1, height: 1 } };
  const out = removeClass(ws([solo, keeper]), "A");
  assert.ok(out.uploadIds.includes("crop-solo"));
  assert.ok(!out.uploadIds.includes("solo-key"), "a crop B still shows");
});

test("the class's students, lessons, groups and resources go; B's stay", () => {
  const out = removeClass(ws([t("sharedA", "A", ["B"])]), "A");
  const w = out.workspace;
  assert.deepEqual(w.classes.map((c) => c.id), ["B"]);
  assert.equal(w.activeClassId, "B");
  assert.deepEqual(w.students.map((s) => s.id), ["b1"]);
  assert.deepEqual(w.students[0].evidence.map((e) => e.id), ["eb-sharedA"], "evidence from a test that stays is kept");
  assert.deepEqual(w.lessons.map((l) => l.id), ["lB"]);
  assert.deepEqual(w.groups.map((g) => g.id), ["gB"]);
  assert.deepEqual(w.resources.map((r) => r.id), ["rB"]);
});

test("removing B (not the active class) keeps A active", () => {
  const out = removeClass(ws([t("sharedA", "A", ["B"])]), "B");
  assert.equal(out.workspace.activeClassId, "A");
  const kept = out.workspace.assessments[0];
  assert.equal(kept.classId, "A");
  assert.deepEqual(out.uploadIds.sort(), ["res-b", "sharedA-pb"]);
});

test("the last class, or one that does not exist, cannot be removed", () => {
  const w = ws([]);
  assert.equal(removeClass(w, "Z"), null);
  assert.equal(removeClass({ ...w, classes: [w.classes[0]] }, "A"), null);
});

test("the screen deletes exactly what removeClass returns", () => {
  const src = readFileSync("components/teacher-classes.tsx", "utf8");
  const fn = src.slice(src.indexOf("async function remove()"), src.indexOf("const classForm"));
  assert.match(fn, /const out = removeClass\(w, removeId\);/);
  assert.match(fn, /for \(const id of out\.deletedAssessmentIds\) await clearClassScanSession\(id\);/);
  assert.match(fn, /await deleteUploads\(out\.uploadIds\)/);
  assert.doesNotMatch(fn, /uploadsNoLongerUsed/, "no second, hand-rolled list of pages");
});

// Second review of #235: a writing test (and any test made since assignment
// pages were recorded, 14 Oct 2026) with no assignment pages has no blank test
// hiding in uploadIds, so a removed class's essays on a shared writing test are
// unlinked and deleted; a test from before then keeps them for the purge.
test("a shared writing test (no assignment pages, made after 15 Oct) deletes the removed class's essays", () => {
  const w = { ...t("essay", "B", ["A"]), subject: "ELA", elaArea: "writing", createdAt: "2026-11-20T10:00:00.000Z", assignmentUploadIds: [], uploadIds: ["essay-pa", "essay-pb"] };
  const out = removeClass(ws([w]), "A");
  assert.deepEqual(sorted(out.uploadIds).filter((u) => u.startsWith("essay")), ["essay-pa"]);
  assert.deepEqual(out.workspace.assessments[0].uploadIds, ["essay-pb"]);
});
test("a shared test from before 15 Oct with no assignment pages keeps the removed class's pages for the purge", () => {
  const old = { ...t("old", "B", ["A"]), createdAt: "2026-10-01T10:00:00.000Z", assignmentUploadIds: [] };
  const out = removeClass(ws([old]), "A");
  assert.deepEqual(out.uploadIds.filter((u) => u.startsWith("old")), []);
  assert.ok(out.workspace.assessments[0].uploadIds.includes("old-pa"));
});
