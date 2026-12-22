// RULE R3 (no wrong student), gap G3: a resume never lays saved answers on
// groups other than the ones they were read from. docs/system-map.md.
//
// Reproduced 14 Oct 2026 with the real lib functions: a desktop whole-stack
// upload grades by NAME (groups [[0,1],[2,3],[4,5]]); if it failed after the
// first batch, the auto-resume re-planned the groups from the piles on screen
// -- one pile holding the whole stack -- accepted the saved progress because
// `nextBatch <= batches.length`, and showed ONE row with all six pages and the
// first student's answers, pre-filled as whichever name read most confidently
// in the stack: Ana's answers under Ben.
//
// The fix: progress records its layout (the body upload ids of every group it
// was numbered against). A resume uses that layout, never the current piles,
// and only when the pages are exactly the same; otherwise it stops and asks
// the teacher to grade again (planResume -> "changed"). A whole-stack upload
// is also never graded as one declared pile.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bundle } from "./lib/bundle.mjs";

const C = bundle("lib/teacher-class-scan.ts");
const S = bundle("lib/scan-session.ts");

const student = (id, name) => ({ id, classId: "c", name, color: "#000", evidence: [], notes: "" });
const roster = [student("ana", "Ana Torres"), student("ben", "Ben Okafor"), student("cy", "Cy Park")];
// Fronts carry the names (Ben read most confidently), backs carry none.
const names = [["Ana Torres", 70], ["", 0], ["Ben Okafor", 99], ["", 0], ["Cy Park", 80], ["", 0]].map(
  ([name, confidence], page) => ({ page, name, confidence }),
);
const ids = names.map((_, i) => "body-" + i);
const owner = (page) => ["ana", "ana", "ben", "ben", "cy", "cy"][page];

/** The first run: grouped by name, group 0 (Ana) graded, then it failed. */
function failedStackRun() {
  const pageGroups = C.groupPagesByName(names, (n) => C.rosterMatchCount(n, roster));
  const graded = [{ group: 0, responses: [{ questionId: "q1", answer: "Ana's answer", verdict: "other" }] }];
  return { pageGroups, graded, progress: { graded, nextBatch: 1, scanId: null, layout: pageGroups.map((g) => g.map((p) => ids[p])) } };
}

/** Every row the app pre-fills holds only that child's pages, and every
 * graded answer sits on a row whose pages belong to the answer's author. */
function assertNoWrongStudent(rows) {
  for (const row of rows) {
    for (const p of row.pageIndexes)
      if (row.studentId) assert.equal(owner(p), row.studentId, `page ${p} pre-filled as ${row.studentId}`);
    const authors = new Set(row.pageIndexes.map(owner));
    for (const r of row.responses)
      assert.ok(authors.has(r.answer.startsWith("Ana") ? "ana" : "?"), `"${r.answer}" shown on ${[...authors]}'s pages`);
  }
}

test("G3 reproduced: the old resume (groups from the piles on screen) puts three students in one row, which is now asked about", () => {
  // What the panel did before: gradeCaptured passed piles.map(len) -- one pile
  // of six -- and accepted the progress because nextBatch <= batches.length.
  const { graded } = failedStackRun();
  const oldGroups = C.groupPagesByCapture([6]);
  const batches = C.planScanBatches(oldGroups, ids, 1);
  assert.ok(1 <= batches.length, "the old check accepted the saved progress");
  const [row] = C.resolveScannedGroups(oldGroups, names, graded, ids, roster);
  // It used to come out pre-filled as Ben. Since 22 Dec 2026 a pile that
  // carries several students' names is never matched by the app at all.
  assert.equal(row.studentId, null);
  assert.equal(row.unassigned, "mixed");
  assert.deepEqual(row.responses.map((r) => r.answer), ["Ana's answer"]);
});

test("a failed whole-stack upload resumes on the groups it was graded against", () => {
  const { pageGroups, graded, progress } = failedStackRun();
  const plan = S.planResume(progress, ids);
  assert.equal(plan.kind, "resume");
  assert.deepEqual(plan.pageGroups, pageGroups, "the saved grouping, not the single pile on screen");
  const rows = C.resolveScannedGroups(plan.pageGroups, names, graded, ids, roster);
  assert.equal(rows.length, 3, "three students, not one");
  assertNoWrongStudent(rows);
  assert.deepEqual(rows[0].responses.map((r) => r.answer), ["Ana's answer"]);
  assert.deepEqual(rows[0].pageIndexes, [0, 1]);
});

test("progress saved before layouts existed is never resumed", () => {
  const { graded } = failedStackRun();
  assert.equal(S.planResume({ graded, nextBatch: 1, scanId: null }, ids).kind, "changed");
});

test("pages added, removed or reordered since the progress was saved: stop and ask, never guess", () => {
  const { progress } = failedStackRun();
  assert.equal(S.planResume(progress, [...ids, "body-new"]).kind, "changed", "a page added");
  assert.equal(S.planResume(progress, ids.slice(0, 5)).kind, "changed", "a page removed (undo)");
  assert.equal(S.planResume(progress, [ids[2], ids[3], ids[0], ids[1], ids[4], ids[5]]).kind, "changed", "reordered");
  assert.equal(S.planResume(progress, ["body-new", ...ids]).kind, "changed", "a page added at the front");
});

test("a saved group number the layout does not have is never resumed", () => {
  const { progress } = failedStackRun();
  const bad = { ...progress, graded: [...progress.graded, { group: 7, responses: [] }] };
  assert.equal(S.planResume(bad, ids).kind, "changed");
});

test("no progress: grade from the start", () => {
  assert.equal(S.planResume(null, ids).kind, "fresh");
});

test("the layout and the stack flag survive the account copy and the local draft", () => {
  const { progress } = failedStackRun();
  const pages = ids.map((bodyId, i) => ({ key: "k" + i, label: "Page", bodyId, stripId: null, pages: 1, stack: true }));
  const back = S.parseSession(JSON.parse(JSON.stringify({ v: 1, piles: [pages], progress, groups: null, discarded: [], pageUploadIds: [], grading: null })));
  assert.deepEqual(back.progress.layout, progress.layout);
  assert.ok(back.piles[0].every((p) => p.stack === true));
  assert.deepEqual(S.parseProgress(JSON.parse(JSON.stringify(progress))), progress);
});

test("the panel resumes only through planResume and never grades a stack upload as one pile", () => {
  const src = readFileSync("components/teacher-class-scan.tsx", "utf8").replace(/\/\/.*$/gm, "");
  const captured = src.slice(src.indexOf("async function gradeCaptured("));
  const body = captured.slice(0, captured.indexOf("setScanning(true)"));
  assert.match(body, /const stackPiles = piles\.map\(\(pile\) => pile\.some\(\(p\) => p\.stack\)\)/, "a stack pile is marked, so it is split by names");
  assert.match(body, /planResume\(progress,/);
  assert.match(body, /plan\?\.kind === "changed"[\s\S]*askToRegrade\(\)[\s\S]*return;/, "a changed stack stops and asks");
  // Banked progress always carries the layout it is numbered against.
  const banks = [...src.matchAll(/setProgress\(\{[^}]*\}\)/g)].map((m) => m[0]);
  // Since batches run three at a time, the after-batch and job-started
  // writes are one: record(), which saves the layout with the in-flight job.
  assert.ok(banks.length >= 1, "found the progress writes");
  assert.ok(
    banks.includes("setProgress({ graded: banked, nextBatch: resumeAt, scanId: id, layout, inFlight: sentFor, jobs: stillOut, key })"),
    "the grading run's progress write is record(), with its layout",
  );
  for (const b of banks) assert.match(b, /layout/, `progress saved without its layout: ${b}`);
  // The resume path in gradePages uses the saved groups and nothing else.
  assert.match(src, /const resuming = resume && resumeGroups \? resume : null/);
  // (Since grading starts beside the name pass, the saved groups are the
  // "known" groups it starts from, and the ones the names never replace.)
  assert.match(src, /const known = resumeGroups \?\? /);
  assert.match(src, /const pageGroups = known\s*\?\s*known/);
  assert.match(src.slice(src.indexOf("async function startStackScan(")), /stack: true,/);
});

test("groupLayout records each group's body ids in group order", () => {
  assert.deepEqual(S.groupLayout([[0, 1], [2]], ["a", "b", "c"]), [["a", "b"], ["c"]]);
});

// ---- #140 review: the batch plan can change between a run and its resume ----
// nextBatch and the in-flight job are numbered against the batches as first
// planned; the plan depends on the question count (and on constants a deploy
// can change). Reproduced: 30 one-page students, 10 questions (6 per batch),
// batch 1 in flight; the key grows to 40 questions (1 per batch); the resume
// waited on the old job and laid its answers on the NEW batch 1 -- student 6's
// answers on student 1. Now a resume plans only the ungraded students, numbered
// in the whole scan, and waits on a job only if it was sent for exactly them.

const thirty = Array.from({ length: 30 }, (_, i) => [i]);
const thirtyIds = thirty.map((_, i) => "p" + i);
/** A fake model: answers each group with its own whole-scan number. */
const answerFor = (batch) => ({ groups: batch.groups.map((_, g) => ({ group: g, responses: [{ questionId: "q1", answer: "from group " + batch.groupIndexes[g], verdict: "other" }] })) });

test("drift reproduced: re-planning and skipping nextBatch lays an in-flight answer on the wrong student", async () => {
  const first = C.planScanBatches(thirty, thirtyIds, 10);
  const inFlightJob = answerFor(first[1]); // sent for groups 6-11
  const replanned = C.planScanBatches(thirty, thirtyIds, 40);
  const banked = first[0].groupIndexes.map((g) => ({ group: g, responses: [] }));
  let waited = false;
  const graded = await C.gradeInBatches(replanned, async (b) => (waited ? answerFor(b) : ((waited = true), inFlightJob)), undefined, 1, banked);
  const wrong = graded.filter((g) => g.responses[0] && g.responses[0].answer !== "from group " + g.group);
  assert.ok(wrong.length > 0, "the old resume put no answer on the wrong group -- the reproduction is stale");
});

test("a resume grades every remaining student once, each with their own answers, whatever the plan does", async () => {
  for (const [firstQ, resumeQ] of [[10, 40], [40, 10], [10, 10]]) {
    // The run's own plan, as the app makes it: planRemainingBatches with
    // nothing graded yet (since 4 Nov 2026 with GRADE_PAGES_PER_BATCH pages).
    const first = C.planRemainingBatches(thirty, thirtyIds, firstQ, []);
    const banked = first[0].groupIndexes.map((g) => ({ group: g, responses: [{ questionId: "q1", answer: "from group " + g, verdict: "other" }] }));
    const progress = { graded: banked, nextBatch: 1, scanId: "job-1", inFlight: first[1].groupIndexes };
    const batches = C.planRemainingBatches(thirty, thirtyIds, resumeQ, banked);
    const wait = String(S.savedJobs(progress)[0].groups) === String(batches[0].groupIndexes);
    assert.equal(wait, firstQ === resumeQ, `${firstQ}->${resumeQ}: wait on the old job only when it holds the same students`);
    const inFlightJob = answerFor(first[1]);
    let first_ = true;
    const graded = await C.gradeInBatches(batches, async (b) => {
      const r = first_ && wait ? inFlightJob : answerFor(b);
      first_ = false;
      return r;
    }, undefined, 0, banked);
    assert.deepEqual(graded.map((g) => g.group).sort((x, y) => x - y), thirty.map((_, i) => i), `${firstQ}->${resumeQ}: every student graded exactly once`);
    for (const g of graded) assert.equal(g.responses[0].answer, "from group " + g.group, `${firstQ}->${resumeQ}: group ${g.group} holds another student's answer`);
  }
});

test("two devices: the progress kept is the one with more students graded", () => {
  const page = (bodyId) => ({ key: bodyId, label: "Page", bodyId, stripId: null, pages: 1 });
  const base = { v: 1, piles: [[page("a")]], groups: null, discarded: [], pageUploadIds: [], grading: null };
  const more = { graded: [{ group: 0, responses: [] }, { group: 1, responses: [] }], nextBatch: 1, scanId: null };
  const fewer = { graded: [{ group: 0, responses: [] }], nextBatch: 3, scanId: null };
  assert.equal(S.mergeSessions({ ...base, progress: fewer }, { ...base, progress: more }).progress, more);
  assert.equal(S.mergeSessions({ ...base, progress: more }, { ...base, progress: fewer }).progress, more);
});

test("jobs saved with the progress: unusable ones are dropped, older progress still names its one", () => {
  const p = S.parseProgress({
    graded: [], nextBatch: 0, scanId: "job-0", inFlight: [0, 1],
    jobs: [{ scanId: "job-0", groups: [0, 1] }, { scanId: "job-1", groups: [2, 3] }, { scanId: 7, groups: [4] }, { scanId: "job-3", groups: ["x"] }, null],
  });
  assert.deepEqual(S.savedJobs(p).map((j) => j.scanId), ["job-0", "job-1"]);
  assert.deepEqual(S.savedJobs(S.parseProgress({ graded: [], nextBatch: 0, scanId: "old", inFlight: [0, 1] })), [{ scanId: "old", groups: [0, 1] }]);
  assert.deepEqual(S.savedJobs({ graded: [], nextBatch: 0, scanId: "old" }), []);
  assert.deepEqual(S.savedJobs(null), []);
});

// The background collector's review, 22 Dec 2026: re-planning the ungraded
// students picked another request size, matched no saved job, and sent the
// papers to the AI again.
test("closed at any moment, for any class size: no job already sent is sent again, and every answer lands on its own student", async () => {
  let resumed = 0;
  for (let size = 1; size <= 36; size++) {
    const piles = Array.from({ length: size }, (_, i) => (i % 5 === 4 ? [2 * i, 2 * i + 1] : [2 * i]));
    const ids = Array.from({ length: 2 * size }, (_, i) => "u" + i);
    const first = C.planResumedBatches(piles, ids, 10, [], []);
    assert.ok(first.waitOn.every((x) => x === null));
    assert.deepEqual(first.batches, C.planRemainingBatches(piles, ids, 10, []), "a fresh run is planned as before");
    // Every subset of the first four batches banked, the next three still out.
    for (let mask = 0; mask < 16; mask++) {
      const isBanked = (i) => i < 4 && (mask >> i) & 1;
      const say = (pages) => "read from " + pages.join("+");
      const own = (g) => ({ group: g, responses: [{ questionId: "q1", answer: say(piles[g].map((p) => ids[p])), verdict: "other" }] });
      const banked = first.batches.flatMap((b, i) => (isBanked(i) ? b.groupIndexes.map(own) : []));
      const out = first.batches.map((_, i) => i).filter((i) => !isBanked(i)).slice(0, 3);
      const sent = new Map(first.batches.flatMap((_, i) => (isBanked(i) || out.includes(i) ? [[i, "job-" + i]] : [])));
      const jobs = C.jobsStillOut(first.batches, sent, banked);
      assert.deepEqual(jobs.map((j) => j.scanId), out.map((i) => "job-" + i), "only what is not banked is saved");
      const again = C.planResumedBatches(piles, ids, 10, banked, S.savedJobs(S.parseProgress(JSON.parse(JSON.stringify({ graded: banked, nextBatch: 0, scanId: null, jobs })))));
      assert.deepEqual(again.waitOn.filter(Boolean).sort(), out.map((i) => "job-" + i).sort(), `${size} students, banked ${mask}: every job out is waited on`);
      resumed += out.length;
      // What each job answers: by its own numbering, from the request it was sent as.
      const reply = (b) => ({ groups: b.groups.map((pages, k) => ({ group: k, responses: [{ questionId: "q1", answer: say(pages.map((p) => b.uploadIds[p])), verdict: "other" }] })) });
      const graded = await C.gradeInBatches(again.batches, async (b, i) => (again.waitOn[i] ? reply(first.batches[Number(again.waitOn[i].slice(4))]) : reply(b)), undefined, 0, banked);
      assert.deepEqual(graded.map((g) => g.group).sort((x, y) => x - y), piles.map((_, i) => i), "each student once");
      for (const g of graded) assert.equal(g.responses[0].answer, own(g.group).responses[0].answer, `student ${g.group} has another's answers`);
    }
  }
  assert.ok(resumed > 1000);
});

test("a saved job that cannot be trusted is ignored, and its students are graded afresh", () => {
  const piles = [[0], [1], [2], [3]];
  const ids = ["a", "b", "c", "d"];
  const plan = (jobs, graded = []) => C.planResumedBatches(piles, ids, 10, graded, jobs);
  const covers = (p) => p.batches.flatMap((b) => b.groupIndexes).sort();
  for (const groups of [[], [9], [-1], [0, 0], [0.5]]) {
    const p = plan([{ scanId: "x", groups }]);
    assert.ok(p.waitOn.every((w) => w === null), JSON.stringify(groups));
    assert.deepEqual(covers(p), [0, 1, 2, 3]);
  }
  const overlap = plan([{ scanId: "x", groups: [0, 1] }, { scanId: "y", groups: [1, 2] }]);
  assert.deepEqual(overlap.waitOn.filter(Boolean), ["x"]);
  assert.deepEqual(covers(overlap), [0, 1, 2, 3]);
  const partly = plan([{ scanId: "x", groups: [0, 1] }], [{ group: 1, responses: [] }]);
  assert.ok(partly.waitOn.every((w) => w === null), "part of it is banked already");
  assert.deepEqual(covers(partly), [0, 2, 3]);
});

test("an answer key changed while the browser was closed: nothing marked against the old key is used", () => {
  const q = (answer, extra = {}) => ({ id: "q1", number: 1, text: "2+2", answer, standard: "s", dok: 1, verified: true, excluded: false, reasoning: "", ...extra });
  const test_ = (...questions) => ({ id: "a1", title: "T", questions, responses: [] });
  const before = S.keyStamp(test_(q("B")));
  const progress = S.parseProgress({ graded: [{ group: 0, responses: [] }], nextBatch: 1, scanId: "j", inFlight: [1], jobs: [{ scanId: "j", groups: [1] }], layout: [["a"], ["b"]], key: before });
  assert.equal(S.withCurrentKey(progress, S.keyStamp(test_(q("B")))), progress, "unchanged: everything is kept");
  const changed = S.withCurrentKey(progress, S.keyStamp(test_(q("C"))));
  assert.deepEqual([changed.graded, S.savedJobs(changed), changed.layout], [[], [], [["a"], ["b"]]], "the students stay, the marks go");
  assert.notEqual(S.keyStamp(test_(q("B"), q("D", { id: "q2" }))), before, "a question added");
  const two = [q("B"), q("D", { id: "q2" })];
  assert.equal(S.keyStamp(test_(...two)), S.keyStamp(test_(...[...two].reverse())), "order alone is no change");
  assert.equal(S.keyStamp(test_(q("B", { standard: "other", skill: "x" }))), before, "nor is a standard");
  assert.notEqual(S.keyStamp({ ...test_(q("B")), passage: "A story." }), before, "the passage answers are judged against");
  assert.equal(S.keyStamp({ ...test_(q("B")), passage: " " }), before);
  const older = { ...progress, key: undefined };
  assert.equal(S.withCurrentKey(older, "x"), older, "saved before keys were recorded");
});

test("the panel plans only the ungraded students and never skips by nextBatch", () => {
  const src = readFileSync("components/teacher-class-scan.tsx", "utf8").replace(/\/\/.*$/gm, "");
  const run = src.slice(src.indexOf("async function gradePages("), src.indexOf("function showGraded("));
  assert.match(run, /planResumedBatches\(/);
  assert.doesNotMatch(run, /resume\.nextBatch|resuming\?\.nextBatch/, "a resume must not skip batches by number");
  // Every batch looks for its own saved job, matched by the students it was
  // sent for; the first call for a batch waits on it, a retry never does.
  assert.match(run, /const id = batch === batches\[index\] \? waitOn\[index\] : null/);
  assert.match(run, /const key = resuming\?\.graded\.length && !resuming\.key \? undefined : keyStamp\(savedTest\(\)\)/);
  assert.match(src, /await reload\(\);\s*resumed = withCurrentKey\(resumed, keyStamp\(savedTest\(\)\)\)/, "compared with the test as saved now");
  assert.match(run, /const stillOut = jobsStillOut\(batches, jobs, banked\);/);
  // With batches three at a time, the job recorded is the first batch not
  // yet back (the only one a resume, planning from the top, can wait on),
  // with the students it was sent for -- and only the batch itself, never a
  // retry or re-ask numbered against a smaller request.
  assert.match(run, /const sentFor = id \? batches\[resumeAt\]\.groupIndexes : undefined/, "an in-flight job records the students it was sent for");
  assert.match(run, /inFlight: sentFor/);
  assert.match(run, /batch === batches\[index\]\s*\?\s*\{\s*onScanId:/);
  const ask = src.slice(src.indexOf("function askToRegrade("), src.indexOf("async function gradeCaptured("));
  assert.match(ask, /id: "scan-regrade-" \+ a\.id/, "the prompt replaces itself instead of stacking");
  assert.match(ask, /gradeCapturedRef\.current\(true\)/, "the button runs the latest panel state");
});

// ---- #140 review, round 2 ----

test("a stack upload beside declared piles: only the stack is split by names (G17)", () => {
  // Pile 0: a stack of 4 pages (two students by name); pile 1: a camera pile
  // the teacher declared, whose front page has no legible name.
  const names = [["Ana Torres", 99], ["", 0], ["Ben Okafor", 99], ["", 0], ["", 0], ["", 0]].map(([name, confidence], page) => ({ page, name, confidence }));
  const groups = C.groupMixedPiles([4, 2], [true, false], names, (n) => C.rosterMatchCount(n, roster));
  assert.deepEqual(groups, [[0, 1], [2, 3], [4, 5]], "the declared pile stays its own student, not Ben's back pages");
  assert.deepEqual(C.namePilesFor([4, 2], [true, false]), [[0], [1], [2], [3], [4, 5]]);
  // The old rule: any stack page sent the whole scan to the names.
  assert.deepEqual(C.groupPagesByName(names, (n) => C.rosterMatchCount(n, roster)), [[0, 1], [2, 3, 4, 5]]);
});

test("the Grade again prompt is dismissed when a run starts and never re-grades over rows on screen", () => {
  const src = readFileSync("components/teacher-class-scan.tsx", "utf8").replace(/\/\/.*$/gm, "");
  const run = src.slice(src.indexOf("async function gradePages("));
  assert.match(run.slice(0, run.indexOf("let banked")), /toast\.dismiss\("scan-regrade-" \+ a\.id\)/);
  const ask = src.slice(src.indexOf("function askToRegrade("), src.indexOf("async function gradeCaptured("));
  assert.match(ask, /if \(scanningRef\.current \|\| groupsRef\.current\) return;/);
});
