// The name-matching merge (scan-session mergeSessions), after the misfiling
// bug: a teacher's correction on this device was silently replaced by a stale
// account copy, because the merge kept one side's groups whole
// (`server.groups ?? local.groups`). A save is debounced 800ms and the poll
// runs every 15s, so a local correction is routinely newer than the account;
// the account copy won, and she graded a child's page under another name.
//
// These pin the per-row merge: nothing one side has is dropped, two devices
// editing different rows both keep their edit, a same-row conflict is settled
// by the newer edit (deterministically), and a fresh local correction is never
// lost to a stale account copy. Page-to-student is checked by upload id, never
// by a name appearing somewhere in the blob.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const shim = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(shim, shim.exports);
  return shim.exports;
}
const S = bundle("lib/scan-session.ts");

const page = (id) => ({ key: "k" + id, label: "Page", bodyId: id, stripId: null, pages: 1 });
/** A matching-screen row. `editedAt` is the merge marker updateGroup stamps. */
const row = (key, uploadId, studentId, extra = {}) => ({
  key,
  group: 0,
  pageIndexes: [0],
  detectedName: "",
  confidence: 0,
  responses: [],
  pageUploadIds: [uploadId],
  studentId,
  name: studentId ?? "",
  candidateIds: [],
  matchConfidence: studentId ? 100 : 0,
  suggestedId: null,
  nameUploadId: null,
  nameBox: null,
  ...extra,
});
const withGroups = (groups) => ({
  ...S.EMPTY_SESSION,
  piles: [groups.flatMap((g) => g.pageUploadIds).map(page)],
  groups,
  pageUploadIds: groups.flatMap((g) => g.pageUploadIds),
});
/** The student each upload id is matched to, in the merged groups. */
const assignment = (merged) => Object.fromEntries(merged.groups.flatMap((g) => g.pageUploadIds.map((u) => [u, g.studentId])));

test("a fresh local correction is NOT lost to a stale account copy (the bug)", () => {
  // The account still has u2 wrongly on Ella; this device corrected it to Chloe.
  const server = withGroups([row("g0", "u0", "s0"), row("g1", "u1", "s1"), row("g2", "u2", "ella")]);
  const local = withGroups([row("g0", "u0", "s0"), row("g1", "u1", "s1"), row("g2", "u2", "chloe", { editedAt: 1000 })]);
  const merged = S.mergeSessions(server, local, "laptop");
  assert.equal(assignment(merged).u2, "chloe", "the teacher's correction survives, not the stale account's Ella");
  // And it survives whichever side is called server (the 409-on-save path vs
  // the both-moved poll path pass the arguments the other way round).
  assert.equal(assignment(S.mergeSessions(local, server, "laptop")).u2, "chloe");
});

test("two devices correcting DIFFERENT rows both keep their edit", () => {
  const server = withGroups([row("g0", "u0", "A", { editedAt: 2000 }), row("g1", "u1", "wrong1"), row("g2", "u2", "wrong2")]);
  const local = withGroups([row("g0", "u0", "wrong0"), row("g1", "u1", "wrong1"), row("g2", "u2", "C", { editedAt: 2000 })]);
  const a = assignment(S.mergeSessions(server, local, "laptop"));
  assert.equal(a.u0, "A", "the row only the account edited keeps the account's choice");
  assert.equal(a.u2, "C", "the row only this device edited keeps this device's choice");
  assert.equal(a.u1, "wrong1", "an untouched row is unchanged");
});

test("a same-row conflict is settled by the newer edit, and the earlier is not resurrected", () => {
  const earlier = withGroups([row("g0", "u0", "first", { editedAt: 1000 })]);
  const later = withGroups([row("g0", "u0", "second", { editedAt: 5000 })]);
  assert.equal(assignment(S.mergeSessions(earlier, later, "d")).u0, "second", "later edit wins (later is local)");
  assert.equal(assignment(S.mergeSessions(later, earlier, "d")).u0, "second", "later edit wins (later is server)");
  // Deterministic: the same inputs always pick the same winner, never a flip.
  assert.equal(assignment(S.mergeSessions(later, earlier, "d")).u0, assignment(S.mergeSessions(earlier, later, "d")).u0);
});

test("an edited row always beats an unedited one, however the stamps fall", () => {
  const edited = withGroups([row("g0", "u0", "corrected", { editedAt: 1 })]);
  const untouched = withGroups([row("g0", "u0", "stale")]); // no editedAt
  assert.equal(assignment(S.mergeSessions(untouched, edited, "d")).u0, "corrected");
  assert.equal(assignment(S.mergeSessions(edited, untouched, "d")).u0, "corrected");
});

test("a row only one side has is never dropped", () => {
  const server = withGroups([row("g0", "u0", "s0"), row("g1", "u1", "s1")]);
  const local = withGroups([row("g0", "u0", "s0"), row("g1", "u1", "s1"), row("g2", "u2", "s2", { editedAt: 9 })]);
  // The local-only row (an added page's student) survives.
  let m = S.mergeSessions(server, local, "laptop");
  assert.equal(assignment(m).u2, "s2", "the row only this device has is kept");
  assert.deepEqual(m.pageUploadIds, ["u0", "u1", "u2"], "and its page joins the master list");
  // The server-only row survives just the same.
  m = S.mergeSessions(local, server, "laptop");
  assert.equal(assignment(m).u2, "s2", "the row only the account has is kept");
});

test("a leave-aside on either side holds, and the merge stays on the matching step", () => {
  const server = { ...withGroups([row("g0", "u0", "s0"), row("g1", "u1", "s1")]), discarded: ["g0"] };
  const local = { ...withGroups([row("g0", "u0", "s0"), row("g1", "u1", "s1", { editedAt: 3 })]), discarded: ["g1"] };
  const merged = S.mergeSessions(server, local, "laptop");
  assert.deepEqual([...merged.discarded].sort(), ["g0", "g1"], "both set-aside keys are kept");
  assert.equal(S.sessionStep(merged), "matching");
  assert.equal(merged.progress, null, "a session on the matching step carries no grading progress");
});

test("when only one side is matching, that side's groups and lists stand (device still scanning)", () => {
  const server = { ...withGroups([row("g0", "u0", "s0")]), discarded: ["g0"] };
  const local = { ...S.EMPTY_SESSION, piles: [[page("u0")]], progress: { graded: [], nextBatch: 1, scanId: null } };
  const merged = S.mergeSessions(server, local, "laptop");
  assert.equal(merged.groups.length, 1);
  assert.equal(assignment(merged).u0, "s0");
  assert.deepEqual(merged.discarded, ["g0"]);
  assert.equal(merged.progress, null, "graded is graded");
});
