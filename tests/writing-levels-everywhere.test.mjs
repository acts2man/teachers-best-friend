// A writing score reads at its rubric's level in a student's history, as it does
// on the class card (Troy, 22 Dec 2026: "Match the rubric everywhere"). Before,
// 2 of 4 was Approaching on the card and 50%, Beginning, in the history.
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
const R = bundle("lib/rubric-evidence.ts");
const D = bundle("lib/teacher-data.ts");
const M = bundle("lib/teacher-metrics.ts");
const W = bundle("lib/teacher-workflow.ts");
const L = bundle("lib/mastery-levels.ts");
const A = bundle("lib/teacher-class-analysis.ts");
const { studentReportHtml } = bundle("lib/student-report.ts");

const CODE = "W.4.2";
const DATES = ["2026-10-01", "2026-10-08", "2026-10-15"];
/** A writing test on one trait, each student's confirmed score out of `max`. */
const writing = (id, scores, max = 4, extra = {}) => ({
  id, classId: "c", classIds: [], title: "Essay " + id, elaArea: "writing", subject: "ELA", grade: 4, framework: "CCSS",
  questions: [], uploadIds: [], targetStandards: [CODE], answerKeyVerified: true, status: "Ready",
  createdAt: "2026-09-01T12:00:00Z", dateGiven: DATES[Number(id.slice(1)) % 3],
  rubric: [{ id: "trait", name: "Ideas", max, descriptor: "", standard: CODE }],
  responses: Object.entries(scores).map(([studentId, rubricScore]) => ({
    id: studentId + id, studentId, questionId: "trait", answer: "", rubricScore,
    match: Math.round((rubricScore / max) * 100), correct: rubricScore === max, verified: true, confidence: 100,
  })),
  ...extra,
});
const learner = (id) => ({ id, classId: "c", name: "Learner " + id, evidence: [], notes: "", color: "#000" });
/** Students with their history built the way the app builds it. */
const graded = (ids, tests) => tests.reduce((students, a) => D.reconcileEvidence(students, a), ids.map(learner));
const threeOf = (score, max = 4) => ["t0", "t1", "t2"].map((id) => writing(id, { s: score }, max));

test("every rubric score has the same level on the class card and in the history", () => {
  for (const max of [4, 5, 6])
    for (let score = 0; score <= max; score++) {
      const tests = threeOf(score, max);
      const [s] = graded(["s"], tests);
      const card = L.rubricLevel(score, max).level;
      assert.equal(D.masteryStatus(s, CODE, tests), card, `${score} of ${max}`);
      assert.equal(W.standardHeadline({ assessments: tests }, s, CODE).level, card, `${score} of ${max}, headline`);
      assert.equal(M.performanceBands([s], [{ code: CODE }], tests).find((b) => b.students.length).name, card, `${score} of ${max}, group`);
    }
});

test("2 of 4 is Approaching, shown as 2.0 / 4, and is not sent for reteaching", () => {
  const tests = threeOf(2);
  const [s] = graded(["s"], tests);
  assert.equal(s.evidence[0].score, 50, "what is stored does not change");
  assert.equal(D.masteryStatus(s, CODE, tests), "Approaching");
  assert.equal(R.scoreText(R.standardScore(s, CODE, tests)), "2.0 / 4");
  assert.equal(W.evidenceShown({ assessments: tests }, "s", s.evidence[0]).text, "2.0 / 4");
  assert.equal(D.priorities([s], [{ code: CODE }], tests).length, 0);
  assert.deepEqual(W.progressOverTime(s, tests).map((p) => [p.score, p.rubric]), [[60, true], [60, true], [60, true]], "Overall progress");
  assert.equal(M.sharedGapGroups([s], [{ code: CODE }], tests).length, 0);
  const html = studentReportHtml(
    { assessments: tests, students: [s], customStandards: [], sharedStandards: [], settings: {} },
    { id: "c", name: "C", grade: 4 }, s, { standards: [CODE], now: new Date("2026-12-01T12:00:00") },
  ).html;
  assert.match(html, /2\.0 \/ 4 · Approaching/);
});

test("the two scales meet at every cut, and the level never changes on the way across", () => {
  assert.deepEqual([0, 1, 2, 2.5, 3, 3.5, 4].map(R.rubricPercent), [0, 30, 60, 70, 80, 90, 100]);
  for (let i = 0; i <= 400; i++) assert.equal(L.masteryLevel(R.rubricPercent(i / 100)).level, L.masteryLevel4(i / 100).level, String(i / 100));
});

test("rubric scores average as 0–4, for a student and for a class", () => {
  const tests = [writing("t0", { s: 1 }), writing("t1", { s: 2 }), writing("t2", { s: 3 })];
  const [s] = graded(["s"], tests);
  assert.equal(R.scoreText(R.standardScore(s, CODE, tests)), "2.0 / 4");
  assert.equal(D.masteryStatus(s, CODE, tests), "Approaching");
  // One essay, 1 of 4 and 3 of 4 on two standards: Overall and Overall progress agree.
  const uneven = writing("t0", { s: 1 });
  uneven.rubric.push({ id: "two", name: "Focus", max: 4, descriptor: "", standard: "W.4.4" });
  uneven.responses.push({ ...uneven.responses[0], id: "x", questionId: "two", rubricScore: 3, match: 75 });
  const [u] = graded(["s"], [uneven]);
  assert.equal(R.scoreText(M.overallScore(u, [{ code: CODE }, { code: "W.4.4" }], [uneven])), "2.0 / 4");
  assert.equal(W.progressOverTime(u, [uneven])[0].score, 60);
  const one = [writing("t0", { a: 1, b: 2, c: 3 })];
  assert.equal(R.scoreText(D.classScore(graded(["a", "b", "c"], one), CODE, one)), "2.0 / 4");
  assert.equal(L.masteryLevel(D.classMastery(graded(["a", "b", "c"], one), CODE, one)).level, A.writingClassAnalysis(one[0], graded(["a", "b", "c"], one))[0].level.level);
});

test("averaged with percentages, Approaching and Approaching is never Beginning, and the screen says how", () => {
  const tests = [writing("t0", { s: 2 }), writing("t1", { s: 2 })];
  const [w] = graded(["s"], tests);
  const s = { ...w, evidence: [...w.evidence, { id: "m", standard: CODE, score: 65, date: "2026-10-20", source: "Check-in" }] };
  assert.equal(D.masteryStatus(s, CODE, tests), "Approaching");
  assert.deepEqual(W.standardHeadline({ assessments: tests }, s, CODE), { kind: "percent", percent: 62, mixed: true });
  assert.match(readFileSync("components/teacher-insights.tsx", "utf8"), /A 0–4 score counts at its rubric\s+level here: a 2 as 60%/);
});

test("a Standards-Based test reads by its 0–4 scores in the history, as on its class card", () => {
  const sbg = (id, date, matches) => ({
    ...writing(id, {}), elaArea: undefined, subject: "Math", rubric: undefined, gradingMode: "sbg", dateGiven: date,
    questions: matches.map((_, i) => ({ id: "q" + i, number: i + 1, text: "", standard: CODE, verified: true, excluded: false, dok: 1, costa: 1 })),
    responses: matches.map((match, i) => ({ id: id + i, studentId: "s", questionId: "q" + i, answer: "", match, correct: match === 100, verified: true, confidence: 100 })),
  });
  for (const [matches, text, level] of [
    [[25], "1.0 / 4", "Beginning"], [[50], "2.0 / 4", "Approaching"], [[75], "3.0 / 4", "Proficient"], [[75, 100], "3.5 / 4", "Exceeding"],
    [[...Array(9).fill(100), ...Array(11).fill(75)], "3.5 / 4", "Exceeding"], // 3.45, stored as 86
  ]) {
    const tests = DATES.map((d, i) => sbg("m" + i, d, matches));
    const [s] = graded(["s"], tests);
    assert.equal(s.evidence[0].score, Math.round(matches.reduce((x, y) => x + y, 0) / matches.length), "what is stored does not change");
    assert.equal(R.scoreText(R.standardScore(s, CODE, tests)), text);
    assert.equal(D.masteryStatus(s, CODE, tests), level);
    assert.equal(W.standardHeadline({ assessments: tests }, s, CODE).level, level);
    assert.equal(A.classAnalysis(tests[0], [s], [{ code: CODE }])[0].byLevel[level].length, 1, "the class card");
    assert.equal(M.performanceBands([s], [{ code: CODE }], tests).find((b) => b.students.length).name, level);
  }
  // Writing and math on one standard are both 0–4, so they average as 0–4.
  const both = [writing("t0", { s: 2 }), sbg("m1", DATES[1], [75])];
  const [b] = graded(["s"], both);
  assert.equal(R.scoreText(R.standardScore(b, CODE, both)), "2.5 / 4");
});

test("percentage records, and a question test on a writing standard, read as before", () => {
  const s = { ...learner("s"), evidence: DATES.map((date, i) => ({ id: "e" + i, assessmentId: "m", standard: CODE, score: 50, date, source: "T" })) };
  for (const a of [{ elaArea: "reading" }, { gradingMode: "percentage", elaArea: undefined }, { elaArea: undefined }]) {
    const tests = [writing("m", { s: 2 }, 4, a)];
    assert.equal(D.mastery(s, CODE, tests), 50);
    assert.equal(D.masteryStatus(s, CODE, tests), "Beginning");
  }
  assert.equal(D.mastery(s, CODE, []), 50, "a test that is gone: the percentage it always was");
});

test("a standard the class's list does not have is named, not dropped in silence", () => {
  const q = (id, standard, extra = {}) => ({ id, number: 1, text: "", standard, verified: true, excluded: false, dok: 1, costa: 1, ...extra });
  const a = { ...writing("t0", {}), elaArea: undefined, questions: [q("a", "X.1"), q("b", "Z.9"), q("c", "Z.9"), q("d", "Y.8", { excluded: true })] };
  const missing = A.standardsNotListed(a, [{ code: "X.1" }]);
  assert.deepEqual(missing, [{ code: "Z.9", questions: 2 }]);
  assert.match(A.notListedNote(missing), /^Not included: 2 questions on Z\.9\. This standard is not in this class's list\./);
  assert.equal(A.notListedNote(A.standardsNotListed(a, [{ code: "X.1" }, { code: "Z.9" }])), "");
  assert.match(A.classAnalysisReport(a, [], A.notListedNote(missing)), /Not included: 2 questions on Z\.9/);
});
