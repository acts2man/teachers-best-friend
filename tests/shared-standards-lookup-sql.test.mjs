// Opening a classroom reads each shared standard's extra details once.
//
// Runs the real get_workspace_json() from tests/fixtures/workspace-schema.sql
// on a scratch Postgres, before and after
// supabase/migrations/20261222010000_shared_standards_lookup_once.sql. The
// lookup is counted, not timed: the planner's own row counts say how many times
// it ran, so the test does not depend on how fast the machine is.
import test from "node:test";
import assert from "node:assert/strict";
import { startScratchPg } from "./helpers/scratch-pg.mjs";

const MIGRATION = "supabase/migrations/20261222010000_shared_standards_lookup_once.sql";
const T = "11111111-1111-4111-8111-111111111111";
const SHARED = 200;

const pg = startScratchPg();
test.after(() => pg.stop());

function run(text, vars) {
  const r = pg.sql(text, vars);
  assert.ok(r.ok, r.err);
  return r.out;
}

pg.file("tests/fixtures/workspace-schema.sql");
run(`
  insert into public.standards (teacher_id, jurisdiction, framework, subject, grade, code, short_label, description, meta)
  select null, 'CA', 'ca-ccssm', 'math', '4', 'S.' || g, 'Standard ' || g, 'Wording ' || g,
         jsonb_build_object('skills', jsonb_build_array('skill ' || g), 'prerequisites', jsonb_build_array('S.' || (g - 1)),
           'next', jsonb_build_array('S.' || (g + 1)), 'vocabulary', jsonb_build_array('word'), 'misconception', 'mix-up ' || g,
           'example', 'example ' || g, 'dok', 3, 'source', 'test', 'officialCode', 'OFF.' || g)
    from generate_series(1, ${SHARED}) g;
  -- A shared standard with no details, and a teacher's own copy of a shared code
  -- that overrides one detail and inherits the rest.
  insert into public.standards (teacher_id, jurisdiction, framework, subject, grade, code, description)
  values (null, 'CA', 'ca-ccssm', 'math', '4', 'BARE', 'No details');
  insert into public.standards (teacher_id, jurisdiction, framework, subject, grade, code, description, meta)
  values ('${T}', 'CA', 'ca-ccssm', 'math', '4', 'S.7', 'My wording', '{"example":"my own example"}');
  analyze public.standards;
`);

const read = () => JSON.parse(run(`select public.get_workspace_json('${T}')::text`));

// How many times the open reads the shared catalog: every scan of `standards`
// that get_workspace_json causes, by index or in full.
function scansPerOpen() {
  const scans = () => Number(run(`select pg_stat_force_next_flush(); select coalesce(seq_scan, 0) + coalesce(idx_scan, 0)
    from pg_stat_user_tables where relid = 'public.standards'::regclass`).split("\n").pop());
  const before = scans();
  read();
  return scans() - before;
}

test("the classroom JSON is the same, and the lookup runs once per standard instead of many times", () => {
  const before = read();
  const scansBefore = scansPerOpen();
  // The fault itself: if this stops failing on the old SQL, the test proves nothing.
  assert.ok(scansBefore > SHARED * 5, `expected the old SQL to repeat the lookup, saw ${scansBefore} scans`);

  pg.file(MIGRATION);

  assert.deepEqual(read(), before);
  const scansAfter = scansPerOpen();
  assert.ok(scansAfter <= (SHARED + 2) + 5, `one lookup per standard expected, saw ${scansAfter} scans for ${SHARED + 2} standards`);
});

test("details still come through, including a teacher's own override of a shared code", () => {
  const ws = read();
  const all = [...(ws.customStandards ?? []), ...(ws.sharedStandards ?? [])];
  const mine = all.find((s) => s.code === "S.7" && s.wording === "My wording");
  assert.equal(mine.example, "my own example");
  assert.equal(mine.misconception, "mix-up 7");
  assert.equal(all.find((s) => s.code === "S.9").officialCode, "OFF.9");
  assert.equal(all.find((s) => s.code === "BARE").dok, 2);
});

test("the lookup has an index that starts with the code", () => {
  assert.match(run("select indexdef from pg_indexes where indexname = 'standards_code_lookup_idx'"), /\(code, framework, grade\)/);
});

test("the migration can run twice and leaves the function alone the second time", () => {
  const def = () => run("select md5(pg_get_functiondef('public.get_workspace_json(uuid)'::regprocedure))");
  const once = def();
  pg.file(MIGRATION);
  assert.equal(def(), once);
});

test("it refuses to patch a function it does not recognise", () => {
  run("create or replace function public.get_workspace_json(p_teacher uuid) returns jsonb language sql stable as $f$ select '{}'::jsonb $f$");
  assert.throws(() => pg.file(MIGRATION), /expected the standards lookup once, found it 0 times/);
});
