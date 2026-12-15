// Correcting a student's name (found in the 14 Dec teacher-flow bug hunt).
// There was no way to fix a typo on the roster or a misread name from a
// scanned stack short of deleting the student, which took every grade and page
// with them. Proven when renameStudent:
//   - changes only that student's name (tidied: spaces collapsed, trimmed,
//     at most MAX_STUDENT_NAME characters), leaving answers, pages, evidence,
//     groups and every other student untouched;
//   - refuses an empty name;
//   - refuses a name another student in the SAME class already has, case,
//     spacing and punctuation ignored (a class scan could not tell them apart),
//     but allows one a student in another class has;
//   - refuses a student who is gone.
// Placeholder names only (R8).
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const r = buildSync({ entryPoints: ["lib/teacher-classes.ts"], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: process.cwd() });
const m = { exports: {} };
new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
const { renameStudent, MAX_STUDENT_NAME } = m.exports;

const ws = () => ({
  classes: [{ id: "A" }, { id: "B" }],
  students: [
    { id: "s1", classId: "A", name: "Studnet One", color: "#000", evidence: [{ id: "e1" }], notes: "n" },
    { id: "s2", classId: "A", name: "Student Two", color: "#000", evidence: [], notes: "" },
    { id: "s3", classId: "B", name: "Student Three", color: "#000", evidence: [], notes: "" },
  ],
  assessments: [{ id: "t1", responses: [{ id: "r1", studentId: "s1" }], studentUploadIds: { s1: ["p1"] }, uploadIds: ["p1"] }],
  groups: [{ id: "g1", classId: "A", studentIds: ["s1"] }],
  lessons: [], resources: [], settings: {},
});

test("changes only that student's name", () => {
  const before = ws();
  const out = renameStudent(before, "s1", "  Student   One ");
  assert.equal(out.error, undefined);
  assert.deepEqual(out.workspace.students[0], { ...before.students[0], name: "Student One" });
  assert.deepEqual(out.workspace.students.slice(1), before.students.slice(1));
  assert.deepEqual(out.workspace.assessments, before.assessments);
  assert.deepEqual(out.workspace.groups, before.groups);
});

test("caps the length like Add students", () => {
  const out = renameStudent(ws(), "s1", "x".repeat(200));
  assert.equal(out.workspace.students[0].name.length, MAX_STUDENT_NAME);
});

test("refuses an empty name", () => {
  assert.match(renameStudent(ws(), "s1", "   ").error, /Type the student’s name/);
});

test("refuses a name a classmate has, case, spacing and punctuation ignored", () => {
  for (const clash of ["Student Two", "student two", "Student  Two.", " STUDENT TWO "]) {
    const out = renameStudent(ws(), "s1", clash);
    assert.equal(out.workspace, undefined, clash);
    assert.match(out.error, /Student Two is already in this class/, clash);
  }
});

test("allows a name a student in another class has, and the student's own name", () => {
  assert.equal(renameStudent(ws(), "s1", "Student Three").error, undefined);
  assert.equal(renameStudent(ws(), "s2", "student two").error, undefined);
});

test("refuses a student who is gone", () => {
  assert.match(renameStudent(ws(), "nobody", "X").error, /no longer on the roster/);
});
