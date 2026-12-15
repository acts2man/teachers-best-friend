// Michael Zotzman (grade 4 ELA, Android/Brave), 2 Dec 2026, on a WRITING test:
// "there is still 2 camera options in the writing assessment area. And the one
// on top still doesn't work ... If you tap the top one, it scrolls the page
// down to the bottom one."
//
// The camera-OPEN behaviour -- that the header "+ Add student work" opens the
// class-set camera on every tap, on ?tab=responses, after a reload, never over
// a saved matching screen, never on the wrong test, and never as a silent dead
// button when the session errors -- is proven against the RUNNING APP in
// scripts/browser-check/add-student-work-camera.mjs, NOT by matching source
// text here. (An earlier version of this file asserted the literal string
// `const open = prep.ready && !groups;`, which read as a pass while the guard
// was in fact inert -- exactly how that blocker reached review.)
//
// What stays here are three cheap source facts a browser need not re-prove:
//   1. the header opens the camera through a live opener the panel hands up,
//      with nothing stored -- no request object, counter, ack, or URL flag to
//      strand on the wrong test, replay after a close, or re-fire on reload;
//   2. the writing panel keeps "One student at a time" under More options, so
//      there is one primary camera action;
//   3. a writing test's header shows the rubric/essay summary, not the math
//      wording (answer key, questions to review, standards alignment).
// All three were introduced by this PR, so all three fail on origin/main. The
// camera mechanism (1) was rebuilt in the #222 third review to store nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");

test("2. the writing panel shows one primary camera action; single is under More options", () => {
  const scan = read("components/teacher-class-scan.tsx");
  const moreIdx = scan.indexOf("<summary>More options</summary>");
  const singleBtnIdx = scan.indexOf("onClick={onUseSingle}");
  assert.ok(moreIdx > 0, "the panel has a More options disclosure");
  assert.ok(singleBtnIdx > 0, "the one-student-at-a-time button exists");
  assert.ok(
    singleBtnIdx > moreIdx,
    "'One student at a time' lives under More options, not on the main panel",
  );
  // It is a full-size tap target, not "small" -- it is the only route into the
  // one-student writing flow (review of #222).
  const btn = scan.slice(singleBtnIdx - 200, singleBtnIdx);
  assert.match(btn, /variant="secondary"\s+className="use-single"/);
  assert.doesNotMatch(btn, /secondary small/);
});

test("3. a writing test's header shows the rubric summary, not the math wording", () => {
  const assess = read("components/teacher-assessments.tsx");
  // Subtitle speaks to writing, not "Review the questions, then connect...".
  assert.match(assess, /Check the rubric, then add each student’s writing\./);
  // Writing summary cells.
  assert.match(assess, /<span>Rubric traits<\/span>/);
  assert.match(assess, /<span>Students scored<\/span>/);
  assert.match(assess, /<span>Pages added<\/span>/);
  // They are gated on the test being a writing test.
  assert.match(assess, /isWritingAssessment\(a\) \? \(\s*<>\s*<div>\s*<span>Rubric traits<\/span>/);
});

test("1. the header opens the camera through a live opener, with nothing stored to strand or replay", () => {
  // "Act now, or just navigate -- never remember" (review of #222, third
  // review). The panel hands the parent an opener plus a live readiness state;
  // the header calls the opener only when ready, and otherwise navigates. There
  // is no stored request, counter, ack, or URL flag -- so nothing can be
  // stranded on the wrong test, replayed after the teacher closes the camera, or
  // re-fired by a reload or Back. The open behaviour itself is exercised against
  // the running app in the browser check (which asserts POSITION, not existence).
  const assess = read("components/teacher-assessments.tsx");
  const scan = read("components/teacher-class-scan.tsx");
  // The panel reports an opener + readiness up, and clears it on unmount.
  assert.match(scan, /onCameraControl\?\.\(\{ state: cameraControlState, open: openCameraNow \}\)/);
  assert.match(scan, /return \(\) => onCameraControl\?\.\(null\)/);
  // The header calls that opener when ready, and navigates otherwise.
  assert.match(assess, /cameraControl\?\.state === "ready"/);
  assert.match(assess, /cameraControl\.open\(\)/);
  assert.match(assess, /onCameraControl=\{setCameraControl\}/);
  // The whole stored-request mechanism and the camera URL flag are gone.
  assert.doesNotMatch(assess, /cameraRequest|cameraHandled|setCameraRequest/);
  // The ONE thing held is a header tap made before the panel can open (Michael,
  // 14 Dec 2026: from the Questions/Rubric tab the tap only scrolled -- "it
  // drops it down"). It lives in a ref (never state, storage or the URL), is
  // bounded in time, is keyed to the test, and is dropped on leaving the tab.
  assert.match(assess, /const CAMERA_TAP_HOLD_MS = 3000;/);
  assert.match(assess, /pendingCameraTap = useRef<\{ id: string; until: number \} \| null>\(null\)/);
  assert.match(assess, /const hold = \{ id: a\.id, until: Date\.now\(\) \+ CAMERA_TAP_HOLD_MS \};\s*pendingCameraTap\.current = hold;/);
  assert.match(assess, /tab !== "responses" \|\| held\.id !== selected\)\) pendingCameraTap\.current = null/);
  assert.match(assess, /held\.id !== selected \|\| Date\.now\(\) > held\.until/);
  assert.doesNotMatch(assess, /localStorage\.setItem\([^)]*(camera|Camera)/);
  assert.doesNotMatch(assess, /sessionStorage/);
  // The teacher's next touch or key press drops the hold, so tapping the
  // in-panel button and closing the camera inside the window never reopens it
  // (independent review of this change).
  assert.match(assess, /document\.addEventListener\("pointerdown", drop, true\)/);
  assert.match(assess, /document\.addEventListener\("keydown", drop, true\)/);
  assert.match(assess, /if \(pendingCameraTap\.current === hold\) pendingCameraTap\.current = null/);
  // Michael, 15 Dec 2026: the top button "still scrolls down, but now opens
  // it". The scroll to the in-panel button runs only when the hold runs out
  // unspent -- never at the moment of the tap.
  assert.match(assess, /const unspent = pendingCameraTap\.current === hold;\s*drop\(\);\s*if \(unspent\) bringPanelIntoView\(\);/);
  // And "why do we need both buttons?": the header button is hidden on the
  // Student-work tab whenever the panel shows its own camera button.
  assert.match(assess, /\{!panelCameraShown && \(\s*<Action/);
  assert.match(assess, /const panelCameraShown =\s*tab === "responses" &&/);
  assert.doesNotMatch(scan, /cameraRequest|cameraHandled/);
  assert.doesNotMatch(assess, /camera=1|searchParams\.set\("camera"/);
  assert.doesNotMatch(scan, /camera=1/);
});
