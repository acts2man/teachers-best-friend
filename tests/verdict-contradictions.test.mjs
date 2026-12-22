// Two contradictions the real AI made in the live accuracy run (22 Dec 2026):
// a wrong answer copied correctly but called a match under another final answer,
// and a right value called not matching.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
function bundle(entry) {
  const r = buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const F = bundle("lib/teacher-workflow.ts");
const { READ_NOTES, studentObservation } = bundle("lib/read-notes.ts");
const read = (key, verdict, answer, finalAnswer, text = "Answer it.") =>
  F.normalizeRecognizedResponses({ questions: [{ id: "q", text, answer: key, points: 1 }] }, "s", [
    { questionId: "q", verdict, answer, finalAnswer, suggestedErrorType: "Conceptual Gap" },
  ])[0];

test("a match whose written answer is another value goes to the teacher", () => {
  for (const [key, written, final] of [["2x + 7", "4x + 7", "2x+7"], ["85", "58", "85"], ["2x + 7", "12x + 7", "2x + 7"], ["27", "−27", "27"], ["5/4", "4/5", "5/4"], ["2x + 7", "y = 4x + 7", "2x+7"], ["B", "C", "B"], ["2,000", "3,000", "2000"], ["0.42", "4.2", "0.42"]]) {
    const r = read(key, "match", written, final);
    assert.equal(r.correct, false, written);
    assert.equal(r.confidence, 0, written);
    assert.equal(r.match, undefined, written);
    assert.equal(r.misconception, READ_NOTES.misread, written);
  }
});

test("a right match stays right when the page shows more than the answer", () => {
  for (const [key, written, final] of [
    ["85", "47 + 38 85", "85"], ["27", "3 x 12 36 - 9 27", "27"], ["27", "36 27", "27"], ["27", "27 pencils", "27"], ["5/4", "3/4 + 2/4 5/4", "5/4"], ["5/4", "5/4 or 1 1/4", "5/4"],
    ["2x+7", "3x - x 5+2 2x+7", "2x+7"], ["2x+7", "7+2x", "2x+7"], ["1/2", "2/4", "1/2"], ["2 hours", "120 minutes", "2"], ["60 inches", "5 ft", "60"], ["−5", "- 5", "-5"], ["1.25", "$1.25", "1.25"],
    ["85", "47 + 38 = 85", "85"], ["2,000", "2 000", "2000"], ["B", "B", "B"], ["0.5", "0.45 0.5", "0.5"],
    ["2x + 7", "5x - 3x + 7 2x + 7", "2x+7"], ["5/4", "3/4 + 2/4 1 1/4", "5/4"], ["x^5", "x² · x³ x⁵", "x^5"], ["0.6", "3/5 .60", "0.6"], ["1/3", "0.33", "1/3"], ["$0.25", "25¢", "0.25"],
  ])
    assert.equal(read(key, "match", written, final).correct, true, written);
});

test("a right value called not matching keeps its verdict, with no mistake suggested", () => {
  for (const [key, written] of [["5/4", "1.25"], ["5/4", "1 1/4"], ["0.5", "1/2"], ["85", "85"]]) {
    const r = read(key, "other", written, written);
    assert.deepEqual([r.correct, r.match, r.confidence, r.misconception, r.suggestedErrorType], [false, undefined, 100, "", undefined], written);
  }
  for (const [key, written, final] of [
    ["12 cm³", "12 m³", "12"], ["12", "12 m³", "13"], ["5/4", "3/8", "3/8"], ["85", "58", "85"], ["2; -3", "-3; 2", "-3; 2"], ["100", "10^2", "10^2"],
    ["The theme is friendship", "The theme is greed", "The theme is greed"], ["friend", "freind", "freind"], ["was", "saw", "saw"], ["3, 5, 8", "8, 5, 3", "8, 5, 3"], ["3,5,8", "8,5,3", "8,5,3"], ["12", "12 inches", "12"], ["25", "25%", "25%"], ["5", "x > 5", "5"], ["7 R 2", "2 R 7", "2 R 7"],
  ]) {
    const r = read(key, "other", written, final);
    assert.deepEqual([r.correct, r.confidence, r.misconception, r.suggestedErrorType], [false, 100, "", "Conceptual Gap"], written);
  }
});

test("the new note is the app's, not something seen in the student's thinking", () => {
  assert.equal(studentObservation(READ_NOTES.misread), "");
});

test("a student report leaves out the app's own notes and keeps a real observation", () => {
  const q = { id: "q", number: 1, text: "Add.", answer: "85", standard: "4.NBT.B.4", points: 1 };
  const w = (misconception) => [
    { id: "a", title: "Quiz", questions: [q], responses: [{ id: "r", studentId: "s", questionId: "q", answer: "85", correct: true, match: 100, verified: true, misconception }] },
    { id: "s", name: "Student A" },
  ];
  assert.doesNotMatch(F.studentReport(...w(READ_NOTES.misread)), /Observation/);
  assert.match(F.studentReport(...w("Forgot to regroup.")), /Observation: Forgot to regroup\./);
});
