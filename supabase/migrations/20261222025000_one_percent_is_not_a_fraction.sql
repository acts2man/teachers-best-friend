-- 1 is 1%, not 100%.
--
-- percent_scale() repairs a 0-1 fraction written where a percentage belongs
-- (0.92 for 92%). It also took exactly 1 as a fraction, on the reasoning that a
-- real 1% never arises. It can: "Percent" in Grade by question accepts any whole
-- number from 0 to 100, so a teacher's 1% credit was saved as 100%, and an
-- alignment or confidence of 1 -- the least certain answer there is -- came back
-- as certain. Anything BELOW 1 is still scaled. The app's own repair (pctField
-- in lib/analyze-shared.ts) changes the same way in the same PR.
--
-- No rows are rewritten: a stored 100 that began as a 1 cannot be told apart.
-- Safe in either order with the app, and undone by restoring "<= 1".
set lock_timeout = '5s';
create or replace function public.percent_scale(value numeric)
returns numeric language sql immutable
set search_path = pg_catalog, public
as $$
  select case
    when value is null then null
    when value > 0 and value < 1 then round(value * 100)
    else value
  end
$$;
comment on function public.percent_scale(numeric) is
  'Coerces a fraction below 1 to a 0-100 percentage. Idempotent for whole percentages: 0, 1 and everything above pass through.';
