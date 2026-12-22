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
function resolve(reads, students = roster, options) {
  const names = [];
  const groups = reads.map((pile) =>
    pile.map((r) => {
      const page = names.length;
      const [name, confidence] = Array.isArray(r) ? r : [r ?? "", r ? 95 : 0];
      names.push({ page, name, confidence, ...(r === null ? { failed: true } : {}) });
      return page;
    }),
  );
  return C.resolveScannedGroups(groups, names, [], names.map((_, i) => "u" + i), students, [], options);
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
    [["Ana Lopez", ["Bcn Carter", 45]], 1, ["Ana Lopez", "Bcn Carter"]],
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

test("a brother or sister is another student, on the roster or not", () => {
  for (const [a, b] of [["Ethan", "Emma"], ["Daniel", "David"], ["Daniel", "Danielle"], ["Ana", "Ava"], ["Jose", "Josue"], ["Jason", "Mason"], ["Luis", "Lucas"]])
    for (const students of [[student("a", a + " Ruiz")], [student("a", a + " Ruiz"), student("b", b + " Ruiz")], []])
      for (const pile of [[a + " Ruiz", b + " Ruiz"], [b + " Ruiz", a + " Ruiz"]]) {
        const [row] = resolve([pile], students);
        assert.equal(row.unassigned, "mixed", `${pile.join("|")} with ${students.length} on the roster`);
        asked(row);
      }
});

test("piles that are each one page out are asked about, with no roster too", () => {
  const rows = resolve([["Ana Lopez", "Ben Carter"], ["Ben Carter", "Cy Young"], ["Cy Young", "Dee Park"], ["Dee Park", "Eli Stone"]], []);
  assert.deepEqual(rows.map((r) => r.unassigned), ["mixed", "mixed", "mixed", "mixed"]);
  assert.deepEqual(resolve([["Ana Lopez", "Zoe Newkid"], ["Ben Carter", "Zoe Newkid"]]).map((r) => r.unassigned), ["mixed", "mixed"]);
});

test("one student's name written differently on each page is still one student", () => {
  for (const pile of [["Ana Lopez", "Ana Lopez"], ["Ana", "Ana Lopez"], ["Maria", "Maria Garcia"], ["Ana Lopez", "Ana Lopes"], ["Ana Lopez", ["Xq", 30]], ["Ana Lopez", null], ["Ana Lopez", "Lopez Ana"], ["Ana Lopez", "A. Lopez"], ["Ben Carter", "Benjamin Carter"], ["Ana Lopez", "Ana Maria Lopez"], ["Ana Lopez", ["Anq Lopez", 50]]]) {
    const [row] = resolve([pile]);
    assert.notEqual(row.unassigned, "mixed", pile.join("|"));
  }
  assert.equal(resolve([["Ana Lopez", "Ana L."]])[0].studentId, "ana");
});

test("a line printed on every sheet does not turn the class into questions", () => {
  const rows = resolve([["Ana Lopez", "Hope Always"], ["Ben Carter", "Hope Always"], ["Cy Young", "Hope Always"]]);
  assert.deepEqual(rows.map((r) => r.studentId), ["ana", "ben", "cy"]);
  const read = resolve([["Ana Lopez", "Hope Always"], ["Ben Carter", "Hope Always!"], ["Cy Young", "HOPE, ALWAYS"]]);
  assert.deepEqual(read.map((r) => r.studentId), ["ana", "ben", "cy"], "read a little differently each time");
});

test("a printed line is known from the piles already on the screen", () => {
  const all = [["Ana Lopez", "Hope Always"], ["Ben Carter", "Hope Always"], ["Cy Young", "Hope Always"]];
  const names = all.flat().map((name, page) => ({ page, name, confidence: 95 }));
  const ids = names.map((_, i) => "u" + i);
  const [alone] = C.resolveScannedGroups([[4, 5]], names, [], ids, roster);
  assert.equal(alone.unassigned, "mixed", "one pile on its own cannot tell");
  const [row] = C.resolveScannedGroups([[4, 5]], names, [], ids, roster, [], { others: [[0, 1], [2, 3]] });
  assert.equal(row.studentId, "cy");
});

test("in a stack split by names, a nameless paper under the student before it is asked about", () => {
  const stack = [["Ana Lopez", ""], ["Ben Carter", "", "", ""], ["Cy Young", ""], ["Maria Garcia", "Maria Garcia"]];
  const byName = { byName: () => true };
  const rows = resolve(stack, roster, byName);
  assert.deepEqual(rows.map((r) => r.studentId), ["ana", null, "cy", "mga"]);
  asked(rows[1]);
  assert.equal(rows[1].unassigned, "long");
  assert.equal(rows[1].mixedAt, 2, "splits after the usual two pages");
  const back = S.parseSession(JSON.parse(JSON.stringify({ v: 1, piles: [], groups: rows, discarded: [], pageUploadIds: [], progress: null })));
  assert.deepEqual([back.groups[1].unassigned, back.groups[1].mixedAt], ["long", 2]);
  assert.equal(resolve(stack)[1].studentId, "ben", "a pile the teacher declared is as long as they say");
  assert.equal(resolve([["Ana Lopez", ""], ["Ben Carter", "Ben Carter", "Ben Carter"], ["Cy Young", ""], ["Maria Garcia", ""]], roster, byName)[1].studentId, "ben", "an extra page with their name on it is theirs");
  assert.ok(resolve([["Ana Lopez", ""], ["Ben Carter", "", ""]], roster, byName).every((r) => r.studentId), "two papers are too few to know the usual length");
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
