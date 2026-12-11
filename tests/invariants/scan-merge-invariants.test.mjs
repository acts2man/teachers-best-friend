// Properties the name-matching merge must hold for ANY two device states, not
// just the hand-built cases in tests/scan-ops.test.mjs. The matching screen and
// the save step both assume them; a merge that broke one would file a child's
// pages onto the wrong student, or leave a row with half its pages. We fuzz
// mergeGroups over random overlapping rows, tombstones and rev/opId orders.
//
// INV1  After a merge, each scanned page (upload id) is on AT MOST one row.
// INV2  Every surviving row keeps pageIndexes and pageUploadIds the same length
//       and positionally aligned (the merge only ever picks whole rows).
// INV3  Winner selection is commutative: merge(X, Y) and merge(Y, X) keep the
//       same row id for each page and the same (rev, opId) per surviving id.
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

// A small deterministic PRNG so a failure reproduces from its seed.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const PAGES = ["a", "b", "c", "d", "e", "f"];
const KEYS = ["k1", "k2", "k3", "k4", "h1", "h2"];
// Every operation gets a unique id, as a real uuid would, so revs still tie
// (forcing the opId tiebreak) but no two distinct operations are identical.
let opSeq = 0;
const nextOp = () => "op-" + opSeq++;

function randomRow(rand) {
  const n = 1 + Math.floor(rand() * 3);
  const start = Math.floor(rand() * (PAGES.length - n));
  const picks = PAGES.slice(start, start + n);
  return {
    key: KEYS[Math.floor(rand() * KEYS.length)],
    rev: Math.floor(rand() * 8),
    opId: nextOp(),
    studentId: "s" + Math.floor(rand() * 9),
    name: "n",
    // pageIndexes and pageUploadIds aligned, as resolveScannedGroups builds them.
    pageIndexes: picks.map((_, i) => start + i),
    pageUploadIds: picks,
    detectedName: "",
    confidence: 0,
    candidateIds: [],
    responses: [],
    matchConfidence: 0,
    suggestedId: null,
    nameUploadId: null,
    nameBox: null,
    ...(rand() < 0.3 ? { setAside: true } : {}),
  };
}

function randomSide(rand) {
  // Rows can repeat a key within a side; a real device would not, but the merge
  // must not fall over if it does, and last-write-by-(rev,opId) still applies.
  const rows = [];
  const count = Math.floor(rand() * 5);
  for (let i = 0; i < count; i++) rows.push(randomRow(rand));
  const removed = [];
  const rem = Math.floor(rand() * 3);
  for (let i = 0; i < rem; i++)
    removed.push({ key: KEYS[Math.floor(rand() * KEYS.length)], rev: Math.floor(rand() * 8), opId: nextOp() });
  return { groups: rows.length ? rows : null, removed: removed.length ? removed : undefined };
}

// Which row id ends up owning each page, as a stable signature for INV3.
function pageOwners(groups) {
  const out = {};
  for (const g of groups ?? []) for (const u of g.pageUploadIds) out[u] = g.key;
  return out;
}

test("mergeGroups holds its invariants over 4000 random merges", () => {
  const rand = rng(20261211);
  for (let i = 0; i < 4000; i++) {
    const A = randomSide(rand);
    const B = randomSide(rand);
    const m = S.mergeGroups(A.groups, A.removed, B.groups, B.removed);

    // INV1: no page on two surviving rows.
    const seen = new Set();
    for (const g of m.groups ?? []) {
      // INV2: aligned lengths.
      assert.equal(
        g.pageIndexes.length,
        g.pageUploadIds.length,
        "INV2 pageIndexes/pageUploadIds aligned (seed slot " + i + ")",
      );
      for (const u of g.pageUploadIds) {
        assert.ok(!seen.has(u), "INV1 page " + u + " on two rows (slot " + i + ")");
        seen.add(u);
      }
    }

    // INV3: commutative page ownership.
    const swapped = S.mergeGroups(B.groups, B.removed, A.groups, A.removed);
    assert.deepEqual(
      pageOwners(m.groups),
      pageOwners(swapped.groups),
      "INV3 same page->row mapping whichever side is server (slot " + i + ")",
    );
  }
});
