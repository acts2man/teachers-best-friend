-- Opening a classroom looked up each shared standard's extra details about ten
-- times instead of once.
--
-- get_workspace_json() builds every standard from `m.meta`, a lateral subquery
-- that reads the shared catalog row for the same code. Postgres folded that
-- subquery into each of the thirteen places `m.meta` is used, so one classroom
-- open ran the lookup ten times per shared standard. Measured on production on
-- 22 Dec 2026 (264 shared standards): 93 of 117 ms of the whole call. Each lookup
-- also walks an index whose first column is not in the condition, so its cost
-- grows with the library too. On a copy with 5,000 shared standards one open took
-- 3.9 s, and with 8,000 it hit the 8 s statement limit, which would stop EVERY
-- teacher's classroom from opening. The library grows each time a teacher loads
-- a new state, grade or subject.
--
-- 1. `offset 0` keeps the subquery whole, so it runs once per standard. The
--    JSON that comes back is unchanged (tests/shared-standards-lookup-sql.test.mjs),
--    except that a teacher's own standards sharing one code and one save time
--    have no fixed order, before or after this.
-- 2. An index that matches the lookup. It also serves sync_workspace()'s
--    "resolve standard links" updates, which join on the code alone.
--
-- Patches the live definition instead of restating it, like the migrations
-- before it, and refuses to run if the text it expects is not there exactly once.
set lock_timeout = '5s';

create index if not exists standards_code_lookup_idx
  on public.standards (code, framework, grade);

do $patch$
declare
  def   text := pg_get_functiondef('public.get_workspace_json(uuid)'::regprocedure);
  hits  int;
begin
  -- Already patched: nothing to do, so running it twice is safe.
  if def ~ 'as meta\s+offset 0\s+\) m on true' then
    return;
  end if;
  select count(*) into hits from regexp_matches(def, 'as meta\s+\) m on true', 'g');
  if hits <> 1 then
    raise exception 'get_workspace_json: expected the standards lookup once, found it % times', hits;
  end if;
  execute regexp_replace(def, 'as meta\s+\) m on true', E'as meta\n      offset 0\n    ) m on true');
end
$patch$;
