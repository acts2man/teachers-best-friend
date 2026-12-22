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
  for (const pile of [["Ana Lopez", "Ana Lopez"], ["Ana", "Ana Lopez"], ["Maria", "Maria Garcia"], ["Ana Lopez", ["Ana Lopes", 60]], ["Ana Lopez", ["Xq", 30]], ["Ana Lopez", null], ["Ana Lopez", "Lopez Ana"], ["Ana Lopez", "A. Lopez"], ["Ben Carter", "Benjamin Carter"], ["Ana Lopez", "Ana Maria Lopez"], ["Ana Lopez Cruz", "Ana Lopez"], ["Ana Lopez", "Ana Lopez Cruz"], ["Ana Lopez", ["Anq Lopez", 50]]]) {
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

test("a vague name does not hide that two others differ", () => {
  const maria = [student("mg", "Maria Garcia"), student("mz", "Maria Guzman")];
  for (const [a, b, c] of [["Maria", "Maria Garcia", "Maria Guzman"], ["Maria Garcia", "Maria", "Maria Guzman"], ["M. Garcia", "Maria Garcia", "Mario Garcia"]])
    for (const conf of [72, 80, 95]) {
      const [row] = resolve([[[a, conf], [b, 96], [c, 90]]], maria);
      assert.equal(row.unassigned, "mixed", `${a} / ${b} / ${c} at ${conf}`);
      assert.equal(row.mixedAt, 2);
    }
});

test("names that only look related are two children", () => {
  for (const [a, b] of [["Alexander", "Alejandra"], ["Anthony", "Antonio"], ["Jose", "Joseph"], ["Isabel", "Isabella"], ["Christina", "Christine"], ["Andrew", "Andres"]])
    assert.equal(resolve([[[a + " Ruiz", 96], [b + " Ruiz", 95]]], [student("a", a + " Ruiz")])[0].unassigned, "mixed", `${a} / ${b}`);
  for (const [a, b] of [["Christopher", "Chris"], ["Alexander", "Alex"], ["Samuel", "Sam"], ["Michael", "Mike"], ["Michael", "Mikey"]])
    assert.equal(resolve([[[a + " Ruiz", 96], [b + " Ruiz", 95]]], [student("a", a + " Ruiz")])[0].studentId, "a", `${a} / ${b}`);
});

test("the teacher's name printed on every sheet asks nothing, though a student shares it", () => {
  const kids = ["Ana Lopez", "Ben Carter", "Cy Young", "Dee Park", "Maria Garcia"];
  const rows = resolve(kids.map((k) => [k, "Mrs. Garcia"]), kids.map((k, i) => student("k" + i, k)));
  assert.deepEqual(rows.map((r) => r.studentId), ["k0", "k1", "k2", "k3", "k4"]);
});

test("a whole second name counts even when it was read shakily and is off the roster", () => {
  assert.equal(resolve([["Ana Lopez", ["Zoe Newkid", 45]]])[0].unassigned, "mixed");
  assert.equal(resolve([["Ana Lopez", ["Zoe Newkid", 30]]])[0].studentId, "ana");
});

test("both papers of one student keep their pages on the student's record", () => {
  const answer = [{ questionId: "q1", studentAnswer: "4", verdict: "match", confidence: 90 }];
  const group = (key, ids) => ({ key, studentId: "ana", name: "Ana Lopez", pageUploadIds: ids, pageIndexes: [], responses: answer, confidence: 95, candidateIds: [], detectedName: "Ana Lopez" });
  const a = { id: "t", classId: "c1", questions: [{ id: "q1", number: "1", text: "2+2", correctAnswer: "4" }], responses: [], uploadIds: [], studentUploadIds: { ana: ["old"] } };
  const saved = C.applyScannedGroups(a, roster, "c1", [group("g0", ["u0"]), group("g1", ["u1"])]);
  assert.deepEqual(saved.assessment.studentUploadIds.ana, ["old", "u0", "u1"]);
});

test("one given name, two family names: two children, on the roster or not", () => {
  for (const [a, b] of [["Juan Li", "Juan Reiz"], ["Maria Garcia", "Maria Guzman"], ["Maria Garcia", "Maria Garza"], ["Jose Li", "Jose Lin"], ["Ana Lopez Cruz", "Ana Lopez Vega"], ["Alexander Kim", "Alexa Kim"], ["Robert Kim", "Roberto Kim"]])
    for (const students of [[student("a", a)], [student("b", b)], []])
      assert.equal(resolve([[a, b]], students)[0].unassigned, "mixed", `${a} / ${b} with ${students.map((s) => s.name)}`);
});

test("one child with two family names, written in different ways, is asked nothing", () => {
  for (const other of ["Jose G.", "J. Garcia", "Garcia Lopez, Jose", "Jose Garcia", "Jose Lopez", "Jose Garcia-Lopez", "Jose GarciaLopez", "Jose"])
    assert.equal(resolve([["Jose Garcia Lopez", other]], [student("j", "Jose Garcia Lopez")])[0].unassigned, undefined, other);
  assert.equal(resolve([[["Ana Gonzalez", 96], ["Ana Gonzales", 60]]], [student("a", "Ana Gonzalez")])[0].studentId, "a", "read shakily, one letter is a misreading");
});

test("the same children together in several piles are not lines printed on the sheet", () => {
  const pile = ["Ana Lopez", "Ben Carter", "Cy Young"];
  for (const students of [[], [student("ana", "Ana Lopez")], roster])
    for (const row of resolve([pile, pile, pile], students)) asked(row);
});

test("names in another alphabet are compared as written", () => {
  assert.equal(resolve([["Ana Lopez", "Иван Петров"]])[0].unassigned, "mixed");
  assert.equal(resolve([["李明", "王芳"]], [student("a", "李明"), student("b", "王芳")])[0].unassigned, "mixed");
  assert.equal(resolve([["Ana Lopez", "Иван Lopez"]])[0].unassigned, "mixed");
  assert.notEqual(resolve([["李明", "李明"]], [student("a", "李明")])[0].unassigned, "mixed");
});

test("the same words in another order are not always one child", () => {
  for (const [a, b] of [["Juan Carlos Perez", "Carlos Juan Perez"], ["Ana Maria Lopez", "Maria Ana Lopez"], ["Ana de la Cruz", "Ana L."], ["Jose Garcia", "J"], ["Jose Garcia", "Jose Martin"]])
    assert.equal(resolve([[a, b]], [student("a", a)])[0].unassigned, "mixed", `${a} / ${b}`);
});

test("a line on every sheet asks nothing when students have two papers each, or few names were read", () => {
  const two = roster.slice(0, 4).flatMap((s) => [[s.name, "Hope Always"], [s.name, "Hope Always"]]);
  assert.ok(resolve(two).every((r) => r.studentId));
  const few = [["Ana Lopez", "Hope Always", "Room Twelve"], ["Ben Carter", "Hope Always", "Room Twelve"], ...Array(4).fill(["", "Hope Always", "Room Twelve"])];
  assert.ok(resolve(few).every((r) => r.unassigned !== "mixed"));
});

test("a first name alone is not the child of an initial and another family name", () => {
  for (const [a, b, kids] of [["Jose", "J. Martin", ["Jose Garcia", "Juan Martin"]], ["Eli", "E. Martinez", ["Eli Garcia", "Ema Martinez"]], ["Ana", "A. Martin", ["Ana Lopez"]]])
    for (const pile of [[a, b], [b, a]])
      assert.equal(resolve([pile], kids.map((k) => student(k, k)))[0].unassigned, "mixed", pile.join(" / "));
});

test("a name spelled two ways is asked about, with the student it fits one tap away (SCAN-9)", () => {
  for (const [on, other, conf = 95] of [
    ["Ana Gonzalez", "Ana Gonzales"],
    ["Ana Lopez", "Ana Lopes"],
    ["Jose Garcia Lopez", "Jose Garcla Lopez"],
    ["Luis Martin", "Luis Martinez"],
    ["Luis Martin", "Luis Martinez", 50],
    ["Luis Martinez", "Luis Martin", 50],
    // The L is Lopez only if Garcia was left out.
    ["Jose Garcia Lopez", "Jose L."],
  ])
    for (const pile of [[on, [other, conf]], [[other, conf], on]]) {
      const [row] = resolve([pile], [student("s", on), student("z", "Zed Quill")]);
      const what = JSON.stringify(pile);
      assert.equal(row.unassigned, "mixed", what);
      assert.equal(row.studentId, null, what);
      assert.deepEqual([row.candidateIds, row.suggestedId], [["s"], "s"], what);
      assert.equal(row.mixedAt, 1, what);
    }
  // Off the roster there is nobody to suggest.
  const [row] = resolve([["Ana Gonzalez", "Ana Gonzales"]], [student("z", "Zed Quill")]);
  assert.equal(row.unassigned, "mixed");
  asked(row);
});

test("two children the roster tells apart get no suggestion, however alike they look", () => {
  const [row] = resolve([["Ana Gonzalez", "Ana Gonzales"]], [student("z", "Ana Gonzalez"), student("s", "Ana Gonzales")]);
  assert.equal(row.unassigned, "mixed");
  asked(row);
});

test("a first name on its own, read shakily and off the roster, is somebody else's (SCAN-9)", () => {
  assert.equal(resolve([["Ana Lopez", ["Zoe", 45]]])[0].unassigned, "mixed");
  assert.equal(resolve([["Ana Lopez", ["Zoe", 30]]])[0].studentId, "ana", "under 40 it is noise");
  for (const shaky of ["Anq", "An", "Lopz", "Ana"])
    assert.equal(resolve([["Ana Lopez", [shaky, 50]]])[0].studentId, "ana", shaky + " is Ana's own name");
});
