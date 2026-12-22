// The 22 Dec 2026 readiness audit of grading, rubrics and reteach lessons.
// Every case here went wrong on main at 18ec97f; each names what a teacher saw.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { startScratchPg } from "./helpers/scratch-pg.mjs";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
const ROOT = process.cwd();
function bundle(entry) {
  const r = buildSync({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    absWorkingDir: ROOT,
    external: ["next/*", "@supabase/*"],
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const W = bundle("lib/teacher-workflow.ts");
const M = bundle("lib/math-answer.ts");
const N = bundle("lib/read-notes.ts");
const S = bundle("lib/analyze-shared.ts");
const D = bundle("lib/teacher-data.ts");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");

const question = (id, answer, extra = {}) => ({
  id, number: Number(id.slice(1)), text: "Question " + id, passage: "", answer, standard: "5.NF.1", secondary: "",
  skill: "", dok: 1, alignment: 90, confidence: 95, level: "On grade", reasoning: "", verified: true, excluded: false, ...extra,
});
const testOf = (questions, extra = {}) => ({
  id: "a", classId: "c", title: "Quiz", subject: "Math", grade: 5, framework: "California", createdAt: "2026-12-01",
  status: "Ready", source: "ai", targetStandards: ["5.NF.1"], uploadIds: [], answerKeyVerified: true, questions, responses: [], ...extra,
});
const student = { id: "s", classId: "c", name: "Student A", color: "", evidence: [], notes: "" };
const grade = (key, response) => {
  const a = testOf([question("q1", key)]);
  const [r] = W.normalizeRecognizedResponses(a, "s", [{ questionId: "q1", ...response }]);
  return { r, a: { ...a, responses: [r] } };
};

for (const answer of ["", "  ", "?", "[unreadable]", "(blank)", "(blank); ?", "[unreadable — teacher review needed]", "____"])
  test(`a "match" that read ${JSON.stringify(answer)} is for the teacher, never full credit`, () => {
    const { r, a } = grade("3/4", { answer, verdict: "match", finalAnswer: answer });
    assert.equal(r.correct, false);
    assert.equal(r.match, undefined);
    assert.equal(r.confidence, 0);
    assert.deepEqual(W.autoGradedToConfirm(a), [], "the green Confirm button must not settle it");
    assert.equal(W.answersToDecide(a).length, 1);
  });

test("a match whose text is only in finalAnswer, or whose key is itself '?', still matches", () => {
  assert.equal(grade("3/4", { answer: "", finalAnswer: "3/4", verdict: "match" }).r.correct, true);
  assert.equal(grade("?", { answer: "?", finalAnswer: "?", verdict: "match" }).r.correct, true);
  assert.equal(grade("Blank", { answer: "blank", finalAnswer: "blank", verdict: "match" }).r.correct, true);
});

for (const [answer, finalAnswer] of [["3/4", "3/4"], ["", "7"], ["[unreadable]", ""], ["?", ""], [".", ""]])
  test(`a "blank" that came with ${JSON.stringify(answer || finalAnswer)} is not scored blank`, () => {
    const { r } = grade("3/4", { answer, finalAnswer, verdict: "blank" });
    assert.equal(r.match, undefined);
    assert.equal(r.confidence, 0);
    assert.equal(r.answer, answer, "what was read is kept for the teacher");
  });

test("a real blank is still a blank", () => {
  for (const answer of ["", "(blank)", "No answer.", "______", "not attempted", "unanswered", "(blank); (blank)", "; "]) {
    const { r } = grade("3/4", { answer, finalAnswer: "", verdict: "blank" });
    assert.equal(r.match, 0, answer);
    assert.equal(r.confidence, 100, answer);
    assert.equal(r.answer, "", answer);
  }
});

test("a mixed number equals its improper fraction and decimal", () => {
  for (const [a, b] of [
    ["1 1/2", "3/2"], ["1 1/2", "1.5"], ["1½", "3/2"], ["1 ½", "1.5"], ["2 1/4", "9/4"], ["2.25", "2 1/4"], ["4 5/8", "37/8"],
    ["-1 1/2", "-3/2"], ["x = 1 1/2", "3/2"], ["1 1/3", "4/3"], ["2 1/2 cups", "2.5 cups"], ["½", "0.5"], ["(1 1/2, 3)", "(1.5, 3)"],
    ["x > 1 1/2", "x > 1.5"], ["y = 1 1/2x", "y = 1.5x"], ["4 1/2(x+1)", "4.5(x+1)"], ["1 1/2; 4", "3/2; 4"],
  ]) {
    assert.equal(M.provablyDifferent(a, b), false, `${a} vs ${b}`);
    assert.equal(M.compareAnswers(a, b), "same", `${a} vs ${b}`);
  }
});

test("a mixed number is not the digits run together", () => {
  for (const [a, b] of [["1 1/2", "11/2"], ["1½", "11/2"], ["1 1/2", "1/2"], ["2 1/4", "21/4"], ["-1 1/2", "1 1/2"], ["-1 1/2", "-1/2"], ["2 1/2 cups", "2 1/3 cups"], ["y = 1 1/2x", "y = 11/2x"]]) {
    assert.equal(M.provablyDifferent(a, b), true, `${a} vs ${b}`);
    assert.equal(M.compareAnswers(a, b), "different", `${a} vs ${b}`);
    assert.equal(M.sameReading(a, b), false, `${a} vs ${b}`);
  }
});

test("a power is compared by its value, not its base", () => {
  for (const [a, b] of [["10", "10^2"], ["2^2", "2^3"], ["5", "5³"], ["10^3", "10^2"], ["9", "2^3"], ["10^2", "-10^2 m"], ["9^2", "10^2 cm"], ["5", "2^3 units"], ["13!", "12"], ["5!!", "120"], ["4^2", "16π"], ["16", "4²π"], ["16", "16π cm²"], ["5²", "25π"], ["1 1/2", "1.5π"], ["3^2x^2", "9x^3"], ["9", "9x^3"], ["12", "-12x²"], ["6!", "3!"], ["6", "5 mm"], ["5 cm", "5 mm"], ["45", "54 mm"], ["-12", "12 mm"], ["$6/hr", "$5/hr"], ["$5.40", "$4.50/lb"], ["$12/ticket", "$15/ticket"], ["-$5/day", "$5/day"], ["4^2·π", "16"], ["¹/₂", "3/4"], ["2^5", "2⁶"], ["10^2", "10¹²"], ["10^2 m", "10 m"]])
    assert.equal(M.provablyDifferent(a, b), true, `${a} vs ${b}`);
  for (const [a, b] of [["2^3", "8"], ["100", "10²"], ["3^2 cm", "9 cm"], ["4!", "24"], ["1/x^2", "x^-2"], ["5/x^2", "5x^-2"], ["9·x^2", "9x^2"], ["9 × x²", "9x^2"], ["2x·x", "2x^2"], ["6xxx", "6x^3"], ["9x squared", "9x^2"], ["5x^0", "5"], ["x⁰", "1"], ["0x^2", "0"], ["24 u²", "24"], ["24 u²", "24 square units"], ["16·π", "16π"], ["16 × π", "16π"], ["16\\cdot\\pi", "16π"], ["¹/₂", "1/2"], ["$6/hr", "$6 per hour"], ["5", "5 mm"], ["60 km/h", "60 kilometers per hour"], ["9 m squared", "9 m²"], ["8!", "8"], ["2^5", "2⁵"], ["10⁴", "10^4"], ["10¹²", "10^12"], ["3⁴ cm", "3^4 cm"], ["10⁻²", "0.01"], ["16π cm", "16 pi"], ["16π", "16π cm²"], ["8", "2^3 cookies"], ["100", "10^2 cm"], ["0.01", "10^-2"], ["12 cm^2", "12 square centimeters"], ["12 cm²", "12"]])
    assert.equal(M.provablyDifferent(a, b), false, `${a} vs ${b}`);
});

test("points show what the teacher gave, not the stored percent worked back", () => {
  const give = (worth, earned) => {
    const q = question("q1", "x", { points: worth });
    let a = testOf([q], { responses: [{ id: "r", studentId: "s", questionId: "q1", answer: "y", correct: false, confidence: 100, verified: false, misconception: "" }] });
    a = W.applyGroupScore(a, ["r"], W.creditForPoints(a, q, earned));
    return W.pointsEarned(a, a.responses[0]);
  };
  for (let worth = 1; worth <= 25; worth += 0.5) for (let e = 0; e <= worth; e += 0.5) assert.equal(give(worth, e), e, `${e} of ${worth}`);
  // Full and odd-sized questions are untouched.
  assert.equal(give(3.33, 3.33), 3.33);
  assert.equal(give(100, 50), 50);
});

test("an alignment or confidence of 1 is 1%, not 100%", () => {
  const params = { mode: "assignment", subject: "Math", grade: 5, framework: "California", targetStandards: ["5.NF.1"], uploadIds: [], pageGroups: [], text: "" };
  const row = { ...question("q1", "4"), level: "Unrelated", standard: "5.NF.1", secondary: "", improvement: "", costas: 1 };
  const out = (alignment) => {
    const output = { title: "T", questions: [{ ...row, alignment, confidence: alignment }] };
    S.finalizeAnalysis(params, output, { assessments: [], students: [] }, [{ code: "5.NF.1", grade: 5, subject: "Math", framework: "California" }]);
    return output.questions[0];
  };
  assert.equal(out(1).alignment, 1);
  assert.equal(out(1).confidence, 1);
  assert.equal(out(0.92).alignment, 92);
  assert.equal(out(0).alignment, 0);
  assert.equal(out(100).alignment, 100);
});

const trait = (id, max) => ({ id, name: "Trait " + id, max, descriptor: "d", standard: "W.5.2" });
const writingTest = (rubric, responses = []) => testOf([], { elaArea: "writing", subject: "ELA", genre: "informational", rubric, responses });
const writingParams = { mode: "writing", assessmentId: "a", studentId: "s", text: "", uploadIds: [], pageGroups: [] };

test("a 6-point rubric trait can be scored 5 and 6", () => {
  const w = { assessments: [writingTest([trait("t1", 6), trait("t2", 2)])], students: [student] };
  const { schema } = S.buildPrompt(writingParams, w, [], true);
  assert.equal(schema.properties.scores.items.properties.score.maximum, 6);
  const output = { scores: [{ dimensionId: "t1", score: 6, reason: "r" }, { dimensionId: "t2", score: 5, reason: "r" }] };
  S.finalizeAnalysis(writingParams, output, w, []);
  assert.deepEqual(output.responses.map((r) => [r.rubricScore, r.match]), [[6, 100], [2, 100]]);
  assert.throws(() => S.finalizeAnalysis(writingParams, { scores: [{ dimensionId: "t1", score: 7, reason: "" }] }, w, []));
});

test("the request for a rubric of 4 or less is unchanged", () => {
  const w = { assessments: [writingTest([trait("t1", 4), trait("t2", 2)])], students: [student] };
  assert.equal(S.buildPrompt(writingParams, w, [], true).schema.properties.scores.items.properties.score.maximum, 4);
});

test("changing a trait's top score sends its confirmed scores back and drops the old progress", () => {
  const scored = (id, q, level, max) => ({ id, studentId: "s", questionId: q, answer: "", correct: level === max, match: (level / max) * 100, rubricScore: level, misconception: "", confidence: 100, verified: true });
  const a = writingTest([trait("t1", 4), trait("t2", 4)], [scored("r1", "t1", 4, 4), scored("r2", "t2", 2, 4)]);
  const { assessment, reopened } = W.applyRubricEdit(a, [trait("t1", 6), { ...trait("t2", 4), descriptor: "new words" }]);
  assert.equal(reopened, 1);
  const [r1, r2] = assessment.responses;
  assert.deepEqual([r1.rubricScore, r1.match, r1.correct, r1.verified], [4, 67, false, false]);
  assert.deepEqual(r2, a.responses[1], "an unchanged top score leaves the score alone");
  assert.equal(D.reconcileEvidence([student], a)[0].evidence[0].score, 75);
  assert.equal(D.reconcileEvidence([student], assessment)[0].evidence[0].score, 50, "only the still-confirmed trait counts");
  assert.equal(W.applyRubricEdit(a, [trait("new", 4)]).removed, 2, "replacing the traits says how many confirmed scores go");
  assert.equal(W.applyRubricEdit(a, a.rubric).removed, 0);
  const cut = W.applyRubricEdit(a, [trait("t1", 3), trait("t2", 4)]);
  assert.deepEqual([cut.reopened, cut.removed], [0, 1], "a cleared score is counted as removed, not as needing a confirm");
  const lowered = W.applyRubricEdit(a, [trait("t1", 3), trait("t2", 4)]).assessment.responses[0];
  assert.deepEqual([lowered.rubricScore, lowered.match, lowered.verified], [undefined, undefined, false], "a level above the new top is never guessed");
});

test("a reteach lesson is never aimed at the app's own notes", () => {
  for (const note of [...Object.values(N.READ_NOTES), N.pagesDifferNote("4", "5")]) assert.equal(N.studentObservation(note), "", note);
  assert.equal(N.studentObservation(" Added the denominators. "), "Added the denominators.");
  assert.equal(N.studentObservation(undefined), "");
  // Every note the grading step can leave is one of them.
  const a = testOf([question("q1", "4")]);
  const notes = [
    [], [{ questionId: "q1", answer: "4", verdict: "match" }, { questionId: "q1", answer: "4", verdict: "match" }],
    [{ questionId: "q1", answer: "5", finalAnswer: "5", verdict: "match" }], [{ questionId: "q1", answer: "", verdict: "match" }],
    [{ questionId: "q1", answer: "4", verdict: "blank" }],
  ].map((incoming) => W.normalizeRecognizedResponses(a, "s", incoming)[0].misconception);
  assert.equal(new Set(notes).size, 5);
  for (const n of notes) {
    assert.ok(n);
    assert.equal(N.studentObservation(n), "");
  }
  // No inline note can slip past the list, and the planner uses the filter.
  for (const f of ["lib/teacher-workflow.ts", "lib/teacher-class-scan.ts", "components/teacher-scan.tsx", "components/teacher-review.tsx"])
    assert.doesNotMatch(read(f), /misconception:\s*"[^"]/, f);
  assert.match(read("components/teacher-planning.tsx"), /\.map\(\(r\) => r\.misconception\)\s*\.map\(studentObservation\)/);
});

test("the student report only says Confirmed when the teacher confirmed every answer", () => {
  const a = testOf([question("q1", "4")]);
  const [r] = W.normalizeRecognizedResponses(a, "s", [{ questionId: "q1", answer: "4", finalAnswer: "4", verdict: "match" }]);
  const matched = W.studentReport({ ...a, responses: [r] }, student);
  assert.match(matched, /0 of 1 answers confirmed/);
  assert.doesNotMatch(matched, /Confirmed assignment score/);
  assert.match(W.studentReport({ ...a, responses: [{ ...r, verified: true }] }, student), /Confirmed assignment score: 100%/);
});

test("re-saving a taught lesson keeps it taught, and re-making a writing test clears its old progress", () => {
  // Not when the lesson was generated again or moved to a new date: that one is still to teach.
  assert.match(read("components/teacher-planning.tsx"), /completed:\s+!!savedCopy\?\.completed &&\s+!regenerated &&\s+savedCopy\.date === date &&/);
  const scan = read("components/teacher-scan.tsx");
  const body = scan.slice(scan.indexOf("async function createWriting"), scan.indexOf("async function saveStudentManually"));
  assert.match(body, /students: editing \? reconcileEvidence\(w\.students, a\) : w\.students/);
});

test("the database keeps 1% as 1% and still repairs a fraction", () => {
  const pg = startScratchPg();
  try {
    pg.file(path.join(ROOT, "supabase/migrations/20261222025000_one_percent_is_not_a_fraction.sql"));
    const r = pg.sql("select percent_scale(1), percent_scale(0.92), percent_scale(0), percent_scale(100), percent_scale(66.67), percent_scale(null) is null;");
    assert.equal(r.out, "1|92|0|100|66.67|t", r.err);
  } finally {
    pg.stop();
  }
});

test("no two migrations share a version: production records one row per version, so the second would never be recorded", () => {
  const versions = readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14));
  assert.deepEqual(versions.filter((v, i) => versions.indexOf(v) !== i), []);
});
