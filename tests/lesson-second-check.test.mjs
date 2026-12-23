// Troy, 22 Dec 2026: GRADE-17 (an AI lesson's questions are solved a second
// time), GRADE-16 (a lesson for one student uses the kind of mistake, no name)
// and GRADE-20 (writing about a story is scored with the story and question).
// Made-up work only (rule R8).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "../scripts/grading-benchmark/run.mjs";
const L = load("lib/lesson-check.ts");
const S = load("lib/analyze-shared.ts");
const A = load("lib/teacher-class-analysis.ts");
const P = load("lib/writing-source.ts");
const Pay = load("lib/prompt-payload.ts");

test("a second solve that plainly disagrees with the printed answer is flagged", () => {
  for (const [printed, check] of [
    // Really printed by the AI on 22 Dec 2026; the lines cross at (2, 0).
    ["Yes, they are the same line rewritten in different form, so there are infinitely many solutions.", "(2,0)"],
    ["4 × 6 - 5 = a; a = 18", "19"], ["x = 15", "x = 16"], ["$32.04", "$32.40"], ["3/5 cup", "2/5"],
    ["8 full bags with 5 left over", "9 full bags, 4 left over"], ["-3.60", "-$3.90"], ["1.9", "-1.9"],
    ["-4", "4"], ["4", "x = -4"], ["$250.10", "$250.50"], ["$3", "$3.75"], ["40%", "2/3"], ["$2.50", "$2.75"], ["18 pencils", "19"], ["7 hours", "6 hours"], ["No solution", "infinitely many solutions"], ["1,776", "1,786"], ["12 cups", "3 cups"], ["(2, 4)", "(2, 3)"],
  ]) assert.equal(L.checkDiffers(printed, check), true, `${printed} | ${check}`);
});

test("a right answer written another way is never flagged", () => {
  for (const [printed, check] of [
    ["18 - 7 + 5 = a; a = 16", "x = 16"], ["3/5 × 5/2 = 15/10 = 1 1/2 bags", "3/2"], ["1½ cups", "1.5 cups"], ["6/10", "3/5"],
    ["about 3.3", "3.33"], ["7 buses", "6.8"], ["50¢", "$0.50"], ["20%", "0.2"], ["$8.50", "$8.5"], ["1,786", "1786"],
    ["Nine tables", "9 tables"], ["84 ÷ 10 = 8 remainder 4", "8 full bags, 4 cans left over"], ["8 4/10 bags", "8 R4"],
    ["She owes $3.60", "-$3.60"], ["1/8 mile below sea level", "-1/8 mile"], ["−3.60", "-$3.60"], ["negative 4", "-4"],
    ["(2, 4)", "(2,4)"], ["No. They are parallel.", "No solution"], ["No solution. Same slope.", "no solution"],
    // Not judged: words, working, variables, nothing found.
    ["Add first, then subtract", "Addition"], ["Yes, 20 is right.", "Yes, because 28 - 9 + 1 = 20."], ["x/2", "1/2x"], ["2x + 3", "3 + 2x + 1"],
    // Right answers an independent review found flagged (22 Dec 2026).
    ["x = ±4", "4 and -4"], ["two-thirds", "2/3"], ["one half", "1/2"], ["thirteen", "13"], ["⅖", "2/5"], ["1/2 hour", "30 minutes"], ["1/2 hour", "30"],
    ["2 hours 30 minutes", "150 minutes"], ["2 hours 30 minutes", "150"], ["3 feet", "36 inches"], ["2^5", "32"], ["3.2 × 10⁴", "32000"], ["2:3", "4:6"],
    ["She spent $5", "-$5"], ["None", "0"], ["No solution", "0"], ["1 solution", "(2, 0)"], ["Answers will vary. Sample: 3 and 4", "2 and 5"],
    ["Ana is correct because the sum works", "12"], ["Kim is wrong in step 2.", "12"], ["between 3 and 5", "4"], ["about 50", "48"], ["more than 4", "5"],
    ["3 out of 4", "3/4"], ["1 out of 6", "1/6"], ["4 to 6", "2/3"], ["12 to 8", "3 to 2"], ["66.7%", "2/3"], ["83.3%", "5/6"], ["1/3", "33%"], ["67%", "2/3"],
    ["12.56", "12.57"], ["113.04", "113.1"], ["18.84 in.", "18.85 in"], ["1 h 45 min", "105 minutes"], ["7 tens", "70"], ["5 tens and 3 ones", "53"],
    ["240 + 18", "258"], ["3 ÷ 4", "3/4"], ["0.666...", "2/3"], ["−7°F", "7 degrees below zero"], ["7 degrees below zero", "-7"], ["$2.50", "2 dollars 50 cents"], ["17 r 2", "17 2/3"],
    ["C. 15", "15"], ["0.66", "2/3"], ["1.66", "5/3"], ["2(5)", "10"], ["14-6", "8"], ["-4", "-4"], ["(-2, 3)", "(-2,3)"], ["3 groups of 4", "12"], ["12 square units", "12 sq cm"], ["5%", "0.05"], ["9:30", "9.5"],
    ["16π", "50.24π"], ["5", ""], ["5", undefined], ["", "5"],
  ]) assert.equal(L.checkDiffers(printed, check), false, `${printed} | ${check}`);
});

const lesson = { objective: "o", practice: [{ q: "4 bags of 6 pencils, 5 given away. How many?", a: "18" }, { q: "Why?", a: "Because." }], exit: [{ q: "What is 9 − 4?", a: "6" }] };
test("answers land beside their own question, and the note says where", () => {
  assert.deepEqual(L.lessonProblems(lesson), ["4 bags of 6 pencils, 5 given away. How many?", "Why?", "What is 9 − 4?"]);
  const w = L.withChecks(lesson, { [lesson.practice[0].q]: "19", "Why?": "", "What is 9 − 4?": "5", "A question since changed": "7" });
  assert.equal(L.withChecks(w, { "A question since changed": "7" }), w, "nothing new leaves the lesson as it is");
  assert.deepEqual(w.practice.map((x) => x.check), ["19", undefined]);
  assert.equal(w.exit[0].check, "5");
  assert.deepEqual(L.lessonSlips(w), [
    { section: "practice", index: 0, slip: "a second AI check got 19. Either one could be wrong." },
    { section: "exit", index: 0, slip: "9 − 4 is 5, not 6." },
  ]);
  assert.equal(L.lessonSlips({ ...w, practice: [{ ...w.practice[0], a: "19 pencils" }], exit: [] }).length, 0, "correcting the answer clears the note");
  assert.equal(lesson.practice[0].check, undefined);
});

const standards = [{ code: "4.OA.3", framework: "California", grade: 4, subject: "Math", title: "Multi-step problems" }];
const w0 = { assessments: [], students: [], customStandards: standards.map((s) => ({ ...s, custom: true })) };
const parse = (p) => S.analyzeInput.parse({ grade: 4, subject: "Math", framework: "California", ...p });

test("the second solve sends the questions and never the printed answers", () => {
  const p = parse({ mode: "key_check", problems: L.lessonProblems({ ...lesson, practice: [{ q: "How many?", a: "SECRET 18" }] }) });
  const { task } = S.buildPrompt(p, w0, [], false);
  assert.match(task, /How many\?/);
  assert.doesNotMatch(task, /SECRET/);
  const output = { answers: [{ questionId: "2", answer: " 5 " }, { questionId: "9", answer: "x" }] };
  S.finalizeAnalysis(p, output, w0, []);
  assert.deepEqual(output.answers, [{ questionId: "1", answer: "" }, { questionId: "2", answer: "5" }]);
});

const answer = (studentId, questionId, errorType, extra = {}) => ({ id: studentId + questionId, studentId, questionId, answer: "PRIVATE ANSWER", errorType, match: 0, correct: false, verified: true, confidence: 100, ...extra });
const exam = {
  id: "a", subject: "Math", questions: [{ id: "q1", number: 1, standard: "4.OA.3" }, { id: "q2", number: 2, standard: "4.OA.3" }, { id: "q3", number: 3, standard: "4.NF.1" }],
  responses: [answer("s1", "q1", "Sign Error"), answer("s1", "q2", "Other: forgot her glasses"), answer("s1", "q3", "Careless Error"), answer("s2", "q1", "Reversed Numbers"), answer("s2", "q2", "Sign Error", { verified: false })],
};
test("a one-student lesson is aimed at that student's confirmed mistakes on that standard, by kind only", async () => {
  const MATH_ERROR_TYPES = load("lib/error-types.ts").errorTypesFor("Math");
  const [one, two, three] = MATH_ERROR_TYPES;
  const t = { ...exam, responses: [answer("s1", "q1", one), answer("s1", "q2", "Other: forgot her glasses"), answer("s1", "q3", two), answer("s2", "q1", three), answer("s1", "q1", three, { id: "x", verified: false })] };
  assert.deepEqual(A.studentMistakes(t, "4.OA.3", ["s1"]), [one]);
  assert.deepEqual(A.studentMistakes(t, "4.OA.3", ["s2"]), [three]);
  assert.deepEqual(A.studentMistakes(t, "4.OA.3", []), []);
  const p = parse({ mode: "lesson", standard: "4.OA.3", mistakes: [...A.studentMistakes(t, "4.OA.3", ["s1"]), "Maya always rushes"] });
  const { task } = S.buildPrompt(p, w0, [], false);
  assert.ok(task.includes("The kinds of mistake to work on, seen on this standard: " + one + "."));
  assert.doesNotMatch(task, /Maya|glasses|PRIVATE|s1|student named/);
  const none = S.buildPrompt(parse({ mode: "lesson", standard: "4.OA.3" }), w0, [], false).task;
  assert.doesNotMatch(none, /kinds of mistake/);
});

test("the question and the story are kept in one field and come apart again", () => {
  for (const x of [{ question: "Why?", story: "Once.\n\nThen." }, { question: "", story: "Once." }, { question: "Why?", story: "" }, { question: "", story: "" }, { question: "", story: "Question: who knows?\nOnce." }])
    assert.deepEqual(P.writingSource(P.writingPassage(x)), x);
  assert.deepEqual(P.writingSource(P.writingPassage({ question: "Why\n did  she?", story: "S" })), { question: "Why did she?", story: "S" });
  assert.deepEqual(P.writingSource(undefined), { question: "", story: "" });
});

test("writing is scored with the story and question on the test, and unchanged without them", () => {
  const essay = (extra) => ({ id: "e", classId: "c", classIds: [], subject: "ELA", elaArea: "writing", grade: 5, questions: [], responses: [], genre: "response", rubric: [{ id: "t", name: "Answer", max: 4, descriptor: "d", standard: "W.5.1" }], ...extra });
  const task = (extra) => S.buildPrompt(parse({ mode: "writing", assessmentId: "e", studentId: "s", subject: "ELA", grade: 5 }), { assessments: [essay(extra)], students: [{ id: "s", classId: "c", name: "Learner One" }] }, [], true).task;
  const both = task({ passage: P.writingPassage({ question: "How does Nadia change?", story: "Nadia found a jar." }) });
  assert.match(both, /Question: "How does Nadia change\?"\. Story: "Nadia found a jar\."\. Teacher notes: /);
  assert.match(both, /ONE student's response writing/);
  assert.doesNotMatch(both, /Learner One/);
  assert.match(task({ passage: "Question: Describe a storm." }), /Judge whether the writing answers it\. Question: "Describe a storm\."\. Teacher notes/);
  assert.match(task({}), /\]\. Teacher notes: $/);
  assert.doesNotMatch(task({}), /story|Question:/);
  const long = Pay.sourceForWriting({ passage: "x".repeat(Pay.PASSAGE_LIMIT + 50) });
  assert.ok(long.length < Pay.PASSAGE_LIMIT + 600 && long.includes("[story truncated]"));
});
