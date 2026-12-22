// Two devices with one class scan open (SCAN-10). What this pins, over
// thousands of random edits made on both since they last agreed:
//
//   - a correction made on one device is never undone by the other;
//   - two different answers for one paper become a question, never a guess;
//   - no page sits in two rows or two piles, and none is lost;
//   - each row's page positions point at its own pages.
import test from "node:test";
import assert from "node:assert/strict";
import { bundle } from "./lib/bundle.mjs";

const S = bundle("lib/scan-session.ts");
const M = bundle("lib/scan-merge.ts");
const kids = ["ana", "ben", "cy", "dee", "eli"];
const page = (id) => ({ key: "k-" + id, label: "Page", bodyId: id, stripId: null, pages: 1 });
const row = (key, pages, studentId, over = {}) => ({
  key, studentId, name: studentId ?? "", pageUploadIds: pages, pageIndexes: [], detectedName: "", confidence: 90,
  responses: [{ questionId: "q1", studentAnswer: key, verdict: "match", confidence: 90 }], candidateIds: [], matchConfidence: 90,
  suggestedId: null, nameUploadId: null, nameBox: null, unassigned: false, ...over,
});
const scan = (groups, over = {}) => {
  const ids = (groups ?? []).flatMap((g) => g.pageUploadIds);
  return S.parseSession({
    v: 1, piles: groups ? groups.map((g) => g.pageUploadIds.map(page)) : [[]], progress: null, groups: groups && M.alignRows(groups, ids),
    discarded: [], pageUploadIds: ids, grading: null, ...over,
  });
};
const copy = (s) => JSON.parse(JSON.stringify(s));
const choose = (s, key, studentId) => {
  const next = copy(s);
  Object.assign(next.groups.find((g) => g.key === key), { studentId, name: studentId, unassigned: false, candidateIds: [], suggestedId: null });
  return next;
};
const settled = (g) => (g && !g.unassigned && !g.candidateIds.length ? g.studentId : null);
const rowOf = (s, id) => (s.groups ?? []).find((g) => g.pageUploadIds.includes(id));

const agreedOn = scan([row("group-0", ["p1"], "ana"), row("group-1", ["p2"], "ben"), row("group-2", ["p3"], "cy")]);

test("corrections to different papers on two devices both stand", () => {
  const out = S.mergeSessions(choose(agreedOn, "group-0", "dee"), choose(agreedOn, "group-1", "eli"), "me", agreedOn);
  assert.deepEqual(out.groups.map((g) => g.studentId), ["dee", "eli", "cy"]);
});

test("one paper given to two different students is asked about, with both offered", () => {
  const out = S.mergeSessions(choose(agreedOn, "group-0", "dee"), choose(agreedOn, "group-0", "eli"), "me", agreedOn);
  const [g] = out.groups;
  assert.deepEqual([g.studentId, g.unassigned, g.suggestedId], [null, "clash", null]);
  assert.deepEqual([...g.candidateIds].sort(), ["dee", "eli"]);
  assert.deepEqual([...g.clashNames].sort(), ["dee", "eli"]);
  // Kept through the account and a reload.
  const back = S.parseSession(copy(out)).groups[0];
  assert.deepEqual([back.unassigned, back.clashNames, back.candidateIds], ["clash", g.clashNames, g.candidateIds]);
  // Answered on one device, the answer stands on the other.
  assert.equal(S.mergeSessions(out, choose(out, "group-0", "eli"), "me", out).groups[0].studentId, "eli");
});

test("the same choice on both devices is not a question", () => {
  const out = S.mergeSessions(choose(agreedOn, "group-0", "dee"), choose(agreedOn, "group-0", "dee"), "me", agreedOn);
  assert.equal(settled(out.groups[0]), "dee");
});

test("one picture given to two students stays with both, whatever either device changes", () => {
  // The same file added twice keeps one page id, so two rows hold it.
  const twins = scan([row("group-0", ["p1"], "ana"), row("group-1", ["p1"], "ben"), row("group-2", ["p2", "p3"], "cy")]);
  const who = (s) => s.groups.map((g) => [g.key, settled(g)]);
  const edited = choose(twins, "group-2", "dee");
  for (const [server, local] of [[twins, edited], [edited, twins], [choose(twins, "group-1", "eli"), edited]])
    for (const base of [twins, null]) {
      if (!base && server !== edited && local !== twins) continue;
      const out = S.mergeSessions(server, local, "me", base);
      assert.deepEqual(who(out).slice(0, 2), [["group-0", "ana"], ["group-1", server.groups[1].studentId]]);
    }
  // Also beside a paper split on the other device, which does settle an overlap.
  const mixed = scan([row("group-0", ["p1", "p2"], "ana"), row("group-1", ["p1"], "ben")]);
  const split = copy(mixed);
  split.groups.splice(0, 1, row("group-0-1", ["p1"], "ana"), row("group-0-2", ["p2"], null, { unassigned: "split" }));
  split.groups = M.alignRows(split.groups, split.pageUploadIds);
  for (const [server, local] of [[split, choose(mixed, "group-0", "dee")], [choose(mixed, "group-0", "dee"), split]]) {
    const out = S.mergeSessions(server, local, "me", mixed);
    assert.deepEqual(out.groups.map((g) => g.key), ["group-0-1", "group-0-2", "group-1"]);
    assert.equal(settled(out.groups[2]), "ben");
    assert.equal(out.groups[0].unassigned, "clash", "the renamed half is asked about");
  }
});

test("a paper split on one device stays split, whatever the other changed", () => {
  const two = scan([row("group-0", ["p1", "p2"], "ana"), row("group-1", ["p3"], "ben")]);
  const split = copy(two);
  split.groups.splice(0, 1, row("group-0-1", ["p1"], "ana"), row("group-0-2", ["p2"], null, { unassigned: "split" }));
  split.groups = M.alignRows(split.groups, split.pageUploadIds);
  for (const [server, local] of [[split, choose(two, "group-1", "cy")], [choose(two, "group-1", "cy"), split]]) {
    const out = S.mergeSessions(server, local, "me", two);
    assert.deepEqual(out.groups.map((g) => [g.key, settled(g)]), [["group-0-1", "ana"], ["group-0-2", null], ["group-1", "cy"]]);
  }
  // Renamed on the other device meanwhile: the halves are asked about.
  const out = S.mergeSessions(choose(two, "group-0", "dee"), split, "me", two);
  assert.deepEqual(out.groups.map((g) => [g.pageUploadIds, settled(g)]), [[["p1"], null], [["p2"], null], [["p3"], "ben"]]);
});

test("a class saved or started over on one device is not brought back by the other", () => {
  const out = S.mergeSessions(S.EMPTY_SESSION, choose(agreedOn, "group-0", "dee"), "me", agreedOn);
  assert.equal(out.groups, null);
  assert.ok(S.isEmptySession(out));
});

test("pages added on both devices at once stay with their own students", () => {
  const start = scan(null, { piles: [["a1"].map(page)] });
  const there = scan(null, { piles: [["a1"].map(page), ["b1", "b2"].map(page)] });
  const here = scan(null, { piles: [["a1", "a2"].map(page), ["c1"].map(page)] });
  const out = S.mergeSessions(there, here, "me", start);
  const pileOf = (id) => out.piles.find((p) => p.some((x) => x.bodyId === id))?.map((x) => x.bodyId);
  assert.deepEqual([pileOf("a2"), pileOf("b2"), pileOf("c1")], [["a1", "a2"], ["b1", "b2"], ["c1"]]);
  // A page still uploading for c1's student goes to that pile, whatever its number is now.
  const after = S.addToPile(out.piles, { pile: 1, near: "c1" }, page("c2"));
  assert.deepEqual(after.find((p) => p.some((x) => x.bodyId === "c2")).map((x) => x.bodyId), ["c1", "c2"]);
  // Its pile gone: a pile of its own, never another child's.
  const alone = S.addToPile(out.piles, { pile: 1, near: "gone" }, page("z"));
  assert.deepEqual(alone.find((p) => p.some((x) => x.bodyId === "z")).map((x) => x.bodyId), ["z"]);
});

test("the run behind the screen follows its pages when others are merged in", () => {
  const run = { ids: ["p1", "p2"], names: [{ page: 0, name: "Ana" }, { page: 1, name: "Ben" }], nameIds: ["n1", null] };
  assert.equal(M.alignRun(run, ["p1", "p2"]), run);
  assert.deepEqual(M.alignRun(run, ["x", "p2"]), { ids: ["x", "p2"], names: [{ page: 1, name: "Ben" }], nameIds: [null, null] });
});

function randomEdits(rnd, start, who) {
  let s = copy(start);
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  let made = 0;
  if (rnd() < 0.15) {
    // Started over, and another stack graded: its rows are numbered from 0 too.
    // Sometimes the same files again (they keep their ids), sorted otherwise.
    const ids = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => who + "n" + made++);
    const again = rnd() < 0.5 ? start.pageUploadIds.filter(() => rnd() < 0.7) : [];
    const piles = [...again, ...ids].reduce((all, id) => (all.length && rnd() < 0.4 ? all.at(-1).push(id) : all.push([id]), all), []);
    s.piles = piles.map((p) => p.map(page));
    s.pageUploadIds = piles.flat();
    s.discarded = [];
    s.groups = piles.map((p, i) => row("group-" + i, p, null, { unassigned: "unread" }));
  }
  for (let n = Math.floor(rnd() * 4); n > 0; n--) {
    const g = s.groups.length ? pick(s.groups) : null;
    const act = rnd();
    if (g && act < 0.5) s = choose(s, g.key, pick(kids));
    else if (g && act < 0.6) s.discarded = s.discarded.includes(g.key) ? s.discarded.filter((k) => k !== g.key) : [...s.discarded, g.key].sort();
    else if (g && act < 0.75 && g.pageUploadIds.length > 1) {
      const at = 1 + Math.floor(rnd() * (g.pageUploadIds.length - 1));
      s.groups.splice(s.groups.indexOf(g), 1,
        { ...g, key: g.key + "-1", pageUploadIds: g.pageUploadIds.slice(0, at) },
        { ...g, key: g.key + "-2", pageUploadIds: g.pageUploadIds.slice(at), studentId: null, name: "", candidateIds: [], unassigned: "split" });
    } else if (g && act < 0.85) {
      // Undo a page: its graded row goes.
      const id = pick(g.pageUploadIds);
      s.groups = s.groups.filter((x) => x !== g);
      s.piles = s.piles.map((p) => p.filter((x) => x.bodyId !== id)).filter((p) => p.length);
      s.pageUploadIds = s.pageUploadIds.filter((x) => x !== id);
    } else {
      const id = who + made++;
      s.piles.push([page(id)]);
      s.pageUploadIds.push(id);
      s.groups.push(row("group-" + (100 + made), [id], pick(kids)));
    }
    if (rnd() < 0.15 && s.pageUploadIds.length) {
      // Graded again: rows by pile, numbered from 0, some names not read.
      s.groups = s.piles.filter((p) => p.length).map((p, i) => row("group-" + i, p.map((x) => x.bodyId), rnd() < 0.5 ? pick(kids) : null));
      for (const x of s.groups) if (!x.studentId) x.unassigned = "unread";
      s.discarded = [];
    }
    s.groups = M.alignRows(s.groups, s.pageUploadIds);
    if (!s.piles.length) s.piles = [[]];
  }
  return s;
}

test("random edits on two devices", () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const seen = { oneSided: 0, clash: 0, kept: 0 };
  for (let t = 0; t < 20000; t++) {
    let n = 0;
    const base = scan(Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i) =>
      row("group-" + i, Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => "p" + n++), rnd() < 0.8 ? kids[Math.floor(rnd() * 5)] : null, {})));
    for (const g of base.groups) if (!g.studentId) g.unassigned = "unread";
    // A writing test's rows carry no answers until they are scored.
    if (t % 3 === 0) for (const g of base.groups) g.responses = [];
    const [server, local] = [randomEdits(rnd, base, "s"), randomEdits(rnd, base, "l")];
    const out = S.mergeSessions(server, local, "me", base);
    const why = () => JSON.stringify({ t, base: base.groups, server: server.groups, local: local.groups, out: out.groups });
    const has = (s, id) => s.piles.flat().some((p) => p.bodyId === id);
    const all = [...new Set([base, server, local].flatMap((s) => s.piles.flat().map((p) => p.bodyId)))];
    const inPiles = out.piles.flat().map((p) => p.bodyId);
    assert.equal(new Set(inPiles).size, inPiles.length, why());
    const inRows = (out.groups ?? []).flatMap((g) => g.pageUploadIds);
    assert.equal(new Set(inRows).size, inRows.length, "a page on two rows " + why());
    assert.equal(new Set((out.groups ?? []).map((g) => g.key)).size, (out.groups ?? []).length, "two rows with one key " + why());
    for (const g of out.groups ?? []) assert.deepEqual(g.pageIndexes.map((i) => out.pageUploadIds[i]), g.pageUploadIds, why());
    for (const id of all) {
      const undone = has(base, id) && (!has(server, id) || !has(local, id));
      assert.equal(inPiles.includes(id), !undone, id + " lost, or back after an undo " + why());
      const got = settled(rowOf(out, id));
      if (!got) continue;
      seen.kept++;
      const [b, s, l] = [base, server, local].map((x) => settled(rowOf(x, id)));
      assert.ok(got === s || got === l, id + " given to a student neither device chose " + why());
      if (!has(base, id) || !rowOf(server, id) || !rowOf(local, id)) continue;
      if (s !== b && l !== b && s && l) assert.ok(s === l, id + " guessed between two answers " + why());
      else if (s !== b && s) assert.equal(got, s, id + ": the account's correction was undone " + why());
      else if (l !== b && l) assert.equal(got, l, id + ": this device's correction was undone " + why());
      if (s !== l) seen.oneSided++;
    }
    seen.clash += (out.groups ?? []).filter((g) => g.unassigned === "clash").length;
    // Merged again with nothing new on either side, it stays as it is.
    const again = S.mergeSessions(out, copy(out), "me", out);
    assert.deepEqual(copy(again.groups), copy(out.groups), "not stable " + why());
  }
  assert.ok(seen.oneSided > 3000 && seen.clash > 300 && seen.kept > 20000, JSON.stringify(seen));
});

test("random edits, when this device no longer knows what was agreed", () => {
  let seed = 5;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let t = 0; t < 5000; t++) {
    const base = scan([row("group-0", ["p0", "p1"], "ana"), row("group-1", ["p2"], "ben"), row("group-2", ["p3"], null, { unassigned: "unread" })]);
    const [server, local] = [randomEdits(rnd, base, "s"), randomEdits(rnd, base, "l")];
    const out = S.mergeSessions(server, local, "me", null);
    const inRows = (out.groups ?? []).flatMap((g) => g.pageUploadIds);
    assert.equal(new Set(inRows).size, inRows.length, "a page on two rows");
    const inPiles = out.piles.flat().map((p) => p.bodyId);
    for (const s of [server, local]) for (const p of s.piles.flat()) assert.ok(inPiles.includes(p.bodyId), "a page lost");
    for (const id of inRows) {
      const [got, s, l] = [out, server, local].map((x) => settled(rowOf(x, id)));
      if (got) assert.ok((got === s || got === l) && (!s || !l || s === l), id + " guessed: " + JSON.stringify([server.groups, local.groups, out.groups]));
    }
  }
});
