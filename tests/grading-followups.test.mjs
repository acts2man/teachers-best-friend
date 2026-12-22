// The smaller faults the 22 Dec 2026 readiness audit left open (GRADE-14, 15,
// 18, 19, 21, 22). Each names what a teacher saw.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
const ROOT = process.cwd();
function bundle(entry) {
  const r = buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT, external: ["next/*", "@supabase/*"] });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const W = bundle("lib/teacher-workflow.ts");
const M = bundle("lib/math-answer.ts");
const K = bundle("lib/key-check.ts");
const L = bundle("lib/teacher-lessons.ts");

const question = (id, answer, extra = {}) => ({
  id, number: Number(id.slice(1)), text: "Question " + id, passage: "", answer, standard: "8.EE.7", secondary: "",
  skill: "", dok: 1, alignment: 90, confidence: 95, level: "On grade", reasoning: "", verified: true, excluded: false, ...extra,
});
const testOf = (questions, responses = []) => ({
  id: "a", classId: "c", title: "Quiz", subject: "Math", grade: 8, framework: "California", createdAt: "2026-12-01",
  status: "Ready", source: "ai", targetStandards: ["8.EE.7"], uploadIds: [], answerKeyVerified: true, questions, responses,
});
/** What the app keeps when the AI says "match". */
const matched = (key, answer, finalAnswer, parts) =>
  W.normalizeRecognizedResponses(testOf([question("q1", key, parts ? { answerParts: parts, text: "Find the length and the width." } : {})]), "s", [{ questionId: "q1", answer, finalAnswer, verdict: "match" }])[0];

test("GRADE-15: parts given in the wrong order go to the teacher, whatever the AI said", () => {
  for (const [key, answer, final] of [
    ["2; -3", "(a) -3 (b) 2", "-3; 2"], ["1/2; 3/4", "3/4; 1/2", "3/4; 1/2"], ["5; 7; 9", "5; 9; 7", "5; 9; 7"],
    ["12 cm; 5 cm", "5; 12", "5; 12"], ["x = 2; y = -3", "-3; 2", "-3; 2"], ["3, 5; 8", "8; 3, 5", "8; 3, 5"],
  ]) {
    const r = matched(key, answer, final, final.split(";").length);
    assert.equal(r.correct, false, `${final} for ${key}`);
    assert.equal(r.confidence, 0, `${final} for ${key}`);
  }
});

test("GRADE-15: right parts, and answers whose order does not matter, still match", () => {
  for (const [key, answer, final, parts] of [
    ["2; -3", "(a) 2 (b) -3", "2; -3", 2], ["1/2; 3/4", "0.5; .75", "0.5; .75", 2], ["x = 2; y = -3", "y = -3; x = 2", "y = -3; x = 2", 2],
    // Two solutions of one equation, and a list that is one answer.
    ["x = 2; x = -3", "-3; 2", "-3; 2", 2], ["x = 2; x = -3", "x = -3; x = 2", "x = -3; x = 2", 2], ["2; -3", "-3; 2", "-3; 2", undefined],
    ["3, 5; 8", "5, 3; 8", "5, 3; 8", 2], ["12 cm; 5 cm", "12 and 5", "12; 5", 2],
  ])
    assert.equal(matched(key, answer, final, parts).correct, true, `${final} for ${key}`);
});

test("GRADE-15: parts the student named are matched by name, not by place", () => {
  for (const [text, key, answer, final, correct] of [
    ["Solve the system.", "x = 2; y = 3", "y = 3, x = 2", "3; 2", true],
    ["Solve the system.", "x = 2; y = 3", "x = 3, y = 2", "3; 2", false],
    ["Solve the system.", "x = 2; y = 3", "3, 2", "3; 2", false],
    ["Find the mean and the median.", "4; 5", "median = 5, mean = 4", "5; 4", true],
    ["Find the slope and the y-intercept.", "m = 2; b = 3", "b = 3 and m = 2", "3; 2", true],
    ["Find (a) the opposite of 3 (b) the opposite of -2.", "-3; 2", "(b) 2 (a) -3", "2; -3", true],
    ["Find (a) the opposite of 3 (b) the opposite of -2.", "-3; 2", "(a) 2 (b) -3", "2; -3", false],
    ["Solve the system.", "x = 2; y = 3", "y = 3, x = 1", "3; 1", false],
    // Working shown, and names joined in other ways.
    ["Solve the system.", "x = 2; y = 3", "2y = 6; y = 3; x + y = 5; x + 3 = 5; x = 2", "3; 2", true],
    ["Solve the system.", "x = 2; y = 3", "y=3, x=2; 2x + y = 7", "3; 2", true],
    ["Solve the system.", "x = 2; y = 3", "x + y = 5; x = 3; y = 2", "3; 2", false],
    ["Solve the system.", "x = 2; y = 3", "y = 3 so x = 2", "3; 2", true],
    ["Solve the system.", "x = 2; y = 3", "y=3. x=2.", "3; 2", true],
    ["Solve the system.", "x = 1; y = 3", "y = 3\nx = 7 - 6\n= 1", "3; 1", true],
    ["Solve the system.", "x = 0.5; y = 3", "y = 3, x = .5", "3; .5", true],
    ["Solve the system.", "x = 2 1/2; y = 3", "y = 3, x = 2 1/2", "3; 2 1/2", true],
    ["Find (a) the sum (b) the difference.", "5; 3", "b. 3 a. 5", "3; 5", true],
    ["Find (a) the sum (b) the difference.", "5; 3", "a. 3 b. 5", "3; 5", false],
    ["A rectangle has perimeter 20 and area 24. What are the side lengths?", "4; 6", "6, 4", "6; 4", true],
    ["Solve the system.", "x = 2; y = 3", "y = 3; x = 5 - 3 = 2", "3; 2", true],
    ["Solve the system.", "x = 2; y = 3", "y = 14 - 11 = 3; 2x = 4; x = 2", "3; 2", true],
    ["Solve the system.", "x = 2; y = 3", "y = 6 ÷ 2 = 3; x = 2", "3; 2", true],
    ["Solve the system.", "x = 2; y = 3", "x = 9 ÷ 3 = 3, y = 5 - 3 = 2", "3; 2", false],
    ["Find (a) the sum (b) the difference.", "5; -2", "b) 7 - 9 = -2 a) 3 + 2 = 5", "-2; 5", true],
    ["Find the perimeter and the area.", "14; 12", "A = 12, P = 14", "12; 14", true],
    ["Find the y-intercept and the slope.", "-3; 2", "m = 2, b = -3", "2; -3", true],
    ["Find the area and the perimeter.", "12 cm²; 14 cm", "P = 2(3+4) = 14 cm, A = 3 x 4 = 12 cm²", "14; 12", true],
    ["Solve the system.", "x = 1,200; y = 50", "y = 50, x = 1,200", "50; 1,200", true],
    ["Find (a) the sum (b) the difference.", "5; -2", "b) -2 a) 5", "-2; 5", true],
    ["Find the area and the perimeter.", "12; 14", "perimeter 14 area 12", "14; 12", true],
    ["A rectangle has an area of 36 square inches and a perimeter of 26 inches. What are the dimensions?", "9; 4", "4 by 9", "4; 9", true],
    ["Two numbers have a GCF of 6 and an LCM of 36.", "12; 18", "18, 12", "18; 12", true],
  ]) {
    const r = W.normalizeRecognizedResponses(testOf([question("q1", key, { text, answerParts: 2 })]), "s", [{ questionId: "q1", answer, finalAnswer: final, verdict: "match" }])[0];
    assert.equal(r.correct, correct, `${answer} for ${key}`);
  }
});

test("GRADE-15: a second solve of the key with its parts swapped is a disagreement", () => {
  const a = { ...testOf([question("q1", "2; -3", { answerParts: 2, text: "Find the slope and the y-intercept." }), question("q2", "x = 2; x = -3", { answerParts: 2 })]), answerKeyVerified: false };
  const checked = K.applyKeyCheck(a, [{ questionId: "q1", answer: "-3; 2" }, { questionId: "q2", answer: "x = -3; x = 2" }]);
  assert.deepEqual(checked.questions.map((q) => q.keyCheck.status), ["differs", "agrees"]);
});

test("GRADE-22: a wrong unit in what was written goes to the teacher though the final answer has none", () => {
  for (const [key, answer, final, parts] of [
    ["12 cm³", "12 m³", "12"], ["12 cm³", "3 × 2 × 2 = 12 m³", "12"], ["12 cm³", "V = 12 cm", "12"], ["$5", "5 cents", "5"], ["60 mph", "60 km/h", "60"],
    ["12 cm; 5 cm", "(a) 12 m (b) 5 cm", "12; 5", 2],
  ]) {
    const r = matched(key, answer, final, parts);
    assert.equal(r.correct, false, `${answer} for ${key}`);
    assert.equal(r.confidence, 0, `${answer} for ${key}`);
  }
});

test("GRADE-22: a missing, equal or differently spelled unit is not a wrong one", () => {
  for (const [key, answer, final, parts] of [
    ["12 cm³", "12", "12"], ["12 cm³", "12 cubic centimeters", "12"], ["12 cm³", "3 × 2 × 2 = 12 cm^3", "12"], ["12", "12 cm", "12"],
    ["27", "27 pencils", "27"], ["72°F", "72 degrees", "72"], ["$5", "5 dollars", "5"], ["3 ft", "36 in = 3 ft", "3"], ["5 cm", "the length is 5 cm", "5"],
    ["12 cm; 5 cm", "(a) 12 cm (b) 5", "12; 5", 2], ["she carved a stick", "She made a stick.", "made a stick"],
  ])
    assert.equal(matched(key, answer, final, parts).correct, true, `${answer} for ${key}`);
});

test("GRADE-15: two solutions of one equation match either way round; lettered parts do not", () => {
  const credited = (text, key, final) =>
    W.normalizeRecognizedResponses(testOf([question("q1", key, { text, answerParts: 2 })]), "s", [{ questionId: "q1", answer: final, finalAnswer: final, verdict: "match" }])[0].correct;
  assert.equal(credited("Solve x² = 16.", "4; -4", "-4; 4"), true);
  assert.equal(credited("Find the zeros of the function.", "3; 5", "5; 3"), true);
  assert.equal(credited("Find the zeros of the function.", "3; 5", "5; 2"), false);
  assert.equal(credited("Solve. (a) x + 1 = 5 (b) x + 9 = 5", "4; -4", "-4; 4"), false);
  assert.equal(credited("Solve the system.", "2; -3", "-3; 2"), false);
  for (const text of ["Find both solutions of x² = 16.", "Give both answers.", "Find the zero(s).", "Solve for a. a² = 16", "Solve x² = 16. x = ___ or x = ___", "Solve (x − 4)(x + 4) = 0.", "Solve (x − 1)(x − 2) = 0", "Solve (x - 1) (x - 2) = 0.", "Find the zeros of y = x² − 16 by setting y = 0.", "What values of x make x² = 16 true?",
    "Solve each equation by factoring. x² − 16 = 0", "x² − 16 = 0", "Use the quadratic formula: x² − 16 = 0", "Find two whole numbers whose product is −16 and whose sum is 0.", "Name two multiples of 4.",
    "Solve the following equations. x² = 16", "Solve the absolute value equations.", "Name two common multiples of 2 and 3.", "Write a number between 10 and 20.",
    "If f(x) = x² − 16, for what values of x is f(x) = 0?", "h = −16t² + 64t, where t is seconds. When is h = 48?", "Solve x² + 5x + 6 = 0 using a = 1, b = 5 and c = 6.", "Write integers greater than −5 and less than 5.",
    "Use the quadratic formula and show your work. x² − 16 = 0", "Find all values of x. Show your work and circle your answer.", "A rocket rises and falls. At what times is it 48 feet high?"])
    assert.equal(credited(text, "4; -4", "-4; 4"), true, text);
  for (const text of ["Solve for x and y.", "Solve for x and for y.", "What is the mean? What is the median?", "State the domain, range and asymptote.", "Write (a) the opposite of −4 (b) the opposite of 4.", "Solve 1) x + 1 = 5 2) x + 9 = 5"])
    assert.equal(credited(text, "4; -4", "-4; 4"), false, text);
  assert.equal(credited("Find the slope and the y-intercept.", "2; -3", "-3; 2"), false);
});

test("GRADE-22: the same amount in other words is not a wrong unit", () => {
  for (const [key, answer, final, parts] of [
    ["6 dollars per hour", "$6/hr", "6"], ["$6/hr", "6 dollars per hour", "6"], ["3 ft", "3 ft = 36 in", "3"], ["$0.50", "50 cents", "0.50"],
    ["12 cm²", "A = 12 cm², P = 14 cm", "12"], ["2 ft = 24 in", "2 ft", "2"], ["P = 12 cm; A = 5 cm²", "A = 5 cm²; P = 12 cm", "P = 12; A = 5", 2],
    ["16 cm; 16 cm²", "P = 16 cm; A = 16 cm²", "16; 16", 2], ["P = 16 cm; A = 16 cm²", "(a) 16 cm (b) 16 cm²", "16; 16", 2],
    ["8 units", "8 cm", "8"], ["100 cm³", "100 mL", "100"], ["8 cm²", "8 square units", "8"],
    ["1.5 hours", "1 hour and 30 minutes", "1.5"], ["$5.25", "5 dollars and 25 cents", "5.25"], ["5.5 ft", "5 feet and 6 inches", "5.5"],
    ["20 m²", "l = 5 m, w = 4 m\n20 m²", "20"], ["20 m²", "A = 20, l = 5 m, w = 4 m", "20"],
    ["45 min", "45 m", "45"], ["12 cm; 20 cm²", "(b) 20 cm² (a) 12 cm", "12; 20", 2],
  ])
    assert.equal(matched(key, answer, final, parts).correct, true, `${answer} for ${key}`);
  for (const [key, answer, final, parts] of [
    ["$0.50", "5 cents", "5"], ["12 cm; 20 cm²", "(b) 20 cm (a) 12 cm", "12; 20", 2], ["45 min", "45 h", "45"], ["8 square units", "8 cm", "8"],
  ])
    assert.equal(matched(key, answer, final, parts).correct, false, `${answer} for ${key}`);
});

test("GRADE-22: the same wrong unit is one decision, however the working is written", () => {
  const response = (id, answer) => ({ ...W.normalizeRecognizedResponses(testOf([question("q1", "12 cm³")]), id, [{ questionId: "q1", answer, finalAnswer: "12", verdict: "other" }])[0], id });
  const a = testOf([question("q1", "12 cm³")], ["12 m³", "3 × 2 × 2 = 12 m³", "V = 12 m^3", "12 cm"].map((t, i) => response("s" + i, t)));
  assert.deepEqual(W.groupAnswers(a, "q1").map((g) => [g.answer, g.studentIds.length]).sort(), [["12 cm", 1], ["12 m³", 3]]);
  const parts = question("q1", "12 cm; 5 cm", { answerParts: 2 });
  const read = (id, answer) => ({ ...W.normalizeRecognizedResponses(testOf([parts]), id, [{ questionId: "q1", answer, finalAnswer: "12; 5", verdict: "other" }])[0], id });
  assert.equal(W.groupAnswers(testOf([parts], [read("s1", "(a) 12 m (b) 5 cm"), read("s2", "(a) 12 cm (b) 5 m")]), "q1").length, 2);
});

test("GRADE-22: credit given to 12 cm³ does not reach a student who wrote 12 m³", () => {
  const response = (id, answer, verdict) => ({ ...W.normalizeRecognizedResponses(testOf([question("q1", "12 cm³")]), id, [{ questionId: "q1", answer, finalAnswer: "12", verdict }])[0], id });
  const a = testOf([question("q1", "12 cm³")], [response("s1", "12 cm³", "match"), response("s2", "12", "match"), response("s3", "12 m³", "other"), response("s4", "12 m³", "other")]);
  const groups = W.groupAnswers(a, "q1");
  assert.deepEqual(groups.map((g) => [g.answer, g.studentIds, g.needsDecision]), [["12 cm³", ["s1", "s2"], false], ["12 m³", ["s3", "s4"], true]].map(([x, ...rest]) => [x === "12 cm³" ? "12" : x, ...rest]));
});

const keyOf = (text, questions = ["q1", "q2", "q3"].map((id) => question(id, ""))) => W.parseAnswerKey(text, questions);

test("GRADE-14: a decimal on its own line is an answer, not a question number", () => {
  assert.deepEqual(keyOf("1. 5\n2.\n3.14\n3. 7"), { q1: "5", q2: "3.14", q3: "7" });
  assert.deepEqual(keyOf("1. 5\n2. about\n3.14\n3. 7"), { q1: "5", q2: "about\n3.14", q3: "7" });
  assert.deepEqual(keyOf("1. 5\n2.\n3.14", [question("q1", ""), question("q2", "")]), { q1: "5", q2: "3.14" });
  assert.deepEqual(keyOf("1) 5\n2) 3.14\n3) 2-4"), { q1: "5", q2: "3.14", q3: "2-4" });
});

test("GRADE-14: a key written without spaces still reads, in whole or in part", () => {
  assert.deepEqual(keyOf("1.85\n2.90\n3.7"), { q1: "85", q2: "90", q3: "7" });
  assert.deepEqual(keyOf("1.85\n3.7"), { q1: "85", q3: "7" });
  assert.deepEqual(keyOf("1. 85\n2.90\n3. 7"), { q1: "85", q2: "90", q3: "7" });
  assert.deepEqual(keyOf("Q1: 238\nquestion 2) 5\n3 . 9"), { q1: "238", q2: "5\n3 . 9" });
});

test("GRADE-14: a compact key with one clear line keeps every answer", () => {
  const four = ["q1", "q2", "q3", "q4"].map((id) => question(id, ""));
  assert.deepEqual(keyOf("1.238\n2.B\n3.15\n4.C", four), { q1: "238", q2: "B", q3: "15", q4: "C" });
  for (const text of ["1.12\n2.15\n3.B", "1-12\n2-15\n3-B", "1:12\n2:15\n3:B", "1.12\r\n2.15\r\n3.B"])
    assert.deepEqual(keyOf(text), { q1: "12", q2: "15", q3: "B" }, text);
  assert.deepEqual(keyOf("1.B\n2.\n3.15\n4.C", four), { q1: "B", q3: "15", q4: "C" });
  assert.deepEqual(keyOf("1.12\n4.7\n2.B\n3.C", four), { q1: "12", q4: "7", q2: "B", q3: "C" });
  assert.deepEqual(keyOf("1. 5\n3.7\n4.B", four), { q1: "5", q3: "7", q4: "B" });
});

test("GRADE-14: lettered parts are the answers to one question, in order", () => {
  assert.deepEqual(keyOf("1. 5\n2a. 2\n2b. -3\n3. 7"), { q1: "5", q2: "2; -3", q3: "7" });
  assert.deepEqual(keyOf("1a) 4\n1b) 6\n1c) 8\n2) x"), { q1: "4; 6; 8", q2: "x" });
  assert.deepEqual(keyOf("1. 5\n2.\n7 a.m.\n3. 9"), { q1: "5", q2: "7 a.m.", q3: "9" });
  assert.deepEqual(keyOf("1. 5\n2.\n5g.\n3. 9"), { q1: "5", q2: "5g.", q3: "9" });
  assert.deepEqual(keyOf("1. 5\n2. The mass is\n5g.\n3. 9"), { q1: "5", q2: "The mass is\n5g.", q3: "9" });
  assert.deepEqual(keyOf("1. 5\n2. The mass is\n3g."), { q1: "5", q2: "The mass is\n3g." });
  assert.deepEqual(keyOf("1. The bag holds\n5g. of salt\n2. 4"), { q1: "The bag holds\n5g. of salt", q2: "4" });
  assert.deepEqual(keyOf("1a.\n4\n1b.\n6\n2a.\n7"), { q1: "4; 6", q2: "7" });
  assert.deepEqual(keyOf("1. 7\n1a. 4\n1b. 6"), { q1: "7\n1a. 4\n1b. 6" });
  assert.deepEqual(keyOf("1.\n1a. 4\n1b. 6"), { q1: "4; 6" });
  assert.deepEqual(keyOf("1. 3d - 5\n3d - 5\n2. 2a"), { q1: "3d - 5\n3d - 5", q2: "2a" });
});

test("GRADE-19: two question 1s are filled in order, or left when the key has only one", () => {
  const sections = [question("q1", ""), question("q2", ""), { ...question("q3", ""), number: 1 }, { ...question("q4", ""), number: 2 }];
  assert.deepEqual(W.repeatedNumbers(sections), [1, 2]);
  assert.deepEqual(W.repeatedNumbers(sections.slice(0, 2)), []);
  assert.deepEqual(keyOf("1. 4\n2. 5\n1. 6\n2. 7", sections), { q1: "4", q2: "5", q3: "6", q4: "7" });
  assert.deepEqual(keyOf("1. 4\n2. 5", sections), {});
  assert.deepEqual(keyOf("1a. 4\n1b. 6", sections), { q1: "4", q3: "6" });
  // A blank line for one of them keeps the other in its place; a missing line is said out loud.
  assert.deepEqual(keyOf("1.\n2. 5\n1. 6\n2. 7", sections), { q2: "5", q3: "6", q4: "7" });
  assert.deepEqual(W.unplacedNumbers("1.\n2. 5\n1. 6", sections), [2]);
  assert.deepEqual(W.unplacedNumbers("1. 4\n2. 5", sections.slice(0, 2)), []);
  assert.match(readFileSync("components/teacher-answer-key.tsx", "utf8"), /before confirming\." \+ repeatedNote/);
});

test("GRADE-18: each built-in lesson has its own practice and exit ticket", () => {
  const standards = bundle("lib/teacher-data.ts").standards.filter((s) => L.hasCuratedLesson(s));
  assert.equal(standards.length, 7);
  const seen = new Map();
  for (const s of standards) {
    const { practice, exit } = L.lessonContent(s);
    assert.equal(practice.length, 5, s.code);
    assert.equal(exit.length, 2, s.code);
    for (const { q, a } of [...practice, ...exit]) {
      assert.ok(q && a, s.code);
      assert.equal(seen.has(q), false, `${s.code} and ${seen.get(q)} share: ${q}`);
      seen.set(q, s.code);
    }
  }
  const text = (code) => JSON.stringify(L.lessonContent(standards.find((s) => s.code === code)));
  assert.doesNotMatch(text("4.NBT.A.2"), / − |subtract/i);
  assert.doesNotMatch(text("4.NBT.B.4"), /Compare/);
});

test("GRADE-18: every sum and difference printed in the arithmetic lesson is right", () => {
  const s = bundle("lib/teacher-data.ts").standards.find((x) => x.code === "4.NBT.B.4");
  const { practice, exit, phases } = L.lessonContent(s);
  const n = (t) => Number(t.replace(/,/g, ""));
  let checked = 0;
  for (const text of [...phases.map((p) => p.text), ...[...practice, ...exit].flatMap((x) => [x.a, x.q + " = " + x.a])])
    for (const [, a, op, b, c] of text.matchAll(/([\d,]*\d) ([−+]) ([\d,]*\d)(?:\.| and check\.)? = ([\d,]*\d)/g)) {
      if (c === "4,232") continue; // the mistake the student is asked to find
      assert.equal(op === "+" ? n(a) + n(b) : n(a) - n(b), n(c), `${a} ${op} ${b} = ${c}`);
      checked++;
    }
  assert.ok(checked >= 7, String(checked));
});
