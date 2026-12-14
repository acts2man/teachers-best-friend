// rowLinesUpWith is the gate on every positional edit to a matching: a split,
// removing an undone page, and rebuilding the run behind a matching restored
// from the account (which is what lets add and undo work after a reload). A
// row that fails it must be left alone, because an index-based edit on it
// moves the wrong page -- another child's page onto, or off, this student.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(m, m.exports);
  return m.exports;
}
const { rowLinesUpWith, parseSession } = bundle("lib/scan-session.ts");
const RUN = ["pA", "pB", "pC", "pD"];

test("a row whose indexes point at its own uploads lines up", () => {
  assert.equal(rowLinesUpWith({ pageIndexes: [1, 2], pageUploadIds: ["pB", "pC"] }, RUN), true);
});

test("same lengths, wrong pages: does NOT line up (a length check alone passes this)", () => {
  assert.equal(rowLinesUpWith({ pageIndexes: [0, 3], pageUploadIds: ["pB", "pC"] }, RUN), false);
});

test("same pages, swapped order: does not line up", () => {
  assert.equal(rowLinesUpWith({ pageIndexes: [2, 1], pageUploadIds: ["pB", "pC"] }, RUN), false);
});

test("different lengths: does not line up", () => {
  assert.equal(rowLinesUpWith({ pageIndexes: [1], pageUploadIds: ["pB", "pC"] }, RUN), false);
});

test("an index past the run: does not line up", () => {
  assert.equal(rowLinesUpWith({ pageIndexes: [9], pageUploadIds: ["pB"] }, RUN), false);
});

test("a restored row with a non-integer index is caught after parseSession drops it", () => {
  // parseSession keeps only integer pageIndexes but every pageUploadId, so a
  // row written with a bad index comes back with the two lists unequal -- the
  // case the restore guard exists for.
  const s = parseSession({
    v: 1,
    piles: [[{ key: "k1", bodyId: "pA" }, { key: "k2", bodyId: "pB" }]],
    groups: [{ key: "g0", pageUploadIds: ["pA", "pB"], pageIndexes: [0, "1"] }],
    pageUploadIds: ["pA", "pB"],
  });
  assert.ok(s && s.groups && s.groups.length === 1);
  assert.equal(rowLinesUpWith(s.groups[0], s.pageUploadIds), false);
});

// addOpensNewPile: pages added over a matching are a new student only when
// the open pile is wholly a matched student's (review of #227).
const { addOpensNewPile } = bundle("lib/scan-session.ts");
const P = (...ids) => ids.map((bodyId) => ({ bodyId }));

test("no matching up: pages join the open pile as always", () => {
  assert.equal(addOpensNewPile([P("a"), P("b")], null), false);
  assert.equal(addOpensNewPile([P("a"), P("b")], []), false);
});

test("open pile fully held by a row: a new pile", () => {
  assert.equal(addOpensNewPile([P("a"), P("b", "c")], [{ pageUploadIds: ["a"] }, { pageUploadIds: ["b", "c"] }]), true);
});

test("open pile has a page outside the matching (an undone row's rest): join it", () => {
  assert.equal(addOpensNewPile([P("a"), P("b")], [{ pageUploadIds: ["a"] }]), false);
  assert.equal(addOpensNewPile([P("a"), P("b", "c")], [{ pageUploadIds: ["a"] }, { pageUploadIds: ["b"] }]), false);
});

test("open pile empty: use it", () => {
  assert.equal(addOpensNewPile([P("a"), []], [{ pageUploadIds: ["a"] }]), false);
});
