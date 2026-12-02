// Michael Zotzman (grade 4 ELA, Android/Brave), 2 Dec 2026, on a WRITING test:
// "there is still 2 camera options in the writing assessment area. And the one
// on top still doesn't work ... If you tap the top one, it scrolls the page
// down to the bottom one." Three fixes, each asserted against the source so a
// regression to main's behaviour fails:
//   1. the header "+ Add student work" opens the class-set camera in one tap,
//      on every test type (writing, math, reading) -- it used to only scroll;
//   2. the writing panel shows one primary camera action, with "One student at
//      a time" moved under More options;
//   3. a writing test's header shows the rubric/essay summary, not the math
//      wording (answer key, questions to review, standards alignment).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");

test("1. the header button opens the class-set camera in one tap, every test type", () => {
  const assess = read("components/teacher-assessments.tsx");
  // Every test type: the Student-work tab, with the camera flag the panel reads.
  assert.match(assess, /u\.searchParams\.set\("tab", "responses"\)/);
  assert.match(assess, /u\.searchParams\.set\("camera", "1"\)/);
  // Writing makes sure the class-set panel is shown, not the one-student one.
  assert.match(assess, /setWritingUpload\("class"\)/);
  // The old scroll-only tap (it "did nothing" on a phone) is gone from the button.
  assert.doesNotMatch(assess, /scrollIntoView\(\{ behavior: "smooth", block: "start" \}\)/);

  // ClassScanPanel reads the flag once and strips it, so a reload or Back
  // never reopens the camera.
  const scan = read("components/teacher-class-scan.tsx");
  assert.match(scan, /params\.get\("camera"\) !== "1"/);
  assert.match(scan, /cameraParamSeen\.current/);
  assert.match(scan, /u\.searchParams\.delete\("camera"\)/);
  // Opened only when ready and no scan is already in progress (matching screen).
  assert.match(scan, /const open = prep\.ready && !groups;/);
  assert.match(scan, /requestAnimationFrame\(\(\) => setCameraOpen\(true\)\)/);
});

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
