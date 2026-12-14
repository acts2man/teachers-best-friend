// The name-matching merge records operations and lets the server's revision
// order them, instead of guessing what changed from two snapshots (TASK3). A
// snapshot merge could not tell "a row the other device hasn't seen yet" from
// "a row deliberately removed", so every rule it used was wrong somewhere: a
// teacher's correction reverted onto the wrong child, a split's pre-split row
// came back onto one student, and a later edit lost to an earlier one under
// clock skew. These pin the operation rules: a change carries (rev, opId); for
// each row id the latest operation wins; a removal is a tombstone that beats a
// stale copy; and after a merge a page sits on at most one row.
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
const C = bundle("lib/teacher-class-scan.ts");

const row = (over) => ({
  key: "r",
  rev: 1,
  opId: "o",
  studentId: null,
  name: "",
  pageIndexes: [],
  detectedName: "",
  confidence: 0,
  pageUploadIds: [],
  candidateIds: [],
  responses: [],
  matchConfidence: 0,
  suggestedId: null,
  nameUploadId: null,
  nameBox: null,
  ...over,
});
const pagesOf = (groups) => (groups ?? []).flatMap((g) => g.pageUploadIds);
const onePagePerRow = (groups) => {
  const p = pagesOf(groups);
  assert.equal(new Set(p).size, p.length, "a page is on at most one surviving row");
};

test("same-row conflict resolves the same winner whichever side is server", () => {
  // Two devices edited the same row to different students at the same rev. The
  // winner is decided by (rev, opId), a total order, so the merge is the same
  // whichever list is passed first -- it never depends on who is "server".
  const a = row({ key: "k1", rev: 5, opId: "aaa", studentId: "sA" });
  const b = row({ key: "k1", rev: 5, opId: "bbb", studentId: "sB" });
  const one = S.mergeGroups([a], undefined, [b], undefined).groups;
  const two = S.mergeGroups([b], undefined, [a], undefined).groups;
  assert.equal(one.length, 1);
  assert.equal(two.length, 1);
  assert.equal(one[0].studentId, two[0].studentId, "same winner both argument orders");
  assert.equal(one[0].studentId, "sB", "equal rev: the higher opId breaks the tie");
});

test("a higher rev wins the same row, both argument orders, with no wall clock", () => {
  // The misfiling under clock skew was a LATER correction losing to an EARLIER
  // edit because device clocks decided it. rev is a logical clock seeded by the
  // server revision, so the row edited at the higher rev wins -- a wall clock
  // never enters, so skew cannot flip it.
  const earlier = row({ key: "k1", rev: 4, opId: "zzz", studentId: "sStale" });
  const later = row({ key: "k1", rev: 9, opId: "aaa", studentId: "sRight" });
  for (const [x, y] of [[earlier, later], [later, earlier]]) {
    const g = S.mergeGroups([x], undefined, [y], undefined).groups;
    assert.equal(g.length, 1);
    assert.equal(g[0].studentId, "sRight", "the higher-rev edit wins, order-independent");
  }
});

test("a correction on one device and an edit on another both survive", () => {
  // The live bug: `server.groups ?? local.groups` took one side's whole list,
  // so one device's correction vanished. Here each device corrected a DIFFERENT
  // row (and holds a stale copy of the other's); both must land.
  const serverGroups = [
    row({ key: "k1", pageUploadIds: ["a"], rev: 3, studentId: "wrong1" }), // stale on server
    row({ key: "k2", pageUploadIds: ["b"], rev: 7, studentId: "right2" }), // server's edit
  ];
  const localGroups = [
    row({ key: "k1", pageUploadIds: ["a"], rev: 7, studentId: "right1" }), // local's edit
    row({ key: "k2", pageUploadIds: ["b"], rev: 3, studentId: "wrong2" }), // stale locally
  ];
  const { groups } = S.mergeGroups(serverGroups, undefined, localGroups, undefined);
  const by = Object.fromEntries(groups.map((g) => [g.key, g.studentId]));
  assert.equal(by.k1, "right1");
  assert.equal(by.k2, "right2");
  onePagePerRow(groups);
});

test("a removed row beats a stale copy that still has it", () => {
  // Device A removed the row (a tombstone at rev 5); device B still holds it at
  // rev 2 but never saw it go. Absence alone could not distinguish this from a
  // row B simply hasn't received, so the removal is recorded and wins.
  const serverGroups = [row({ key: "k1", pageUploadIds: ["a"], rev: 2, studentId: "s" })];
  const localRemoved = [{ key: "k1", rev: 5, opId: "t" }];
  for (const argOrder of [0, 1]) {
    const m = argOrder === 0
      ? S.mergeGroups(serverGroups, undefined, [], localRemoved)
      : S.mergeGroups([], localRemoved, serverGroups, undefined);
    assert.equal(m.groups, null, "the removed row does not come back");
    assert.equal(m.removed.length, 1, "the tombstone is kept to keep suppressing it");
  }
});

test("a re-created row with a higher rev wins over its own tombstone", () => {
  // Tombstones do not win forever: an id removed at rev 5 and then created anew
  // at rev 8 (same id, as a defensive case) comes back.
  const tomb = [{ key: "k1", rev: 5, opId: "t" }];
  const recreated = [row({ key: "k1", pageUploadIds: ["a"], rev: 8, studentId: "s" })];
  const { groups, removed } = S.mergeGroups(recreated, undefined, [], tomb);
  assert.equal(groups.length, 1);
  assert.equal(removed.length, 0);
});

test("a stale server copy loses to a fresh local edit of the same row", () => {
  // The direct misfiling shape: the account (server) has an old copy, the phone
  // (local) just corrected it. The fresh edit wins, so the correction is not
  // reverted onto the account's stale student. True whichever side is passed.
  const stale = [row({ key: "k1", pageUploadIds: ["a"], rev: 2, studentId: "sWrong" })];
  const fresh = [row({ key: "k1", pageUploadIds: ["a"], rev: 9, studentId: "sRight" })];
  assert.equal(S.mergeGroups(stale, undefined, fresh, undefined).groups[0].studentId, "sRight");
  assert.equal(S.mergeGroups(fresh, undefined, stale, undefined).groups[0].studentId, "sRight");
});

test("a split's pre-split row does not come back onto one child", () => {
  // Device A split k1 (pages a, b) into two rows and tombstoned k1. Device B
  // (server) still has k1 whole. The tombstone (rev 5) beats B's stale k1 (rev
  // 1), so only the two halves survive and neither page is on two rows.
  const serverGroups = [row({ key: "k1", pageUploadIds: ["a", "b"], rev: 1, studentId: "sOld" })];
  const localGroups = [
    row({ key: "h1", pageUploadIds: ["a"], rev: 5, studentId: "sX" }),
    row({ key: "h2", pageUploadIds: ["b"], rev: 5, studentId: null, unassigned: "split" }),
  ];
  const localRemoved = [{ key: "k1", rev: 5, opId: "t" }];
  for (const argOrder of [0, 1]) {
    const m = argOrder === 0
      ? S.mergeGroups(serverGroups, undefined, localGroups, localRemoved)
      : S.mergeGroups(localGroups, localRemoved, serverGroups, undefined);
    assert.deepEqual(m.groups.map((g) => g.key).sort(), ["h1", "h2"]);
    assert.ok(!m.groups.some((g) => g.key === "k1"), "the pre-split row is gone");
    onePagePerRow(m.groups);
  }
});

test("two devices splitting the same row never leave a page on two rows", () => {
  // Both devices split k1's pages a, b into fresh-id halves. All four rows have
  // distinct ids, so page a is claimed by two live rows and b by two more. The
  // dedup pass hands each page to the later (rev, opId) row and removes the
  // loser WHOLE, so no row is left with only some of its pages.
  const a = [
    row({ key: "a1", pageUploadIds: ["a"], rev: 5, opId: "m" }),
    row({ key: "a2", pageUploadIds: ["b"], rev: 5, opId: "m" }),
  ];
  const b = [
    row({ key: "b1", pageUploadIds: ["a"], rev: 6, opId: "n" }),
    row({ key: "b2", pageUploadIds: ["b"], rev: 6, opId: "n" }),
  ];
  const m = S.mergeGroups(a, undefined, b, undefined);
  onePagePerRow(m.groups);
  assert.equal(m.groups.length, 2, "one surviving row per page");
  assert.deepEqual(pagesOf(m.groups).sort(), ["a", "b"]);
});

test("parseSession keeps a row's identity and operation fields, and tombstones", () => {
  // These fields decide every merge; if a reload dropped any, two devices would
  // start disagreeing about which edit is newer. This fails the moment one is
  // not carried through.
  const raw = {
    v: 1,
    piles: [[{ key: "p", label: "x", bodyId: "a", stripId: null, pages: 1 }]],
    progress: null,
    pageUploadIds: ["a"],
    grading: null,
    groups: [
      { key: "KID", rev: 7, opId: "OP", setAside: true, pageUploadIds: ["a"], candidateIds: [], responses: [] },
    ],
    removed: [{ key: "GONE", rev: 3, opId: "t" }],
  };
  const p = S.parseSession(JSON.parse(JSON.stringify(raw)));
  assert.equal(p.groups[0].key, "KID", "stable id survives");
  assert.equal(p.groups[0].rev, 7, "rev survives");
  assert.equal(p.groups[0].opId, "OP", "opId survives");
  assert.equal(p.groups[0].setAside, true, "set-aside survives");
  assert.deepEqual(p.discarded, ["KID"], "the discarded mirror follows the row flag");
  assert.deepEqual(p.removed, [{ key: "GONE", rev: 3, opId: "t" }], "tombstones survive");
});

test("parseSession migrates an older session's discarded array onto the row", () => {
  // Rows saved before set-aside lived on the row carried it in a separate list
  // and had no rev. The row becomes the source of truth (rev 0, so any later
  // edit beats it), and the old list is honoured once.
  const raw = {
    v: 1,
    piles: [[{ key: "p", label: "x", bodyId: "a", stripId: null, pages: 1 }]],
    progress: null,
    pageUploadIds: ["a"],
    grading: null,
    groups: [{ key: "OLD", pageUploadIds: ["a"], candidateIds: [], responses: [] }],
    discarded: ["OLD"],
  };
  const p = S.parseSession(raw);
  assert.equal(p.groups[0].setAside, true, "migrated from the discarded list");
  assert.equal(p.groups[0].rev, 0, "a row with no rev reads as rev 0");
  assert.equal(typeof p.groups[0].opId, "string");
});

test("two separate runs mint distinct row ids -- never the positional key that collided", () => {
  // The old key was "group-" + i, so two devices each grading their own stack
  // both produced "group-0" and a merge dropped one. resolveScannedGroups now
  // mints a uuid per row, so two runs never share an id and no page loses its
  // row when the two sessions merge.
  const run = (ids) => C.resolveScannedGroups(ids.map((_, i) => [i]), [], [], ids, [], []);
  const a = run(["pg-a1", "pg-a2"]);
  const b = run(["pg-b1", "pg-b2"]);
  const keys = [...a, ...b].map((g) => g.key);
  assert.equal(new Set(keys).size, keys.length, "all ids distinct across two runs");
  assert.ok(!keys.some((k) => /^group-\d+$/.test(k)), "no positional group-N key");
  for (const g of [...a, ...b]) assert.equal(typeof g.opId, "string");
  // And they merge with no page on two rows and no id collision.
  const m = S.mergeGroups(a, undefined, b, undefined);
  const pages = (m.groups ?? []).flatMap((g) => g.pageUploadIds);
  assert.equal(new Set(pages).size, pages.length);
  assert.equal(m.groups.length, 4, "all four rows survive");
});

test("a set-aside made on one device is not flipped back by the other's stale copy", () => {
  // "Keep this group"/"Discard" is a per-row flag now, so it merges with the
  // row by (rev, opId) instead of a whole-side pick that discarded local keeps.
  const stale = [row({ key: "k1", pageUploadIds: ["a"], rev: 2, setAside: false, studentId: "s" })];
  const setAside = [row({ key: "k1", pageUploadIds: ["a"], rev: 6, setAside: true, studentId: "s" })];
  const m = S.mergeGroups(stale, undefined, setAside, undefined);
  assert.equal(m.groups[0].setAside, true, "the later set-aside holds");
});
