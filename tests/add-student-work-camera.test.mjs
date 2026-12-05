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
//   1. the header passes the camera intent as a request prop (stamped with the
//      test's id), not a URL flag -- so nothing in the URL can re-fire it and a
//      stranded request cannot be inherited by another test;
//   2. the writing panel keeps "One student at a time" under More options, so
//      there is one primary camera action;
//   3. a writing test's header shows the rubric/essay summary, not the math
//      wording (answer key, questions to review, standards alignment).
// All three were introduced by this PR, so all three fail on origin/main. The
// request-prop shape (1) was revised in the #222 review to carry the test id.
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

test("1. the header passes the camera intent as a test-stamped request prop, not a URL flag", () => {
  // The intent reaches the panel as a prop, so there is nothing in the URL to
  // strip and nothing a reload or Back can re-fire. The request carries the id
  // of the test it was for, so the panel honours it only on its own test -- a
  // request left unacked when the teacher leaves is not inherited elsewhere
  // (blocker 1). The open itself (every tap, on ?tab=responses, after a reload,
  // never over a matching screen, never on the wrong test, never silent on an
  // error) is exercised against the running app in the browser check.
  const assess = read("components/teacher-assessments.tsx");
  const scan = read("components/teacher-class-scan.tsx");
  // The tap bumps the counter AND stamps this test's id.
  assert.match(assess, /setCameraRequest\(\(r\) => \(\{ id: a\.id, n: r\.n \+ 1 \}\)\)/);
  assert.match(assess, /cameraRequest=\{cameraRequest\}/);
  assert.match(assess, /onCameraHandled=\{setCameraHandled\}/);
  // The panel acts only when the request is for THIS test and is a new one.
  assert.match(scan, /cameraRequest\.id === a\.id && cameraRequest\.n !== cameraHandled/);
});
