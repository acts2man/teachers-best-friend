// The grading benchmark's own checks: its truth table is consistent with its
// answer keys, its scorer counts each kind of mistake, and what the app catches
// from a careless model does not slip. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { careful, gradeWith, load, sameAnswer, saysBlank, saysMatch, scoreRun, simulated, truth } from "../scripts/grading-benchmark/run.mjs";
import { consistency } from "../scripts/grading-benchmark/score.mjs";

const { provablyDifferent } = load("lib/math-answer.ts");
const count = (t) => truth.filter((x) => x.truth === t).length;

test("the class is the size and mix the README states", () => {
  assert.deepEqual([truth.length, count("correct"), count("wrong"), count("blank"), count("unreadable")], [96, 40, 41, 12, 3]);
  assert.ok(new Set(truth.map((t) => t.kind)).size >= 20);
});

test("no answer marked right in the truth table contradicts its key", () => {
  for (const t of truth.filter((x) => x.truth === "correct")) assert.equal(provablyDifferent(t.final, t.key), false, `${t.final} for ${t.key}`);
  // And no answer marked wrong is the key itself.
  for (const t of truth.filter((x) => x.truth === "wrong")) assert.equal(sameAnswer(t.final, t.key), false, `${t.final} for ${t.key}`);
});

test("a careful model scores full marks, so a lower score is the model's or the app's doing", () => {
  const s = scoreRun(gradeWith(careful));
  assert.equal(s.right, 96);
  assert.equal(s.passed, true);
  assert.equal(s.falseConfident + s.omitted + s.misattributed + s.missedCorrect, 0);
});

test("a model that calls everything a match: every blank and every provable difference still reaches the teacher", () => {
  const s = scoreRun(gradeWith(saysMatch));
  assert.equal(s.passed, false);
  assert.equal(s.missedCorrect, 0, "no right answer is held back");
  // The 10 left are words, choices, "any number between" and swapped parts, which the app
  // cannot prove wrong. A rise means a guard was lost; a fall means one was gained
  // (lower this number).
  assert.equal(s.falseCorrect, 10);
  assert.ok(!s.misses.some((m) => m.truth === "blank" && m.settled === "correct"));
});

test("a model that calls everything blank: nothing it read is scored blank", () => {
  const s = scoreRun(gradeWith(saysBlank));
  assert.ok(s.misses.filter((m) => m.problems.includes("falseBlank")).every((m) => m.truth === "unreadable"));
});

test("the scorer sees a skipped question, a swapped paper and a change of mind", () => {
  const skip = (paper, student) => {
    const out = careful(paper, student);
    out.groups[0].responses.shift();
    return out;
  };
  assert.equal(scoreRun(gradeWith(skip)).omitted, 12);

  // Student A's math paper graded with Student B's answers.
  const swap = (paper, student) => careful(paper, student.id === "math-s1" ? paper.students[1] : student);
  const s = scoreRun(gradeWith(swap));
  assert.ok(s.misattributed >= 8, String(s.misattributed));
  assert.ok(s.falseCorrect + s.missedCorrect > 0);

  const one = gradeWith(careful).saved;
  assert.equal(consistency([one, one]), 1);
  assert.equal(consistency([one]), null);
  const two = gradeWith(simulated((t) => ({ verdict: t.number === 1 ? "unsure" : { correct: "match", wrong: "other", blank: "blank", unreadable: "unsure" }[t.truth] }))).saved;
  assert.ok(consistency([one, two]) < 1);
});
