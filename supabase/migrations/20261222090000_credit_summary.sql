-- What the Plan and credits page shows a teacher: their plan, what is left,
-- what is being held for grading that is still running, when it renews and
-- where this period's credits went.
--
-- It charges nothing and changes no rule. `used` IS current_period_scan_count(),
-- the number charge_pages refuses on, not a second copy of it; the rows behind
-- the breakdown are picked with the same conditions that function uses, and
-- tests/credit-summary-sql.test.mjs fails if the two ever add up differently.
-- The period is effective_period(), so a stored window that has not been rolled
-- forward yet still gives the right renewal date.
--
-- Server only: it takes a teacher id, so a browser must never be able to call it.
set lock_timeout = '5s';

create or replace function public.credit_summary(p_teacher uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  with w as (select * from public.effective_period(p_teacher)),
  counted as (
    select c.mode, c.pages, c.confirmed_at is null as held
      from public.page_charges c, w
     where c.teacher_id = p_teacher
       and c.released_at is null
       and (c.confirmed_at is not null
            or c.reserved_at > now() - interval '2 hours')
       and c.reserved_at >= w.period_start
       and c.reserved_at <  w.period_end
  ),
  u as (select public.current_period_scan_count(p_teacher) as used)
  select jsonb_build_object(
           'plan_id', p.id,
           'plan_name', p.name,
           'quota', p.scan_quota,
           'used', u.used,
           'remaining', greatest(p.scan_quota - u.used, 0),
           'held', (select coalesce(sum(pages), 0) from counted where held),
           'period_start', w.period_start,
           'period_end', w.period_end,
           'by_mode', (select coalesce(jsonb_object_agg(m.mode, m.pages), '{}'::jsonb)
                         from (select mode, sum(pages) as pages
                                 from counted where not held group by mode) m))
    from public.subscriptions s
    join public.plans p on p.id = s.plan_id
    cross join w
    cross join u
   where s.teacher_id = p_teacher;
$function$;

revoke all on function public.credit_summary(uuid) from public, anon, authenticated;
grant execute on function public.credit_summary(uuid) to service_role;
