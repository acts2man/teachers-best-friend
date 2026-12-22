// A teacher can rename a student after a typo in the roster (found 14 Dec
// 2026: there was no way to at all; the only fix was Remove from roster, which
// deletes the student's grades and pages). Proven when renameStudent:
//   - changes only that student's name, keeping the id every grade, page,
//     evidence row and group points at;
//   - trims and collapses spaces, and caps the length the way adding does;
//   - refuses a blank name and a name another student in the SAME class has
//     (compared like the roster review: case, periods, apostrophes), since the
//     name is what a scanned page is matched against;
//   - allows the same name in a different class, and a change of case only;
// and the student page offers it (Rename) and saves through renameStudent.
// Placeholder names only (R8).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
function bundle(entry) {
  const r = buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  return m.exports;
}
const C = bundle("lib/teacher-classes.ts");

const student = (id, classId, name) => ({ id, classId, name, color: "#fff", evidence: [{ id: "e-" + id, standard: "S", score: 90, date: "2026-11-01", source: "T" }], notes: "" });
const ws = () => ({
  classes: [{ id: "A" }, { id: "B" }],
  students: [student("s1", "A", "Studnet One"), student("s2", "A", "Student Two"), student("s3", "B", "Student Three")],
  assessments: [{ id: "t1", responses: [{ id: "r1", studentId: "s1" }], studentUploadIds: { s1: ["u1"] } }],
  groups: [{ id: "g1", studentIds: ["s1", "s2"] }],
});

test("renames only that student and keeps the id everything points at", () => {
  const w = ws();
  const r = C.renameStudent(w, "s1", "  Student   One ");
  assert.equal(r.ok, true);
  assert.equal(r.name, "Student One");
  const s1 = r.workspace.students.find((s) => s.id === "s1");
  assert.equal(s1.name, "Student One");
  assert.deepEqual(s1.evidence, w.students[0].evidence);
  assert.deepEqual(r.workspace.students.slice(1), w.students.slice(1));
  assert.equal(r.workspace.assessments, w.assessments);
  assert.equal(r.workspace.groups, w.groups);
  assert.equal(w.students[0].name, "Studnet One", "pure: the input is untouched");
});

test("caps the length like adding a student does", () => {
  const r = C.renameStudent(ws(), "s1", "x".repeat(200));
  assert.equal(r.ok, true);
  assert.equal(r.name.length, C.STUDENT_NAME_MAX);
  // students_display_label_check: 1 to 60. At 80, a 61-character name failed the save.
  assert.equal(C.STUDENT_NAME_MAX, 60);
});

test("refuses a blank name", () => {
  for (const name of ["", "   "]) {
    const r = C.renameStudent(ws(), "s1", name);
    assert.equal(r.ok, false);
    assert.match(r.error, /name/i);
  }
});

test("refuses a name another student in the same class already has", () => {
  for (const name of ["Student Two", "student two", "Student Two.", "  STUDENT   TWO "]) {
    const r = C.renameStudent(ws(), "s1", name);
    assert.equal(r.ok, false, name);
    assert.match(r.error, /Student Two is already in this class/);
  }
});

test("allows a name used in another class, and a change of case only", () => {
  assert.equal(C.renameStudent(ws(), "s1", "Student Three").ok, true);
  const r = C.renameStudent(ws(), "s2", "STUDENT TWO");
  assert.equal(r.ok, true);
  assert.equal(r.name, "STUDENT TWO");
});

test("a student no longer on the roster is refused, not added", () => {
  const r = C.renameStudent(ws(), "gone", "Anyone");
  assert.equal(r.ok, false);
});

test("the student page offers Rename and saves through renameStudent", () => {
  const src = readFileSync("components/teacher-insights.tsx", "utf8");
  assert.match(src, /renameStudent\(w, renaming\.id, renaming\.name\)/);
  assert.match(src, /open=\{renaming\?\.id === student\.id\}/, "the box belongs to the student it opened on");
  assert.match(src, /title="Rename student"/);
  assert.match(src, />\s*Rename\s*</);
});
