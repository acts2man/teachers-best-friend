// GRADE-17: an AI-written lesson can print a wrong answer key. Plain arithmetic
// in it is worked out by the app, with no AI and nothing sent.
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
const { arithmeticSlip, lessonSlips } = bundle("lib/lesson-check.ts");
const slip = (q, a) => arithmeticSlip({ q, a });

test("a wrong result in the printed answer is named, with the right one", () => {
  for (const [q, a, said] of [
    ["What is 47 × 38?", "1,776", "47 × 38 is 1,786, not 1,776."],
    ["What is 47 × 38?", "47 × 38 = 1,776", "47 × 38 is 1,786, not 1,776."],
    ["3/4 + 1/2 = ?", "4/6", "3/4 + 1/2 is 1.25, not 4/6."],
    ["Find 7 − 12.", "5", "7 − 12 is −5, not 5."],
    ["Evaluate (2 + 3) × 4.", "(2 + 3) × 4 = 14.", "(2 + 3) × 4 is 20, not 14."],
    ["Find 1 1/2 + 2.", "3 1/4", "1 1/2 + 2 is 3.5, not 3 1/4."],
    ["10 ÷ 3 =", "3.5", "10 ÷ 3 is about 3.33333, not 3.5."],
    ["What is 47 x 38?", "47x38 = 1776", "47 × 38 is 1,786, not 1776."],
    ["What is 0 × −3?", "−3", "0 × −3 is 0, not −3."],
    ["What is 0.0002 × 2?", "0.04", "0.0002 × 2 is 0.0004, not 0.04."],
  ])
    assert.equal(slip(q, a), said, `${q} | ${a}`);
});

test("right answers, and anything that is not plain arithmetic, get no note", () => {
  for (const [q, a] of [
    ["What is 47 × 38?", "1,786"], ["What is 3/4 + 1/2?", "1 1/4"], ["What is 3/4 + 1/2?", "5/4"], ["What is 0.6 × 0.7?", ".42"],
    ["Share.", "10 ÷ 3 = 3.33"], ["Share.", "10 ÷ 3 = 3.3"], ["Share.", "47 ÷ 5 = 9 R 2"], ["Share.", "47 ÷ 5 = 9 remainder 2"], ["What is 47 ÷ 5?", "9 R 2"],
    ["Solve.", "2x + 3 = 11, so x = 4"], ["Solve.", "x + 3 = 7"], ["Expand.", "2(x + 3) = 2x + 6"], ["Expand.", "2 + 3 = 5x"], ["Powers.", "10^2 + 5 = 105"], ["Powers.", "2 + 3^2 = 11"],
    ["Regroup.", "24 + 13 = 24 + 10 + 3 = 37"], ["Run on.", "2 + 3 = 5 × 4 = 20"], ["Sale.", "20 − 5 = 15%"], ["Money.", "$3 + $4 = $7"], ["Percent.", "50% − 20 = 30"],
    ["Sam says 8 × 7 = 54. What went wrong?", "Sam wrote 8 × 7 = 54, but 8 × 7 = 56."], ["Estimate 48 × 21.", "1,000"], ["What is 48 × 21, to the nearest hundred?", "1,000"],
    ["What is 6 ÷ 2/3?", "9"], ["Divide.", "1/2 ÷ 1/4 = 2"], ["Share.", "17 ÷ 5 = 3 R2"], ["Share.", "17 ÷ 5 = 3r2"], ["Share.", "17 ÷ 5 = 3, remainder 2"], ["Share.", "17 ÷ 5 = 3 with 2 left over"],
    ["Add.", "47 + 38 = 90"], ["What is 100 ÷ 7?", "14"], ["Mixed.", "1 1/2 + 2 = 3½"], ["Mixed.", "1 + 2 = 3²"], ["Tens.", "30 + 30 = 6 tens"], ["Time.", "45 + 30 = 1 hour 15 minutes"],
    ["Times.", "3 x 4 + 2 = 14"], ["Times.", "3 (2 + 4) = 18"], ["Signs.", "negative 3 + 5 = 2"], ["Time.", "3:45 + 30 = 4:15"], ["Bullet.", "- 3 + 5 = 8"], ["Steps.", "Step 1 - 3 + 5 = 8"],
    ["Length.", "5 ft − 2 + 1 = 4 ft"], ["Find it.", "The mistake is 8 × 7 = 54"], ["Pages.", "3-5 = 3"], ["Mixed.", "1-1/2 + 1 = 2 1/2"], ["LaTeX.", "\\(2 + 2 = 5\\)"],
    ["Compare 3/4 and 1/2.", "3/4 > 1/2"], ["Ratio.", "3/4 = 6/8"], ["Which is larger, 5 − 2 or 4?", "4"], ["Date.", "On 12/22/2026"], ["Order.", "6 ÷ 2(1 + 2) = 9"],
    ["Write 5 + 3 in words.", "five plus three"], ["Read pages 3-5.", "3-5"], ["", ""], ["Decimals.", "1.5 + 2.25 = 3.75"], ["Fractions.", "2/3 × 3/4 = 6/12"], ["Fractions.", "1/2 + 1/3 = 3/6 + 2/6 = 5/6"],
  ])
    // Asked again as the bare sum the working starts with, where there is one.
    for (const asked of [q, `What is ${a.split("=")[0].trim()}?`]) assert.equal(slip(asked, a), "", `${asked} | ${a}`);
});

test("a sum printed wrong on purpose, or cut in two, gets no note", () => {
  for (const [q, a] of [
    ["Ana added 1/2 + 1/3 and got 2/5. What did she do?", "She added the tops and the bottoms: 1/2 + 1/3 = 2/5."],
    ["Which equation does not belong?", "5 + 3 = 9"], ["Which is false?", "3 + 4 = 8"],
    ["Maya worked out 6 × 7 = 48. Is Maya's work right?", "No. 6 × 7 = 48 is not balanced."],
    ["Name a misconception.", "Adding instead: 3 × 4 = 7"],
    ["What is 6 × 14?", "6 × 10 +\n6 × 4 = 84"], ["What is 6 × 14?", "6 × 10\n+ 6 × 4 = 84"], ["What is 6 × 10 plus 6 × 4?", "6 × 10 and 6 × 4 = 84"],
    ["Add 3 and 5.", "– 3 + 5 = 8"], ["Add 3 and 5.", "− 3 + 5 = 8"], ["Add 2 1/2 and 1/2.", "2 and 1/2 + 1/2 = 3"], ["Start at 10. Take 3, 2 and 1.", "10 − 3 = 7, − 2 − 1 = 4"],
    ["Add 1 1/2 and 1.", "1–1/2 + 1 = 2 1/2"], ["Share 499 by 7.", "499 ÷ 7 = 70"], ["Share 240,000 by 7.", "240,000 ÷ 7 = 34,300"],
    ["What is 240,000 ÷ 7?", "34,300"], ["What is 47 + 38?", "90"], ["What is 100 ÷ 20/4?", "1.25"], ["What is 3 × 4?", "- 12"], ["6 × __ = 42", "7"], ["(2) −3 + 5", "2"], ["What is 12 + ? = 20", "8"], ["8 + 5 = __ + 6", "7"],
    ["A car goes 7 miles in 3 minutes. How far in 10?", "7 ÷ 3 = 2.33, 2.33 × 10 = 23.33"], ["Tia worked left to right on 8 + 2 × 5. What did she get?", "8 + 2 × 5 = 50"],
    ["What is 6 × 14? Use 6 × 10 and 6 × 4.", "6 × 10 and then 6 × 4 = 84"], ["What is 5 more than 3 × 4?", "17"], ["Solve 3 × 4 two ways.", "12"], ["What is 48 × 21, to the nearest hundred?", "1,000"],
  ])
    assert.equal(slip(q, a), "", `${q} | ${a}`);
});

test("a lesson's slips say which section and question", () => {
  assert.deepEqual(lessonSlips({ practice: [{ q: "What is 2 + 2?", a: "4" }, { q: "What is 6 × 7?", a: "48" }], exit: [{ q: "What is 9 − 4?", a: "6" }] }), [
    { section: "practice", index: 1, slip: "6 × 7 is 42, not 48." },
    { section: "exit", index: 0, slip: "9 − 4 is 5, not 6." },
  ]);
});

test("every built-in lesson is free of slips", () => {
  const L = bundle("lib/teacher-lessons.ts");
  for (const s of bundle("lib/teacher-data.ts").standards) if (L.hasCuratedLesson(s)) assert.deepEqual(lessonSlips(L.lessonContent(s)), [], s.code);
});

test("long text is read at once, whatever is in it", () => {
  const start = performance.now();
  for (const text of ["5 + ".repeat(500) + "5", "(".repeat(2000), "5 ".repeat(1000), "1,".repeat(1000), "= 5 + 5 ".repeat(250), "5 + 5 = 11 ".repeat(200)]) {
    slip(text, text);
    slip("What is " + text + "?", text);
  }
  assert.ok(performance.now() - start < 500, String(performance.now() - start));
});
