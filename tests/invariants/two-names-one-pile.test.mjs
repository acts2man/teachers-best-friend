// A student's work is never silently filed under another student (22 Dec 2026).
//
// "Next student" is one tap, and a teacher forgets it. The pile then holds two
// children's papers, both names clearly read, and the app used to keep the more
// confident one: pre-filled at 96%, both children's answers graded as one, the
// second child's name mentioned nowhere. A pile that carries the names of
// different people is now always the teacher's question.
import test from "node:test";
import assert from "node:assert/strict";
import { bundle } from "./lib/bundle.mjs";

const C = bundle("lib/teacher-class-scan.ts");
const S = bundle("lib/scan-session.ts");
const student = (id, name) => ({ id, classId: "c", name, color: "#000", evidence: [], notes: "" });
const roster = [student("ana", "Ana Lopez"), student("ben", "Ben Carter"), student("cy", "Cy Young"), student("mga", "Maria Garcia"), student("mgu", "Maria Guzman")];
/** reads[g][p] = name | [name, confidence] | null (failed read) */
function resolve(reads, students = roster) {
  const names = [];
  const groups = reads.map((pile) =>
    pile.map((r) => {
      const page = names.length;
      const [name, confidence] = Array.isArray(r) ? r : [r ?? "", r ? 95 : 0];
      names.push({ page, name, confidence, ...(r === null ? { failed: true } : {}) });
      return page;
    }),
  );
  return C.resolveScannedGroups(groups, names, [], names.map((_, i) => "u" + i), students);
}
const asked = (row) => assert.deepEqual([row.studentId, row.candidateIds, row.suggestedId, row.matchConfidence], [null, [], null, 0]);

test("two students in one pile: nobody is pre-filled, and the row says where to split", () => {
  for (const [pile, at, names] of [
    [["Ana Lopez", "Ben Carter"], 1, ["Ana Lopez", "Ben Carter"]],
    [["Ana Lopez", "", "Ben Carter", ""], 2, ["Ana Lopez", "Ben Carter"]],
    [["", "Ana Lopez", "Ana Lopez", "Ben Carter"], 3, ["Ana Lopez", "Ben Carter"]],
    [["Ana Lopez", "Ben Carter", "Ana Lopez"], 1, ["Ana Lopez", "Ben Carter"]],
    [["Ana Lopez", "Ben Carter", "Cy Young"], 1, ["Ana Lopez", "Ben Carter", "Cy Young"]],
    [["Maria Garcia", "Maria Guzman"], 1, ["Maria Garcia", "Maria Guzman"]],
    // A student on nobody's roster is still another person.
    [["Ana Lopez", "Zoe Newkid"], 1, ["Ana Lopez", "Zoe Newkid"]],
    // Shakily read, but it is a student in this class.
    [["Ana Lopez", ["Ben Carter", 40]], 1, ["Ana Lopez", "Ben Carter"]],
  ]) {
    const [row] = resolve([pile]);
    assert.equal(row.unassigned, "mixed", pile.join("|"));
    asked(row);
    assert.equal(row.mixedAt, at, pile.join("|"));
    assert.deepEqual(row.mixedNames, names);
  }
});

test("a page of another student's slipped into a pile is caught when that student has a pile too", () => {
  const rows = resolve([["Ana Lopez", "Ben Carter"], ["Ben Carter"], ["Cy Young"]]);
  assert.equal(rows[0].unassigned, "mixed");
  assert.deepEqual(rows.slice(1).map((r) => r.studentId), ["ben", "cy"]);
  const newkid = resolve([["Ana Lopez", "Zoe Newkid"], ["Zoe Newkid"]]);
  assert.equal(newkid[0].unassigned, "mixed", "a name with a pile of its own is a person, not a motto");
});

test("one student's name written differently on each page is still one student", () => {
  for (const pile of [["Ana Lopez", "Ana Lopez"], ["Ana", "Ana Lopez"], ["Maria", "Maria Garcia"], ["Ana Lopez", "Ana Lopes"], ["Ana Lopez", ["Xq", 30]], ["Ana Lopez", null]]) {
    const [row] = resolve([pile]);
    assert.notEqual(row.unassigned, "mixed", pile.join("|"));
  }
  assert.equal(resolve([["Ana Lopez", "Ana L."]])[0].studentId, "ana");
});

test("a line printed on every sheet does not turn the class into questions", () => {
  const rows = resolve([["Ana Lopez", "Hope Always"], ["Ben Carter", "Hope Always"], ["Cy Young", "Hope Always"]]);
  assert.deepEqual(rows.map((r) => r.studentId), ["ana", "ben", "cy"]);
});

test("a paper whose name was not read is asked about, not saved as an invented student", () => {
  const rows = resolve([["Ana Lopez"], [""], [null], [["Bcn Xarfer", 40]], ["Zoe Newkid"]]);
  assert.deepEqual(rows.map((r) => r.unassigned || false), [false, "unread", "unread", "unread", false]);
  for (const r of rows.slice(1)) assert.equal(r.studentId, null);
  assert.deepEqual(resolve([[""], ["Zoe Newkid"]], []).map((r) => r.unassigned || false), [false, false], "no roster yet: everyone is new");
});

test("an open question survives a reload", () => {
  const rows = [...resolve([["Ana Lopez", "Ben Carter"]]), ...resolve([[""]]).map((r) => ({ ...r, key: "x" }))];
  const back = S.parseSession(JSON.parse(JSON.stringify({ v: 1, piles: [], groups: rows, discarded: [], pageUploadIds: ["u0", "u1"], progress: null })));
  assert.deepEqual(back.groups.map((g) => g.unassigned), ["mixed", "unread"]);
  assert.equal(back.groups[0].mixedAt, 1);
  assert.deepEqual(back.groups[0].mixedNames, ["Ana Lopez", "Ben Carter"]);
  const bad = S.parseSession({ v: 1, piles: [], groups: [{ ...rows[0], mixedAt: 9 }], discarded: [], pageUploadIds: [], progress: null });
  assert.equal(bad.groups[0].mixedAt, undefined, "never a split outside the row");
});

test("random piles: a pre-filled row never holds a page that carries another rostered student's name", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let filled = 0;
  for (let t = 0; t < 4000; t++) {
    const piles = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () =>
      Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => (rnd() < 0.35 ? "" : [roster[Math.floor(rnd() * roster.length)].name, 40 + Math.floor(rnd() * 60)])),
    );
    const flat = piles.flat();
    for (const row of resolve(piles)) {
      if (!row.studentId) continue;
      filled++;
      for (const p of row.pageIndexes)
        if (flat[p]) assert.equal(roster.find((s) => s.name === flat[p][0]).id, row.studentId, JSON.stringify(piles));
    }
  }
  assert.ok(filled > 1000, "the check saw plenty of pre-filled rows");
});

test("the pages allowed for one student are what one grading request takes", () => {
  const { analyzeInput } = bundle("lib/analyze-shared.ts");
  const ask = (n) => analyzeInput.safeParse({ mode: "class_scan", assessmentId: "a", uploadIds: Array.from({ length: n }, (_, i) => "u" + i), pageGroups: [Array.from({ length: n }, (_, i) => i)] }).success;
  assert.equal(ask(C.MAX_PAGES_PER_STUDENT), true);
  assert.equal(ask(C.MAX_PAGES_PER_STUDENT + 1), false);
});
