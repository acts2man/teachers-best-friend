// Saving a classroom reads only the tests that have a rubric when it writes
// writing scores (supabase/migrations/20261222010100_...). Runs the real
// sync_workspace() / get_workspace_json() on a scratch Postgres: the same saves
// go through the old and the new function and must leave the same scores.
// Made-up placeholder data only.
import test from "node:test";
import assert from "node:assert/strict";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const MIGRATION = "supabase/migrations/20261222010100_skip_rubricless_tests_in_writing_scores.sql";
const OLD = "11111111-1111-4111-8111-111111111111"; // saved through the old function
const NEW = "22222222-2222-4222-8222-222222222222"; // saved through the new one

const student = (id) => ({ id, classId: "c1", name: "Pupil " + id, color: "#000", evidence: [], notes: "" });
const base = (id, extra) => ({
  id, classId: "c1", title: "Test " + id, subject: "ELA", grade: 4, framework: "Common Core", createdAt: "2026-11-02T12:00:00Z",
  status: "Ready", source: "ai", targetStandards: [], answerKeyVerified: true, uploadIds: [], questions: [], responses: [], ...extra,
});
const trait = (id) => ({ id, name: "Trait " + id, levels: [] });
const score = (id, studentId, dim, rubricScore) => ({ id, studentId, questionId: dim, answer: "", correct: false, match: 50, misconception: "", confidence: 80, verified: false, rubricScore, rubricReason: "because " + id });
const question = { id: "q1", number: 1, text: "Q1", answer: "k", standard: "", verified: true, excluded: false };
const answer = (id, studentId) => ({ id, studentId, questionId: "q1", answer: "a", correct: true, match: 90, misconception: "", confidence: 80, verified: false });

const workspace = (assessments) => ({
  classes: [{ id: "c1", name: "Class A", grade: 4, framework: "Common Core", demo: false }],
  students: ["s1", "s2"].map(student), assessments, lessons: [], resources: [], groups: [], customStandards: [], settings: {}, activeClassId: "c1",
});

// Every shape a rubric is stored in: missing, null, empty, and real.
const essay = (n) => base("essay", { rubric: [trait("t1"), trait("t2")], responses: [score("w1", "s1", "t1", n), score("w2", "s1", "t2", 2), score("w3", "s2", "t1", 1), score("stray", "s2", "gone", 4)] });
const maths = base("maths", { questions: [question], responses: [answer("r1", "s1"), answer("r2", "s2")] });
const saves = [
  ["first save", workspace([essay(3), maths, base("empty", { rubric: [], questions: [question], responses: [answer("r3", "s1")] }), base("nullish", { rubric: null })])],
  ["a score changes and one is removed", workspace([{ ...essay(4), responses: essay(4).responses.slice(0, 2) }, maths])],
  ["the rubric is taken off the test", workspace([base("essay", { rubric: [], responses: essay(4).responses }), maths])],
  ["the rubric is put back", workspace([essay(1), maths])],
  ["the test is deleted", workspace([maths])],
];

const pg = startScratchPg();
test.after(() => pg.stop());
pg.file("tests/fixtures/workspace-schema.sql");

const run = (text, vars) => {
  const r = pg.sql(text, vars);
  assert.ok(r.ok, r.err);
  return r.out;
};
const save = (teacher, ws) => run("select public.sync_workspace(:'t'::uuid, :'w'::jsonb)", { t: teacher, w: JSON.stringify(ws) });
const scores = (teacher) =>
  run(`select a.legacy_id, s.legacy_id, w.legacy_id, w.dimension_id, w.score, w.reason from public.student_writing_scores w
    join public.assessments a on a.id = w.assessment_id join public.students s on s.id = w.student_id
    where w.teacher_id = '${teacher}' order by 1, 2, 3`);

test("the old and the new save leave the same writing scores, save after save", () => {
  const before = saves.map(([, ws]) => (save(OLD, ws), scores(OLD)));
  pg.file(MIGRATION);
  saves.forEach(([label, ws], i) => {
    save(NEW, ws);
    assert.equal(scores(NEW), before[i], label);
  });
  // The saves must actually have exercised it: scores written, changed, removed.
  assert.deepEqual(before.map((s) => s.split("\n").filter(Boolean).length), [3, 2, 0, 3, 0]);
});

test("the migration can run twice and leaves the function alone the second time", () => {
  const def = () => run("select md5(pg_get_functiondef('public.sync_workspace(uuid,jsonb)'::regprocedure))");
  const once = def();
  pg.file(MIGRATION);
  assert.equal(def(), once);
});

test("only the writing-scores statements changed", () => {
  const def = run("select pg_get_functiondef('public.sync_workspace(uuid,jsonb)'::regprocedure)");
  assert.equal(def.split("t.a->'rubric' <> '[]'::jsonb").length - 1, 2);
  const at = def.indexOf("t.a->'rubric'");
  assert.ok(at > def.indexOf("insert into public.student_writing_scores"));
});

test("it refuses to patch a function it does not recognise", () => {
  run("create or replace function public.sync_workspace(p_teacher uuid, p_data jsonb) returns jsonb language plpgsql as $f$ begin return '{}'; end $f$");
  assert.throws(() => pg.file(MIGRATION), /writing-scores statements were not found/);
});
