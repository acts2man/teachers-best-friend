// "Plan your Next Unit" (Ricky, 13 Nov 2026): a lesson for a standard the class
// has NOT been tested on yet, aimed at heading off its most common errors so
// far. What reaches the AI is the chosen standard code(s), grade, framework,
// modality, duration and the class's common error-type COUNTS -- never a
// student name, id, answer or per-student score. Fails on origin/main, where
// there is no `nextunit` intent, no classCommonErrors, and no next-unit flow.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
function bundle(entry) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT,
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const G = bundle("lib/super-grid.ts");
const { buildPrompt } = bundle("lib/analyze-shared.ts");

const NOW = new Date(2026, 9, 28, 12);
const q = (id, standard, dok) => ({ id, number: 1, text: "", passage: "", answer: "", standard, secondary: "", skill: "", dok, alignment: 90, confidence: 90, level: "", reasoning: "", verified: true, excluded: false });
const r = (studentId, questionId, match, errorType = "") => ({ id: studentId + questionId, studentId, questionId, answer: "Alpha wrote 7", correct: false, match, misconception: "", confidence: 90, verified: true, errorType, finalAnswer: "7" });
// The class was tested only on 7.RP, with a few tagged errors.
const quiz = {
  id: "t1", classId: "c1", title: "Quiz", subject: "Math", grade: 7, framework: "California", createdAt: "2026-10-01T00:00:00Z", dateGiven: "2026-10-20",
  status: "Ready", source: "manual", targetStandards: [], answerKeyVerified: true, uploadIds: [],
  questions: [q("a", "7.RP.1", 2), q("b", "7.RP.2", 2), q("c", "7.RP.3", 1)],
  responses: [
    r("s1", "a", 25, "Sign Error"), r("s2", "a", 50, "Sign Error"),
    r("s1", "b", 50, "Other: forgot units"), r("s2", "b", 75, "Not on any list"),
    r("s1", "c", 100),
  ],
};
const w = {
  students: [{ id: "s1", classId: "c1", name: "Student Alpha" }, { id: "s2", classId: "c1", name: "Student Beta" }],
  assessments: [quiz], customStandards: [], sharedStandards: [], classes: [], lessons: [],
  settings: { teacherName: "", school: "", reduceMotion: false, schoolYear: 2026 },
};

test("classCommonErrors: the class's fixed-list error counts across the whole grid; no student data", () => {
  const grid = G.classSuperGrid(w, { id: "c1", gradingMode: "percentage" }, NOW);
  const errors = G.classCommonErrors(grid);
  assert.deepEqual(errors, [{ name: "Sign Error", count: 2 }, { name: "Other", count: 1 }], "fixed-list names + counts; 'Other: x' as 'Other'; off-list dropped");
  assert.doesNotMatch(JSON.stringify(errors), /Alpha|Beta|wrote|forgot units|s1|s2/);
  // Nothing tagged -> empty, and a next-unit lesson still generates (the UI says so).
  const empty = G.classCommonErrors(G.classSuperGrid({ ...w, assessments: [] }, { id: "c1", gradingMode: "percentage" }, NOW));
  assert.deepEqual(empty, []);
});

const lesson = (extra) =>
  buildPrompt({ mode: "lesson", standard: "7.G.1", grade: 7, framework: "California", text: "", duration: 15, modality: "Visual", ...extra }, w, [], true).task;

test("the prompt: a next-unit lesson for a new standard, aimed at the class's common errors; nothing forged", () => {
  const task = lesson({
    intent: "nextunit",
    alsoStandards: ["7.G.2"],
    errorTypes: [{ name: "Sign Error", count: 2 }, { name: "Other", count: 1 }],
  });
  assert.match(task, /teaches the NEXT unit's standard/);
  assert.match(task, /7\.G\.2 \(/, "the other next-unit standard by its catalog title");
  assert.match(task, /Sign Error \(2 answers\), Other \(1 answer\)/);
  assert.doesNotMatch(task, /Alpha|Beta|forgot units|s1|s2/, "no student data in the prompt");
  // Forged names/codes are dropped by buildPrompt.
  const forged = lesson({
    intent: "nextunit",
    alsoStandards: ["Alpha stumbled"],
    errorTypes: [{ name: "Alpha wrote 7", count: 3 }],
  });
  assert.doesNotMatch(forged, /Alpha|wrote 7/, "a code or error name not on the lists never gets in");
});

test("the lessons screen's next-unit request carries only codes + counts, never a student", () => {
  // The request lessonRequestBase builds for next unit (pinned to the source).
  const planning = readFileSync("components/teacher-planning.tsx", "utf8");
  const base = planning.slice(planning.indexOf("function lessonRequestBase()"), planning.indexOf("async function generateAI("));
  assert.match(base, /nextUnit\s*\n?\s*\?\s*\{[\s\S]*?intent: "nextunit" as const,\s*alsoStandards: nextUnitAlso,\s*errorTypes: classErrors,/);
  // The whole request base sends no student fields.
  assert.doesNotMatch(base, /studentId|\bstudents\b|answer|misconception|\.name\b/);
});
