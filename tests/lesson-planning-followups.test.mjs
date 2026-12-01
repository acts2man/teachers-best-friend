// Lesson-planning follow-ups (Ricky, 7 and 13 Nov 2026). Each assertion here
// fails on origin/main, where: the teaching-approach switch was a standalone
// control in the lesson settings; the DOK-grid/data-driven entry had an
// up-front approach menu; the page framed itself as "start from the super grid
// or from scratch"; the free-text field asked "What did you notice in the
// student's work?"; "Plan the next lesson" navigated straight to
// ?standard=; and the classroom switcher was never locked while a lesson
// generated.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const planning = readFileSync("components/teacher-planning.tsx", "utf8");
const app = readFileSync("components/teacher-app.tsx", "utf8");
const insights = readFileSync("components/teacher-insights.tsx", "utf8");

// --- Item 1: the Teaching Approach switch lives inside the Lesson Flow section
test("item 1: the Visual/Hands-on/Auditory switch is in the Lesson Flow section, not a standalone control", () => {
  const flow = planning.slice(planning.indexOf('<TabsContent value="lesson">'), planning.indexOf('<TabsContent value="visual">'));
  assert.match(flow, /<label className="eyebrow">Teaching Approach<\/label>/, "labelled Teaching Approach, inside Lesson Flow");
  assert.match(flow, /<Tabs value=\{modality\} onValueChange=\{setModality\}>/, "the modality switch is here");
  // The studio-controls aside no longer carries the standalone switch.
  const controls = planning.slice(planning.indexOf('studio-controls panel'), planning.indexOf('lesson-workspace'));
  assert.doesNotMatch(controls, /<Tabs value=\{modality\} onValueChange=\{setModality\}>/, "the standalone switch is gone from the settings");
  assert.doesNotMatch(controls, /<label>Teaching approach<\/label>/);
});

// --- Item 2: the DOK-grid / data-driven entry generates all three approaches,
// no up-front menu.
test("item 2: the pre-generation panel says it generates three approaches and has no approach menu", () => {
  const rs = planning.slice(planning.indexOf("function ReteachStart("), planning.indexOf("function NextUnitStart(") === -1 ? planning.length : planning.indexOf("function NextUnitStart("));
  // NextUnitStart is defined before ReteachStart, so slice to the next top-level function instead.
  const reteach = planning.slice(planning.indexOf("function ReteachStart("));
  assert.match(reteach, /We.ll generate three approaches for your lesson plan/);
  assert.doesNotMatch(reteach, /label="Teaching approach"/, "no up-front teaching-approach Pick");
  assert.doesNotMatch(reteach, /Choose an approach for this standard/);
  void rs;
});

// --- Item 5: the page is framed around using class data to shape what's next.
test("item 5: the Lesson Planning page is reframed around class data and both paths", () => {
  assert.match(planning, /eyebrow="LET YOUR CLASS DATA SHAPE WHAT YOU TEACH NEXT"/);
  const desc = planning.slice(planning.indexOf('title="Lesson Planning"'), planning.indexOf("</PageTitle>"));
  assert.match(desc, /reteach a standard/i);
  assert.match(desc, /next unit/i);
});

// --- Item 7: the free-text field is a theme/backdrop, capped at 200, no
// misconception pre-fill.
test("item 7: the free-text field asks for a theme or backdrop, capped at 200, not pre-filled from student work", () => {
  const matches = planning.match(/Would you like to add a theme or backdrop to your lesson plan\?/g) || [];
  assert.ok(matches.length >= 2, "both the settings field and the pre-generation field ask it (" + matches.length + ")");
  assert.ok((planning.match(/maxLength=\{200\}/g) || []).length >= 2, "both are capped at 200");
  assert.doesNotMatch(planning, /What did you notice in the student.s work\?/);
  // The observed-misconception pre-fill is gone.
  assert.doesNotMatch(planning, /setNotes\(\[\.\.\.new Set\(observed\)\]/);
});

// --- Item 8: "Plan the next lesson" hands the standard over by sessionStorage
// and goes to the bare /lessons (reliable past the force-static stale query).
test("item 8: Plan the next lesson hands the standard over through sessionStorage, not a fragile query", () => {
  assert.match(planning, /export const LESSONS_OPEN_STANDARD = "tbf:lessons-open-standard";/);
  // The planner consumes it after stripping, with a same-page push.
  assert.match(planning, /sessionStorage\.getItem\(LESSONS_OPEN_STANDARD\)/);
  assert.match(planning, /sessionStorage\.removeItem\(LESSONS_OPEN_STANDARD\)/);
  // Insights sets it and goes to the bare /lessons.
  assert.match(insights, /sessionStorage\.setItem\(LESSONS_OPEN_STANDARD, focus\);\s*\n\s*go\("\/lessons"\);/);
});

// --- Item 9: the classroom switcher is locked while a lesson is being written.
test("item 9: the classroom switcher is disabled while a lesson generates, with the standing note", () => {
  // The planner tells the shell via a window event when aiBusy changes.
  assert.match(planning, /export const LESSON_GENERATING_EVENT = "tbf:lesson-generating";/);
  assert.match(planning, /new CustomEvent\(LESSON_GENERATING_EVENT, \{ detail: aiBusy \}\)/);
  // The shell listens, disables the switch, and shows the note.
  assert.match(app, /addEventListener\(LESSON_GENERATING_EVENT/);
  const switcher = app.slice(app.indexOf('className="class-switch"'), app.indexOf("</header>"));
  assert.match(switcher, /disabled=\{lessonGenerating\}/);
  assert.match(switcher, /Your lesson is still being written\./);
});
