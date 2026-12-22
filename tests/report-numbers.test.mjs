// Numbers and wording a teacher reads on a test's screens and reports (the
// December 2026 readiness audit). Each case below was wrong on main first.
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
const W = bundle("lib/teacher-workflow.ts");
const { reconcileEvidence, withRecordedDate, mastery } = bundle("lib/teacher-data.ts");

const C = bundle("lib/teacher-class-analysis.ts");

const CODE = "4.NF.A.1";
const question = (n, extra = {}) => ({
  id: "q" + n, number: n, text: "Question " + n, answer: "12", standard: CODE, dok: 2, costa: 2,
  verified: true, excluded: false, confidence: 95, ...extra,
});
const answer = (studentId, questionId, match, extra = {}) => ({
  id: studentId + questionId, studentId, questionId, answer: "12", finalAnswer: "12",
  match, correct: match === 100, confidence: 95, verified: true, misconception: "", ...extra,
});
const assessment = (questions, responses = [], extra = {}) => ({
  id: "t1", classId: "c1", classIds: [], title: "Unit 1 test", grade: 4, subject: "Math", framework: "CCSS",
  answerKeyVerified: true, questions, responses, uploadIds: [], targetStandards: [CODE],
  createdAt: "2026-09-08T15:00:00.000Z", dateGiven: "2026-09-10", status: "Ready", ...extra,
});
const learner = (id, evidence = [], classId = "c1") => ({ id, classId, name: "Learner " + id, evidence, notes: "", color: "#000" });

test("evidence is dated by the day the test was given, so an unrelated save never moves mastery", () => {
  const newer = [["2026-10-01", 60], ["2026-11-01", 65], ["2026-12-01", 65]].map(([date, score], i) => ({
    id: "e" + i, assessmentId: "other" + i, standard: CODE, score, date, source: "Test " + i,
  }));
  const a = assessment([question(1)], [answer("s1", "q1", 100)]);
  const first = reconcileEvidence([learner("s1", newer)], a);
  assert.equal(first[0].evidence.find((e) => e.assessmentId === "t1").date, "2026-09-10");
  const before = mastery(first[0], CODE);
  const renamed = reconcileEvidence(first, { ...a, title: "Unit 1 test (renamed)" });
  assert.equal(renamed[0].evidence.find((e) => e.assessmentId === "t1").date, "2026-09-10");
  assert.equal(mastery(renamed[0], CODE), before);
  assert.equal(before, 63, "the latest three are October, November and December, not the September 100%");
});

test("changing the date given moves the evidence with it; writing traits are dated the same way", () => {
  const a = assessment([question(1)], [answer("s1", "q1", 100)]);
  const moved = reconcileEvidence([learner("s1")], { ...a, dateGiven: "2026-10-20" });
  assert.equal(moved[0].evidence[0].date, "2026-10-20");
  const writing = assessment([], [answer("s1", "trait", 75, { rubricScore: 3 })], {
    rubric: [{ id: "trait", name: "Ideas", max: 4, standard: "W.4.1" }],
  });
  assert.equal(reconcileEvidence([learner("s1")], writing)[0].evidence[0].date, "2026-09-10");
});

test("a points total split over any number of questions is still that total, on screen and in the gradebook", () => {
  for (const total of [10, 20, 25, 50, 100])
    for (let n = 1; n <= 60; n++) {
      const questions = Array.from({ length: n }, (_, i) => question(i + 1));
      const a = assessment(questions, questions.map((q) => answer("s1", q.id, 100)), { pointsPossible: total });
      assert.equal(W.totalPoints(a), total, n + " questions, " + total + " points");
      const review = W.studentReview(a, "s1");
      assert.deepEqual([review.pointsEarned, review.pointsPossible, review.score], [total, total, 100]);
    }
  const three = assessment([1, 2, 3].map((n) => question(n)), [1, 2, 3].map((n) => answer("s1", "q" + n, 100)), { pointsPossible: 10 });
  assert.equal(W.questionPoints(three, three.questions[0]), 3.33, "a question still shows to two decimals");
  assert.match(W.gradebookCsv(three, [learner("s1")]), /Points \(of 10\)/);
  // Saving the Edit dialog without touching the total never respreads points.
  const saved = W.editAssessmentMeta(three, "New title", W.parsePointsTotal(String(W.totalPoints(three))));
  assert.equal(saved.questions, three.questions);
});

test("a score is called Confirmed only when the teacher confirmed every answer", () => {
  const qs = [question(1), question(2)];
  const clean = { verified: false, method: "Exact", confidence: 98 };
  const unconfirmed = assessment(qs, [answer("s1", "q1", 100, clean), answer("s1", "q2", 100, clean)]);
  const review = W.studentReview(unconfirmed, "s1");
  assert.equal(review.complete, true, "clean matches still count on their own (Michael's rule, unchanged)");
  const text = W.studentReport(unconfirmed, learner("s1"));
  assert.match(text, /Review: 0 of 2 answers confirmed\nEvery answer graded · 2 matched your key and not confirmed by you: 100% · 2\/2 points/);
  assert.doesNotMatch(text, /Confirmed ass/);
  const confirmed = assessment(qs, [answer("s1", "q1", 100), answer("s1", "q2", 0)]);
  assert.match(W.studentReport(confirmed, learner("s1")), /\nConfirmed assignment score: 50% · 1\/2 points/);
  const partial = assessment(qs, [answer("s1", "q1", 100)]);
  assert.match(W.studentReport(partial, learner("s1")), /\nProvisional · graded answers only: 100%/);
});

test("the text report of a Standards-Based test reads 0-4, like the screen, never a percentage or points", () => {
  const a = assessment([question(1), question(2)], [answer("s1", "q1", 75), answer("s1", "q2", 50)], { gradingMode: "sbg" });
  const text = W.studentReport(a, learner("s1"));
  assert.match(text, /Confirmed assignment score: 2\.5 out of 4 · Approaching/);
  assert.match(text, /4\.NF\.A\.1: 2\.5 out of 4 average/);
  assert.doesNotMatch(text.split("COGNITIVE DEMAND")[0], /%|points/);
});

test("a shared test's class analysis and lesson focus count only this class's students", () => {
  const wrong = { correct: false, answer: "7", errorType: "Conceptual Gap" };
  const a = assessment([question(1)], [
    answer("s1", "q1", 100),
    answer("x1", "q1", 0, wrong),
    answer("x2", "q1", 0, wrong),
  ], { classIds: ["c2"] });
  const mine = [learner("s1")];
  assert.equal(C.assessmentErrorTypes(a, mine).length, 1, "the whole test does hold the other class's errors");
  const own = C.forStudents(a, mine);
  assert.deepEqual(C.assessmentErrorTypes(own, mine), []);
  assert.deepEqual(C.lessonFocus(own, CODE, [2]).errorTypes, []);
  assert.equal(a.responses.length, 3, "the saved test is not touched");
});

test("a saved plan counts only students still on the roster, and never turns whole-class", () => {
  const { lessonAudience } = bundle("lib/teacher-lessons.ts");
  const roster = [{ id: "s1" }, { id: "s2" }];
  assert.equal(lessonAudience({ studentIds: [] }, roster), "Whole class");
  assert.equal(lessonAudience({ studentIds: ["s1", "s2"] }, roster), "2 students");
  assert.equal(lessonAudience({ studentIds: ["s1", "gone"] }, roster), "1 student");
  assert.equal(lessonAudience({ studentIds: ["gone"] }, roster), "Student no longer on your roster");
});

test("partial credit adds up to the points the teacher gave, and to the gradebook's columns", () => {
  // [total, questions]: 1 point given on every question, stored as a whole percent.
  for (const [total, n] of [[15, 8], [15, 13], [30, 17]]) {
    const questions = Array.from({ length: n }, (_, i) => question(i + 1));
    const base = assessment(questions, [], { pointsPossible: total });
    const match = Math.round((1 / W.questionPoints(base, questions[0])) * 100);
    const a = { ...base, responses: questions.map((q) => answer("s1", q.id, match)) };
    const columns = W.roundPoints(a.responses.reduce((sum, r) => sum + W.pointsEarned(a, r), 0));
    assert.deepEqual([W.studentReview(a, "s1").pointsEarned, columns], [n, n], n + " questions of " + total + " points");
  }
  // Fractions of a point: half credit, and the percentage it comes to.
  for (const [total, full, half, points, percent] of [[30, 3, 4, 21.43, 71], [5, 10, 10, 3.75, 75], [10, 1, 5, 5.83, 58], [10, 0, 40, 5, 50], [100, 0, 9, 50, 50]]) {
    const questions = Array.from({ length: full + half }, (_, i) => question(i + 1));
    const a = assessment(questions, questions.map((q, i) => answer("s1", q.id, i < full ? 100 : 50)), { pointsPossible: total });
    const review = W.studentReview(a, "s1");
    assert.deepEqual([review.pointsEarned, review.score], [points, percent], full + " full and " + half + " half of " + total);
  }
  // 2 of 3 is stored as 67% and reads back as 2, not 2.01.
  const q = question(1, { points: 3 });
  assert.equal(W.pointsEarned(assessment([q], []), answer("s1", "q1", 67)), 2);
});

test("a test with no date given keeps each record's own date, and a later paper does not move the class", () => {
  const old = assessment([question(1)], [answer("s1", "q1", 85), answer("s2", "q1", 60)], { createdAt: "2026-09-08T15:00:00.000Z" });
  delete old.dateGiven;
  const has = { ...learner("s1"), evidence: [{ id: "e", assessmentId: old.id, standard: CODE, score: 85, date: "2026-10-01", source: "T" }] };
  const [first, second] = reconcileEvidence([has, learner("s2")], old);
  assert.equal(first.evidence[0].date, "2026-10-01");
  assert.equal(second.evidence[0].date, "2026-10-01", "a first late paper takes the day the class's records carry");
  const other = { ...learner("s3"), evidence: [{ ...has.evidence[0], date: "2026-10-05" }] };
  assert.equal(reconcileEvidence([has, other, learner("s2")], old)[2].evidence[0].date, "2026-09-08", "records that disagree: the day the test was created");
  const elsewhere = { ...has, id: "s4", classId: "other" };
  assert.equal(reconcileEvidence([elsewhere, learner("s2")], old)[1].evidence[0].date, "2026-09-08", "another class's date is not this class's");
  assert.equal(reconcileEvidence([learner("s2")], old)[0].evidence[0].date, "2026-09-08", "no records at all: the same");
  const [moved] = reconcileEvidence([has], { ...old, dateGiven: "2026-11-02" });
  assert.equal(moved.evidence[0].date, "2026-11-02", "a date the teacher sets still moves it");
});

test("editing the key of an undated test does not lose the date its records carry", () => {
  const old = assessment([question(1)], [answer("s1", "q1", 85)]);
  delete old.dateGiven;
  const has = { ...learner("s1"), evidence: [{ id: "e", assessmentId: old.id, standard: CODE, score: 85, date: "2026-10-05", source: "T" }] };
  const edited = withRecordedDate([has], { ...old, answerKeyVerified: false });
  assert.equal(edited.dateGiven, "2026-10-05");
  const cleared = reconcileEvidence([has], edited);
  assert.equal(cleared[0].evidence.length, 0);
  assert.equal(reconcileEvidence(cleared, { ...edited, answerKeyVerified: true })[0].evidence[0].date, "2026-10-05");
  const mixed = [has, { ...learner("s2"), evidence: [{ ...has.evidence[0], date: "2026-10-09" }] }];
  assert.equal(withRecordedDate([has], old).dateGiven, undefined, "any other save leaves the date unrecorded");
  assert.equal(withRecordedDate(mixed, { ...old, answerKeyVerified: false }).dateGiven, undefined, "records that disagree are left alone");
  assert.equal(withRecordedDate([has], { ...old, dateGiven: "2026-09-01" }).dateGiven, "2026-09-01");
});

test("nor the date of either class, when classes sharing it have different ones", () => {
  const old = assessment([question(1)], [answer("s1", "q1", 85), answer("s2", "q1", 85)], { classIds: ["c2"] });
  delete old.dateGiven;
  const dated = (id, classId, date) => ({ ...learner(id), classId, evidence: [{ id: "e" + id, assessmentId: old.id, standard: CODE, score: 85, date, source: "T" }] });
  const c1 = learner("s1").classId;
  const again = (students, a) => {
    const edited = withRecordedDate(students, { ...a, answerKeyVerified: false });
    const back = reconcileEvidence(reconcileEvidence(students, edited), { ...edited, answerKeyVerified: true });
    return back.map((s) => s.evidence[0].date);
  };
  const students = [dated("s1", c1, "2026-09-30"), dated("s2", "c2", "2026-11-04")];
  assert.deepEqual(again(students, { ...old, classDates: { c2: "2026-11-04" } }), ["2026-09-30", "2026-11-04"], "one day set by the teacher");
  assert.deepEqual(again(students, old), ["2026-09-30", "2026-11-04"], "neither recorded");
  assert.deepEqual(again([dated("s1", c1, "2026-09-30"), dated("s2", "c2", "2026-09-30")], old), ["2026-09-30", "2026-09-30"]);
});

test("the first typed answer dates the test, through the one save every other path uses", () => {
  const src = readFileSync("components/teacher-assessments.tsx", "utf8");
  assert.match(src, /await saveAssessment\(next, "Response confirmed"\)/);
  assert.equal((src.match(/reconcileEvidence\(/g) ?? []).length, 1, "a new direct save must date the test too");
  const scan = readFileSync("components/teacher-scan.tsx", "utf8");
  assert.equal((scan.match(/withFirstWorkDated\(chosen!?, \{/g) ?? []).length, 2);
});

test("a name that looks like a formula reaches the spreadsheet as text", () => {
  const a = assessment([question(1)], []);
  const csv = W.gradebookCsv(a, [{ ...learner("s1"), name: '=HYPERLINK("http://x","y")' }, { ...learner("s2"), name: "Ana-Maria" }]);
  assert.match(csv, /\n"'=HYPERLINK/);
  assert.match(csv, /\n"Ana-Maria"/);
  const { plainCell } = bundle("lib/csv-safe.ts");
  assert.deepEqual(["@x", "+cmd", "-2", -2, "-3.5%", null].map(plainCell), ["'@x", "'+cmd", "-2", "-2", "-3.5%", ""]);
});

test("every spreadsheet download guards its text", () => {
  for (const file of ["components/teacher-insights.tsx", "components/teacher-assessments.tsx", "lib/teacher-workflow.ts", "lib/account-export.ts"])
    assert.match(readFileSync(file, "utf8"), /plainCell\((s\.name|x|value)\)/, file);
});
