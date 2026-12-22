// Troy, 22 Dec 2026 (GRADE-13): 100% is only for full marks. 299 of 300 points
// used to show as 100% on the review screen, the gradebook file, the report and
// the standards evidence. Every other percentage rounds as before.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "../scripts/grading-benchmark/run.mjs";
const L = load("lib/mastery-levels.ts");
const W = load("lib/teacher-workflow.ts");

test("nothing below full marks rounds to 100, and full marks are 100", () => {
  for (const p of [99.5, 99.67, 99.9, 99.999, (299 / 300) * 100]) assert.equal(L.masteryPercent(p), 99, String(p));
  // Full marks that arithmetic left a hair short are still full marks.
  for (const p of [100, 100 - 1e-12, (0.1 + 0.2) / 0.3 * 100]) assert.equal(L.masteryPercent(p), 100, String(p));
  for (const [p, want] of [[99.4, 99], [98.5, 99], [89.5, 90], [59.5, 60], [59.4, 59], [0.4, 0], [0, 0]]) assert.equal(L.masteryPercent(p), want, String(p));
  assert.equal(L.masteryLevel(99.7).level, "Exceeding");
});

const test300 = (match) => {
  const questions = [{ id: "q1", number: 1, text: "", answer: "a", points: 298 }, { id: "q2", number: 2, text: "", answer: "b", points: 2 }];
  const r = (questionId, m) => ({ id: questionId, studentId: "s", questionId, answer: "a", finalAnswer: "a", match: m, correct: m === 100, verified: true, confidence: 100 });
  return { id: "a", title: "T", questions, pointsPossible: 300, answerKeyVerified: true, responses: [r("q1", 100), r("q2", match)] };
};
test("299 of 300 is 99% with its 299 points kept, on screen and in the gradebook file", () => {
  const near = W.studentReview(test300(50), "s");
  assert.deepEqual([near.score, near.pointsEarned], [99, 299]);
  const full = W.studentReview(test300(100), "s");
  assert.deepEqual([full.score, full.pointsEarned], [100, 300]);
  const line = W.gradebookCsv(test300(50), [{ id: "s", name: "Student A" }]).split("\n")[1];
  assert.match(line, /299"?,"?99"?,/);
});

test("credit just under a question's full points is not stored as full credit", () => {
  const a = W.applyGroupScore(test300(0), ["q1"], (297.5 / 298) * 100);
  const [q1] = a.responses;
  assert.equal(q1.match, 99);
  assert.equal(q1.correct, false);
  assert.equal(W.applyGroupScore(test300(0), ["q1"], 100).responses[0].correct, true);
});

test("points of part credit just under full read back as less than full", () => {
  const a = W.applyGroupScore(test300(0), ["q1"], (297.5 / 298) * 100);
  assert.ok(W.pointsEarned(a, a.responses[0]) < 298);
});

// The history a teacher sees: made-up class work, one answer short of full marks.
const D = load("lib/teacher-data.ts");
const R = load("lib/rubric-evidence.ts");
const CODE = "4.NF.A.1";
const history = (n, short, extra = {}) => {
  const questions = Array.from({ length: n }, (_, i) => ({ id: "q" + i, number: i + 1, text: "", answer: "1", standard: CODE, dok: 2, verified: true }));
  const responses = questions.map((q, i) => ({ id: "r" + i, studentId: "s", questionId: q.id, answer: "1", finalAnswer: "1", match: i ? 100 : short, correct: !!i || short === 100, verified: true, confidence: 100, misconception: "" }));
  const a = { id: "t", classId: "c", classIds: [], title: "T", grade: 4, subject: "Math", framework: "CCSS", answerKeyVerified: true, uploadIds: [], targetStandards: [CODE], createdAt: "2026-09-08T15:00:00.000Z", dateGiven: "2026-09-10", status: "Ready", questions, responses, ...extra };
  const [s] = D.reconcileEvidence([{ id: "s", classId: "c", name: "Learner", evidence: [], notes: "", color: "#000" }], a);
  return { a, s };
};
test("the stored record and the progress line are 99 for 199 of 200, and 100 for all of them", () => {
  for (const [short, want] of [[0, 99], [100, 100]]) {
    const { a, s } = history(200, short);
    assert.equal(s.evidence[0].score, want);
    assert.equal(W.progressOverTime(s, [a])[0].score, want);
  }
});
test("a Standards-Based average that is not a full 4 is never 100%", () => {
  for (const [short, want] of [[75, 99], [100, 100]]) {
    const { a, s } = history(20, short, { gradingMode: "sbg" });
    assert.equal(W.progressOverTime(s, [a])[0].score, want);
    assert.equal(D.mastery(s, CODE, [a]), want);
  }
  assert.equal(R.rubricPercent(4), 100);
  assert.equal(R.rubricPercent((1.3333333333333333 * 3 + 4 * 2) / 3), 100);
});
test("a day's average of 100 and 99 is 99 on the progress line", () => {
  const e = (id, score) => ({ id, assessmentId: id, standard: CODE, score, date: "2026-09-10", source: "T" });
  assert.equal(W.progressOverTime({ id: "s", evidence: [e("a", 100), e("b", 99)] }, [])[0].score, 99);
});
