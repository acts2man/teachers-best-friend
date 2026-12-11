// A device's `rev` is seeded from the highest revision it has SEEN, so a device
// that fell behind stamps its edits low. Until this, that meant the teacher's
// LATER correction on a lagging phone lost to the computer's EARLIER one and
// the page was filed under the wrong child -- the headline case PR #225 set out
// to fix and did not (review of #225, blocker 1). Two of the four ways a device
// falls behind need no network fault at all: `paused` is
// adding || scanning || saving || cameraOpen || pendingUploads > 0.
//
// restampPendingOps lifts this device's UNSENT operations above everything the
// account holds, so the order is the order the SERVER accepted writes in. What
// counts as unsent is measured against the last AGREED state, not the account's
// current one: that is the only way to tell "this device edited this row" from
// "this device holds an old copy and the account moved on". These pin both
// directions, and the part worth saying out loud: the device whose write the
// server accepts later wins, even where its edit was made earlier.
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
const session = (over) => ({ piles: [[]], edited: [[]], pageUploadIds: [], groups: null, ...over });
/** Which student each page ends up on after a merge, keyed by upload id. */
const assignment = (merged) => {
  const out = {};
  for (const g of merged.groups ?? []) for (const u of g.pageUploadIds) out[u] = g.studentId;
  return out;
};

test("the lagging device's later correction wins, not the device that polled more", () => {
  // Both devices last agreed on this row, unmatched, at revision 5.
  const agreed = session({
    groups: [row({ key: "k1", rev: 5, opId: "base", studentId: null, pageUploadIds: ["pg1"] })],
  });
  // The computer, current at revision 7, edits FIRST -> rev 8.
  const server = session({
    groups: [row({ key: "k1", rev: 8, opId: "computer", studentId: "DANIEL", pageUploadIds: ["pg1"] })],
  });
  // The phone, pinned at 5 (an upload in flight, a failed poll), corrects the
  // same row LATER -> rev 6, below the computer's 8.
  const local = session({
    groups: [row({ key: "k1", rev: 6, opId: "phone", studentId: "ELLA", pageUploadIds: ["pg1"] })],
  });

  const naive = S.mergeSessions(server, local);
  assert.equal(assignment(naive).pg1, "DANIEL", "guard: the unlifted merge is what filed the wrong child");

  const merged = S.mergeSessions(server, S.restampPendingOps(agreed, server, local, 7));
  assert.equal(assignment(merged).pg1, "ELLA", "the teacher's later correction on the lagging phone survives");
});

test("a row this device only adopted is not promoted over the account's newer edit", () => {
  // The device adopted this row and has not touched it since.
  const adopted = row({ key: "k1", rev: 4, opId: "same", studentId: "GRACE", pageUploadIds: ["pg1"] });
  const agreed = session({ groups: [adopted] });
  const local = session({ groups: [adopted] });
  // The other device has since corrected it.
  const server = session({
    groups: [row({ key: "k1", rev: 9, opId: "newer", studentId: "HENRY", pageUploadIds: ["pg1"] })],
  });
  const lifted = S.restampPendingOps(agreed, server, local, 9);
  assert.equal(lifted.groups[0].rev, 4, "an unedited row keeps its rev");
  assert.equal(
    assignment(S.mergeSessions(server, lifted)).pg1,
    "HENRY",
    "the account's newer edit still wins -- a stale copy is never promoted",
  );
});

test("several unsent edits keep their own order once lifted", () => {
  const base = row({ key: "a", rev: 20, opId: "s", pageUploadIds: ["p1"] });
  const agreed = session({ groups: [base] });
  const server = session({ groups: [base] });
  const local = session({
    groups: [
      base,
      row({ key: "b", rev: 2, opId: "lb", studentId: "B", pageUploadIds: ["p2"] }),
      row({ key: "c", rev: 5, opId: "lc", studentId: "C", pageUploadIds: ["p3"] }),
    ],
  });
  const lifted = S.restampPendingOps(agreed, server, local, 20);
  const byKey = Object.fromEntries(lifted.groups.map((g) => [g.key, g.rev]));
  assert.equal(byKey.a, 20, "the agreed row is untouched");
  assert.ok(byKey.b > 20 && byKey.c > 20, "both new rows land above everything the account holds");
  assert.ok(byKey.c > byKey.b, "the later of this device's own edits stays later");
});

test("an unsent removal is lifted too, so a split's pre-split row stays gone", () => {
  // The computer re-confirmed the pre-split row at a high rev while the phone
  // was pinned; the phone then split it. Unlifted, the pre-split row came back
  // and both children's pages landed on one student (review of #225, blocker 2).
  const agreed = session({
    groups: [row({ key: "k1", rev: 5, opId: "base", studentId: null, pageUploadIds: ["pgA", "pgB"] })],
  });
  const server = session({
    groups: [row({ key: "k1", rev: 10, opId: "computer", studentId: "AIDAN", pageUploadIds: ["pgA", "pgB"] })],
  });
  const local = session({
    groups: [
      row({ key: "h1", rev: 6, opId: "lh1", studentId: "AIDAN", pageUploadIds: ["pgA"] }),
      row({ key: "h2", rev: 6, opId: "lh2", studentId: "BELLA", pageUploadIds: ["pgB"] }),
    ],
    removed: [{ key: "k1", rev: 6, opId: "ltomb" }],
  });

  const naive = S.mergeSessions(server, local);
  assert.equal(assignment(naive).pgB, "AIDAN", "guard: unlifted, Bella's page was filed under Aidan");

  const merged = S.mergeSessions(server, S.restampPendingOps(agreed, server, local, 10));
  const a = assignment(merged);
  assert.equal(a.pgA, "AIDAN", "Aidan keeps his own page");
  assert.equal(a.pgB, "BELLA", "Bella's page is Bella's");
  assert.ok(!(merged.groups ?? []).some((g) => g.key === "k1"), "the pre-split row does not come back");
  const pages = (merged.groups ?? []).flatMap((g) => g.pageUploadIds);
  assert.equal(new Set(pages).size, pages.length, "no page sits on two rows");
});

test("lifting is idempotent once the account has the write", () => {
  // Once the server accepts it, the row matches the agreed state, so a second
  // pass must not keep inflating revs -- that would make this device win every
  // future conflict regardless of recency.
  const accepted = row({ key: "k1", rev: 12, opId: "phone", studentId: "ELLA", pageUploadIds: ["pg1"] });
  const agreed = session({ groups: [accepted] });
  const server = session({ groups: [accepted] });
  const local = session({ groups: [accepted] });
  assert.equal(S.restampPendingOps(agreed, server, local, 12).groups[0].rev, 12);
});

test("with no agreed state yet, every local operation counts as unsent", () => {
  // A first sync or an offline start: none of this has been accepted, so all of
  // it must rank above whatever the account happens to hold.
  const server = session({ groups: [row({ key: "s1", rev: 30, opId: "srv", pageUploadIds: ["ps"] })] });
  const local = session({ groups: [row({ key: "k1", rev: 1, opId: "mine", pageUploadIds: ["pg1"] })] });
  const lifted = S.restampPendingOps(null, server, local, 30);
  assert.ok(lifted.groups[0].rev > 30, "an offline start is not outranked by the account");
});

test("nothing to lift returns the same session object", () => {
  const same = row({ key: "k1", rev: 3, opId: "o1" });
  const agreed = session({ groups: [same] });
  const local = session({ groups: [same] });
  assert.equal(S.restampPendingOps(agreed, agreed, local, 3), local, "no pending ops, no copy");
});
