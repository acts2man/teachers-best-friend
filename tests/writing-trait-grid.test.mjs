// The writing trait grid (Michael, 11 Nov 2026, "option A"; review of #217):
// rubric traits down the side, score levels 0..max across, each box the count of
// students at that level, coloured by the level. Tapping a box offers "Reteach
// this trait" ONLY when the trait's standard is in the catalog, and the request
// carries ONLY the trait name, the level and the rubric's description of the
// trait — never a student name, an id, or a per-level count
// (docs/student-data-flow.md section 4). No real database.
//
// Fails on 1958a43: there the grid had no level-0 box, was sized by the first
// trait's max, always offered Reteach, and the note/URL carried per-level counts.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
function bundle(entry) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT,
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const { writingTraitGrid } = bundle("lib/teacher-class-analysis.ts");
const { writingTraitReteachNote } = bundle("lib/teacher-lessons.ts");
const { rubricLevel } = bundle("lib/mastery-levels.ts");

const students = [
  { id: "s1", name: "Apart Namewon", color: "#1", classId: "c", evidence: [], notes: "" },
  { id: "s2", name: "Bea Nametwo", color: "#2", classId: "c", evidence: [], notes: "" },
  { id: "s3", name: "Cee Namethree", color: "#3", classId: "c", evidence: [], notes: "" },
  { id: "s4", name: "Dee Namefour", color: "#4", classId: "c", evidence: [], notes: "" },
];
const resp = (studentId, questionId, rubricScore, verified = true) => ({
  id: studentId + questionId, studentId, questionId, answer: "", correct: false, misconception: "",
  confidence: 100, verified, rubricScore,
});
const base = {
  id: "w1", classId: "c", title: "Opinion essay", subject: "ELA", elaArea: "writing", grade: 4,
  framework: "Common Core", createdAt: "2026-11-11", status: "Ready", uploadIds: [], source: "manual",
  targetStandards: [], questions: [],
};
const assessment = {
  ...base,
  rubric: [
    { id: "t1", name: "Answer", max: 4, descriptor: "A clear claim", standard: "W.4.1" },
    { id: "t2", name: "Cite Evidence", max: 4, descriptor: "Uses text evidence", standard: "RI.4.1" },
  ],
  responses: [
    resp("s1", "t1", 4), resp("s2", "t1", 2), resp("s3", "t1", 0), // s3 scored 0
    resp("s4", "t1", 3, false), // unverified -> not counted
    resp("s1", "t2", 3), resp("s2", "t2", 3),
  ],
};

test("B2: the grid has a level-0 box, and every trait's box counts sum to 'N scored'", () => {
  const rows = writingTraitGrid(assessment, students);
  const t1 = rows[0];
  assert.deepEqual(t1.cells.map((c) => c.level), [0, 1, 2, 3, 4], "levels 0..max across (0 included)");
  // s3's 0 lands in the level-0 box, not lost.
  assert.equal(t1.cells[0].level, 0);
  assert.equal(t1.cells[0].count, 1, "the 0 score is in the 0 box");
  assert.deepEqual(t1.cells[0].students.map((s) => s.id), ["s3"]);
  assert.equal(t1.scored, 3, "the unverified s4 does not count");
  // Box counts sum to N scored, for every trait.
  for (const row of rows) {
    const sum = row.cells.reduce((n, c) => n + c.count, 0);
    assert.equal(sum, row.scored, `${row.dimension.name}: box counts (${sum}) sum to scored (${row.scored})`);
  }
  // The level-0 box is coloured as the lowest level.
  assert.equal(t1.cells[0].levelInfo.level, rubricLevel(0, 4).level);
});

test("B3: mixed maximums — each trait keeps its own max, including a 2-point trait first", () => {
  const mixed = {
    ...base,
    rubric: [
      { id: "c1", name: "Conventions", max: 2, descriptor: "Spelling and punctuation", standard: "L.4.2" },
      { id: "p1", name: "Purpose", max: 4, descriptor: "Clear purpose", standard: "W.4.1" },
    ],
    responses: [resp("s1", "c1", 1), resp("s2", "c1", 2), resp("s1", "p1", 4)],
  };
  const rows = writingTraitGrid(mixed, students);
  assert.equal(rows[0].max, 2, "the 2-point trait is listed first and keeps max 2");
  assert.deepEqual(rows[0].cells.map((c) => c.level), [0, 1, 2], "its own levels 0..2");
  assert.equal(rows[1].max, 4);
  assert.deepEqual(rows[1].cells.map((c) => c.level), [0, 1, 2, 3, 4]);
  // The component sizes the grid by the LARGEST max and disables the levels a
  // smaller-max trait does not have.
  const src = readFileSync("components/writing-trait-grid.tsx", "utf8");
  assert.match(src, /const gridMax = Math\.max\(\.\.\.rows\.map\(\(r\) => r\.max\)\)/);
  assert.match(src, /level-disabled/);
  assert.match(src, /scored · of \{row\.max\}/, "each row shows its own 'of N'");
});

test("N8: a trait with an empty id is skipped (no duplicate React keys)", () => {
  const withEmpty = {
    ...base,
    rubric: [
      { id: "", name: "Ghost", max: 4, descriptor: "", standard: "" },
      { id: "", name: "Ghost two", max: 4, descriptor: "", standard: "" },
      { id: "real", name: "Purpose", max: 4, descriptor: "", standard: "W.4.1" },
    ],
    responses: [resp("s1", "real", 3)],
  };
  const rows = writingTraitGrid(withEmpty, students);
  assert.deepEqual(rows.map((r) => r.dimension.id), ["real"], "only the trait with an id");
});

test("B1/B6: the reteach note carries the trait, level and rubric descriptor — no counts, no names", () => {
  const note = writingTraitReteachNote({ trait: "Answer", level: 2, max: 4, levelLabel: "Approaching", descriptor: "A clear claim" });
  assert.match(note, /Answer/);
  assert.match(note, /level 2 of 4/);
  assert.match(note, /Approaching/);
  assert.match(note, /A clear claim/, "the rubric's description of the trait");
  // No per-level counts. The removed breakdown was `${c} at level ${i+1}`
  // joined with ", " -> "2 at level 1, 0 at level 2, …": a comma-joined list
  // across every level. Assert against THAT shape (and any "N students" tally),
  // not against the bare phrase "at level" -- the kept single-level wording
  // ("students at level 2 of 4") contains "at level", so a looser pattern would
  // false-alarm (SF3, review of #217).
  assert.doesNotMatch(note, /\d+ at level \d+\s*(?:,|and)/, "no comma-joined per-level count list");
  assert.doesNotMatch(note, /\b\d+\s+students\b/, "no student tally (e.g. '2 students')");
  assert.doesNotMatch(note, /scores were|Across the class/, "no class score breakdown");
  // Sanity: the kept single-level wording does contain "at level", so the old
  // pattern would have fired on it -- proving the new patterns are needed.
  assert.match(note, /at level 2 of 4/, "the kept wording names the one tapped level");
  for (const s of students) assert.doesNotMatch(note, new RegExp(s.name), "no student name");
  // B6: the top level is not worded as "most attention needed".
  const top = writingTraitReteachNote({ trait: "Answer", level: 4, max: 4, levelLabel: "Exceeding", descriptor: "A clear claim" });
  assert.doesNotMatch(top, /[Mm]ost attention/, "the top level is not 'most attention needed'");
  assert.match(top, /already at the top|stretch/, "the top level is worded by its meaning");
});

test("B1: the grid's Reteach link sends the trait/level/rubric-desc and NO counts or student identity", () => {
  const src = readFileSync("components/writing-trait-grid.tsx", "utf8");
  assert.match(src, /"&trait=" \+\s*encodeURIComponent\(row\.dimension\.name\)/);
  assert.match(src, /"&traitLevel=" \+\s*cell\.level/);
  assert.match(src, /"&traitMax=" \+\s*row\.max/);
  assert.match(src, /"&traitLevelName=" \+\s*encodeURIComponent\(cell\.levelInfo\.level\)/);
  // traitDesc is the rubric descriptor capped at 400 (SF2).
  assert.match(src, /"&traitDesc=" \+\s*encodeURIComponent\(desc\)/);
  assert.match(src, /const desc = \(row\.dimension\.descriptor \|\| ""\)\.slice\(0, 400\)/, "the descriptor is capped at 400");
  // The RESOLVED catalog code is what is sent as standard=, not the rubric's
  // own (possibly lettered) code.
  assert.match(src, /"&standard=" \+/);
  assert.match(src, /encodeURIComponent\(resolved \?\? ""\)/);
  // The per-level counts are gone from the request entirely.
  assert.doesNotMatch(src, /traitCounts|counts\.join/);
  // No student id or name in the URL it builds.
  const start = src.indexOf("const reteach = () =>");
  const reteach = src.slice(start, src.indexOf("encodeURIComponent(desc)", start) + 30).replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(reteach, /student=|students=|\.studentId|cell\.students/, "no student identity in the reteach URL");
});

test("SF4: the planner reads an exact traitLevel=0 and banners 'level 0 of M' with its name", () => {
  // The grid can hand the planner a confirmed level 0 (its own column). The
  // planner must keep that 0 exactly, show it in the reteach banner, and carry
  // the level's name -- not coerce 0 to 1, and not hide the banner for level 0
  // (review of #220, SF4).
  const planning = readFileSync("components/teacher-planning.tsx", "utf8");
  // Parsed with `?? "1"`, never `|| 1`: `0 || 1` would show a confirmed 0 as 1.
  assert.match(planning, /level: Number\(p\.get\("traitLevel"\) \?\? "1"\)/);
  assert.doesNotMatch(planning, /Number\(p\.get\("traitLevel"\)\) \|\| 1/, "level 0 is not coerced to 1");
  assert.match(planning, /levelName: p\.get\("traitLevelName"\) \|\| ""/);
  assert.match(planning, /max: Number\(p\.get\("traitMax"\)\) \|\| 4/);
  // The banner is shown whenever the tapped standard is the focus -- not gated
  // on the level being truthy, so level 0 still banners.
  assert.match(planning, /const traitBanner = traitReteach && standard === traitReteach\.standard \? traitReteach : null/);
  // "level N of M (Name)" -- the level printed raw (so 0 prints), then its name.
  assert.match(planning, /level \{traitBanner\.level\} of \{traitBanner\.max\}/);
  assert.match(planning, /\{traitBanner\.levelName \? " \(" \+ traitBanner\.levelName \+ "\)" : ""\}/);
});

test("B5: Reteach is offered only when the trait's standard resolves to a catalog code; a note otherwise", () => {
  const src = readFileSync("components/writing-trait-grid.tsx", "utf8");
  assert.match(src, /reteachStandards: Set<string>/, "the catalog codes are a prop");
  // The gate now resolves (exact/case/lettered-parent) instead of exact-match.
  assert.match(src, /const resolved = resolveReteachStandard\(code, reteachStandards\)/);
  assert.match(src, /const canReteach = resolved !== null/);
  assert.match(src, /canReteach \?/, "the action is gated on canReteach");
  assert.match(src, /no standard in your catalog/, "the not-found case explains itself instead of a dead end");
  // The panel shows the resolved code and, when it differs, the rubric's own.
  assert.match(src, /Builds a lesson for <strong>\{resolved\}<\/strong>/);
  assert.match(src, /resolved !== code \?/, "shows '(your rubric: …)' when the code was resolved to a parent");
  // AssessmentView passes the catalog codes.
  const av = readFileSync("components/teacher-assessments.tsx", "utf8");
  assert.match(av, /reteachStandards=\{new Set\(catalog\.map\(\(s\) => s\.code\)\)\}/);
});

test("B1: resolveReteachStandard resolves exact, case-insensitive, and a lettered parent; null otherwise", () => {
  const { resolveReteachStandard } = bundle("lib/teacher-catalog.ts");
  // Michael's grade-4 California catalog has the parent codes, not the lettered
  // sub-standards his rubric cites.
  const catalog = new Set(["W.4.2", "W.4.4", "W.4.9", "L.4.2"]);
  // exact
  assert.equal(resolveReteachStandard("W.4.2", catalog), "W.4.2");
  // case-insensitive
  assert.equal(resolveReteachStandard("w.4.2", catalog), "W.4.2");
  assert.equal(resolveReteachStandard("l.4.2", catalog), "L.4.2");
  // lettered parent (W.4.2.B, W.4.2.E, W.4.2.b all -> W.4.2)
  assert.equal(resolveReteachStandard("W.4.2.B", catalog), "W.4.2");
  assert.equal(resolveReteachStandard("W.4.2.E", catalog), "W.4.2");
  assert.equal(resolveReteachStandard("W.4.2.b", catalog), "W.4.2");
  // none: a code with no catalog match at any step (e.g. Common Core grade 4,
  // whose built-in list has no W.4/L.4 codes), and the empty/blank code.
  assert.equal(resolveReteachStandard("RI.4.1", catalog), null);
  assert.equal(resolveReteachStandard("W.5.1", catalog), null);
  assert.equal(resolveReteachStandard("", catalog), null);
  assert.equal(resolveReteachStandard("   ", catalog), null);
  // A lettered code whose parent is also absent stays null.
  assert.equal(resolveReteachStandard("RI.4.1.A", catalog), null);
});
