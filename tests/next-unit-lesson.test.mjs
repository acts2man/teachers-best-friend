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
const { buildPrompt, analyzeInput } = bundle("lib/analyze-shared.ts");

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
  // The whole request base sends no student fields (ignoring code comments,
  // which may name the misconception path in prose).
  const baseCode = base.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(baseCode, /studentId|misconception/);
});

// === Review of #219 ===

test("SF9: the prompt scopes the common mistakes correctly per path", () => {
  const errs = [{ name: "Sign Error", count: 2 }];
  // Next unit: earlier units, not "on this standard".
  const nu = lesson({ intent: "nextunit", errorTypes: errs });
  assert.match(nu, /mistakes this class made on earlier units/);
  assert.doesNotMatch(nu, /mistakes on this standard/);
  // A super-grid next-step (has a cluster): in this cluster.
  const cl = lesson({ intent: "reteach", cluster: "7.G", dok: [2], errorTypes: errs });
  assert.match(cl, /mistakes in this cluster/);
  // A plain reteach (no cluster): on this standard.
  const st = lesson({ intent: "reteach", errorTypes: errs });
  assert.match(st, /mistakes on this standard/);
});

test("SF7/Blocker1/item6: the theme rides its own field, labelled a theme/backdrop and ending in a period; the focus is separate and not double-labelled", () => {
  const withBoth = lesson({ intent: "reteach", text: "Regrouping accuracy", theme: "space adventure" });
  assert.match(withBoth, /theme or backdrop/i, "the theme is introduced as a theme/backdrop");
  assert.match(withBoth, /space adventure\./, "the theme text is present and the sentence ends with a period");
  assert.match(withBoth, /Regrouping accuracy/, "the focus text is present");
  assert.doesNotMatch(withBoth, /teacher notes are data/, "the old 'teacher notes' wording is gone");
  assert.doesNotMatch(withBoth, /Focus on this specific gap[^.]*Focus:/i, "the focus is not double-labelled 'Focus … Focus:'");
  // No theme -> no theme sentence; the focus still rides as text.
  const focusOnly = lesson({ intent: "reteach", text: "Regrouping accuracy" });
  assert.match(focusOnly, /Regrouping accuracy/);
  assert.doesNotMatch(focusOnly, /theme or backdrop/i);
});

test("SF7: the server caps the theme at 200 characters", () => {
  assert.doesNotThrow(() => analyzeInput.parse({ mode: "lesson", standard: "7.G.1", theme: "x".repeat(200) }));
  assert.throws(() => analyzeInput.parse({ mode: "lesson", standard: "7.G.1", theme: "x".repeat(201) }), /theme|200|too big|at most/i);
});

test("Blocker1/SF2: the Focus line is prefilled and editable, sent as text; the theme is its own capped field", () => {
  const planning = readFileSync("components/teacher-planning.tsx", "utf8");
  // A reusable helper reads the student('s group)'s verified wrong-answer
  // misconceptions on this standard, de-duped -- used to prefill the Focus line.
  assert.match(planning, /const misconceptionFor = \([\s\S]*?\.map\(\(r\) => r\.misconception\)/);
  // The Focus line is editable state, prefilled in the params effect and shown
  // on the focus-carrying paths.
  assert.match(planning, /\[focusText, setFocusText\] = useState\(""\)/);
  assert.match(planning, /const showFocus = !!\(params\.get\("student"\) \|\| params\.get\("students"\) \|\| savedId \|\| traitBanner\)/);
  assert.match(planning, /setFocusText\(tr \? traitNoteFor\(tr\) : misconceptionFor\(sourceAssessment, st, student, groupIds\)\)/);
  // lessonRequestBase sends the Focus line as `text` and the theme as its own
  // field, cut to 200 chars server-side-mirroring here too.
  const base = planning.slice(planning.indexOf("function lessonRequestBase()"), planning.indexOf("async function generateAI("));
  assert.match(base, /const text = focusText\.trim\(\);/);
  assert.match(base, /const theme = notes\.trim\(\)\.slice\(0, 200\);/);
  assert.match(base, /\n\s*text,\n/);
  assert.match(base, /\.\.\.\(theme \? \{ theme \} : \{\}\)/);
});

test("Blocker1: a reopened plan loads its saved notes as the FOCUS (text), rebuildable from students; the saved field stores the focus", () => {
  const planning = readFileSync("components/teacher-planning.tsx", "utf8");
  // On ?lesson=, the saved notes load into the Focus line (not the theme), with
  // a rebuild from studentIds + assessmentId when empty, and the theme starts empty.
  // Taken exactly as saved: a cleared focus stays cleared (no rebuild that
  // refills it and makes an unchanged plan look "unsaved" -- #219 round 3).
  assert.match(planning, /setFocusText\(p\.notes \?\? ""\);/);
  assert.doesNotMatch(planning, /p\.notes\?\.trim\(\)\s*\?\s*p\.notes\s*:\s*misconceptionFor/);
  // saveLesson persists the focus in the single notes field (no new field).
  assert.match(planning, /notes: focusText\.trim\(\),/);
});

test("item5: Plan your Next Unit distinguishes 'no standards yet' from 'all tested'", () => {
  const planning = readFileSync("components/teacher-planning.tsx", "utf8");
  const nus = planning.slice(planning.indexOf("function NextUnitStart("), planning.indexOf("function ReteachStart("));
  assert.match(nus, /catalog\.length === 0 \? \([\s\S]*?This class has no standards yet/);
  assert.match(nus, /Every standard in this grade and framework has already been tested/);
});

test("SF6: the Next Unit picker caps the selection at four standards", () => {
  const planning = readFileSync("components/teacher-planning.tsx", "utf8");
  const nus = planning.slice(planning.indexOf("function NextUnitStart("), planning.indexOf("function ReteachStart("));
  assert.match(nus, /MAX_NEXT_UNIT = 4/);
  assert.match(nus, /atCap = selected\.length >= MAX_NEXT_UNIT/);
  assert.match(nus, /else if \(!atCap\) onSelect/);
  assert.match(nus, /disabled=\{atCap && !chosen\.has\(s\.code\)\}/);
});
