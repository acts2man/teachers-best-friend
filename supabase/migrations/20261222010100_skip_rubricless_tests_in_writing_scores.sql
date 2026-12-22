-- Saving a classroom read every student answer twice more than it needed to.
--
-- sync_workspace() writes writing scores by expanding every response of every
-- test and then keeping the ones whose test has a matching rubric trait. A maths
-- class has no rubric at all, yet each save still expanded all of it, twice (the
-- insert, and the list of ids to keep). On a copy with 20 graded class sets that
-- was 0.46 s of a 1.5 s save, writing nothing.
--
-- Both statements now start from the tests that have a rubric. A test with no
-- rubric, or an empty one, could never match a trait, so the rows written and
-- the rows deleted are the same (tests/writing-scores-skip-sql.test.mjs). A
-- rubric that is neither missing nor empty is still read exactly as before.
--
-- Patches the live definition instead of restating it, and refuses to run if the
-- text it expects is not there exactly once.
set lock_timeout = '5s';

do $patch$
declare
  def  text := pg_get_functiondef('public.sync_workspace(uuid,jsonb)'::regprocedure);
  src  constant text := $s$from jsonb_array_elements(coalesce(p_data->'assessments','[]'::jsonb)) a$s$;
  slim constant text := $s$from (select t.a from jsonb_array_elements(coalesce(p_data->'assessments','[]'::jsonb)) t(a)
         where t.a->'rubric' <> '[]'::jsonb) x(a)$s$;
  from_insert  int;
  from_ids     int;
  block        text;
begin
  -- Already patched: nothing to do, so running it twice is safe.
  if position('t.a->''rubric'' <> ''[]''::jsonb' in def) > 0 then
    return;
  end if;
  from_insert := position('insert into public.student_writing_scores' in def);
  from_ids := position('delete from public.student_writing_scores' in def);
  if from_insert = 0 or from_ids <= from_insert then
    raise exception 'sync_workspace: the writing-scores statements were not found';
  end if;
  block := substr(def, from_insert, from_ids - from_insert);
  if (length(block) - length(replace(block, src, ''))) / length(src) <> 2 then
    raise exception 'sync_workspace: expected the tests to be read twice for writing scores';
  end if;
  execute substr(def, 1, from_insert - 1)
       || replace(block, src, slim)
       || substr(def, from_ids);
end
$patch$;
