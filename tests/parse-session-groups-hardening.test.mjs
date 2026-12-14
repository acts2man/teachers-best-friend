// A matching row read back from the server may be half-written or written by
// an older app. parseSession's docstring promises such a row "must not crash
// the panel a teacher is standing in front of" -- but the old groups filter
// kept any row with the array fields, so a row with no `detectedName` rode
// through and threw "Cannot read properties of undefined (reading 'trim')" the
// moment the matching screen (firstNameRead: g.detectedName.trim()) rendered
// it. cleanGroup now coerces every field the matching screen and splitGroup
// read. These tests pin that: a malformed row is either made safe or dropped,
// never kept in a shape that throws.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(m, m.exports);
  return m.exports;
}
const S = bundle("lib/scan-session.ts");

// The one page a row needs to be shown and saved; nothing else set.
const bareRow = (over = {}) => ({ key: "group-0", pageUploadIds: ["p1"], ...over });

// What the matching screen does to every row on render, the crash path the
// hardening is for: firstNameRead and the split read these without guarding.
function rendersWithoutThrowing(g) {
  // firstNameRead(g): g.detectedName.trim().split(/\s+/)[0]
  g.detectedName.trim();
  // name shown in the row header
  g.name.trim();
  // the arrays the row and splitGroup walk
  g.pageUploadIds.map((x) => x);
  g.pageIndexes.map((x) => x);
  g.candidateIds.map((x) => x);
}

test("a row with no detectedName or name does not crash, and is kept with safe defaults", () => {
  const parsed = S.parseSession({ v: 1, groups: [bareRow()] });
  assert.ok(parsed, "session parses");
  assert.equal(parsed.groups.length, 1, "the row is kept (it has a key and a page)");
  const g = parsed.groups[0];
  assert.equal(g.detectedName, "", "missing detectedName becomes an empty string, not undefined");
  assert.equal(g.name, "", "missing name becomes an empty string, not undefined");
  assert.doesNotThrow(() => rendersWithoutThrowing(g), "the matching screen can render it");
});

test("every field the screen reads has a safe type, whatever junk the row carried", () => {
  const junk = bareRow({
    detectedName: 42,
    name: null,
    confidence: "high",
    matchConfidence: undefined,
    candidateIds: ["ok", 5, null, "ok2"],
    pageIndexes: [0, "x", 1.5, 2],
    studentId: 7,
    suggestedId: {},
    nameUploadId: [],
    nameBox: "nope",
    seenFits: [1, "s"],
    unassigned: "garbage",
    responses: "not-an-array",
  });
  const g = S.parseSession({ v: 1, groups: [junk] }).groups[0];
  assert.equal(typeof g.detectedName, "string");
  assert.equal(typeof g.name, "string");
  assert.equal(typeof g.confidence, "number");
  assert.equal(typeof g.matchConfidence, "number");
  assert.deepEqual(g.candidateIds, ["ok", "ok2"], "non-strings dropped from candidateIds");
  assert.deepEqual(g.pageIndexes, [0, 2], "only whole numbers kept in pageIndexes");
  assert.equal(g.studentId, null, "a non-string studentId becomes null");
  assert.equal(g.suggestedId, null);
  assert.equal(g.nameUploadId, null);
  assert.equal(g.nameBox, null, "a non-object nameBox becomes null");
  assert.deepEqual(g.seenFits, ["s"], "non-strings dropped from seenFits");
  assert.equal(g.unassigned, false, "an unknown unassigned value becomes false");
  assert.deepEqual(g.responses, [], "a non-array responses becomes an empty array");
  assert.doesNotThrow(() => rendersWithoutThrowing(g));
});

test("rows that point at no page, or are not objects, are dropped rather than rendered empty", () => {
  const parsed = S.parseSession({
    v: 1,
    groups: [
      bareRow(), // kept
      { key: "", pageUploadIds: ["p2"] }, // no key -> drop
      { key: "group-2", pageUploadIds: [] }, // no pages -> drop
      { key: "group-3" }, // no pageUploadIds at all -> drop
      null, // not an object -> drop
      "oops", // not an object -> drop
      42, // not an object -> drop
    ],
  });
  assert.equal(parsed.groups.length, 1, "only the one usable row survives");
  assert.equal(parsed.groups[0].key, "group-0");
});

test("a valid row survives intact", () => {
  const good = bareRow({
    detectedName: "Sam",
    name: "Sam Rivera",
    pageIndexes: [0],
    confidence: 90,
    matchConfidence: 100,
    studentId: "stu-1",
    candidateIds: ["stu-1"],
    suggestedId: "stu-1",
    nameUploadId: "strip-1",
    unassigned: false,
    responses: [],
  });
  const g = S.parseSession({ v: 1, groups: [good] }).groups[0];
  assert.equal(g.detectedName, "Sam");
  assert.equal(g.name, "Sam Rivera");
  assert.equal(g.studentId, "stu-1");
  assert.deepEqual(g.pageUploadIds, ["p1"]);
  assert.deepEqual(g.pageIndexes, [0]);
});

test("no groups, or a non-array groups, parses to null groups (unchanged behaviour)", () => {
  // A page in the piles so the session is non-empty (an empty session parses
  // to null); groups is then judged on its own.
  const withPage = (groups) => ({ v: 1, piles: [[{ key: "k1", bodyId: "b1" }]], groups });
  assert.equal(S.parseSession(withPage(undefined)).groups, null);
  assert.equal(S.parseSession(withPage("nope")).groups, null);
  // A groups array whose every row is unusable also collapses to null.
  assert.equal(S.parseSession(withPage([{ key: "", pageUploadIds: [] }])).groups, null);
});
