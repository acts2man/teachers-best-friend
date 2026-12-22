-- Two gaps left by the December 2026 readiness audit (D-6 and D-7).
--
-- 1. Page counts could be made up. The server counts an upload's pages from its
--    bytes, but wrote the row with the teacher's own login, so that login could
--    also write a row by hand: a 200-page file recorded as 1 page, or as a page
--    already paid for. It could equally swap the file after the count. Uploads
--    are now stored and recorded by the server's own key (saveDocument), and the
--    teacher's login may read and delete its files but not add or replace them.
--    Closed in the row rules as well as the grant, so a later migration that
--    restates grants does not reopen it.
--    APPLY ONLY AFTER that code is live: the older code uploads with the
--    teacher's login and would be refused. Going back to the older code means
--    putting these three rules AND the insert grant back first.
-- 2. A database rebuilt from these files came up with other plan names and
--    prices, no Tier 2, Tier 3 or Beta, and other AI models and reasoning
--    levels, because those were changed on production by hand. These are
--    production's values, read 2026-12-22; there this changes no row.
set lock_timeout = '5s';

---------------------------------------------------------------- 1. uploads
alter policy "Teachers create own uploads" on public.teacher_uploads with check (false);
revoke insert on public.teacher_uploads from authenticated;
alter policy "Teachers upload own documents" on storage.objects with check (false);
alter policy "Teachers update own documents" on storage.objects with check (false);

---------------------------------------------------------------- 2. settings
insert into public.plans as t (id, name, price_cents, scan_quota, overage_cents_per_100, seat_based, sort_order, active, listed, daily_cost_cap_usd) values
  ('beta', 'Beta (comped)', 0, 5000, null, false, 0, true, false, null),
  ('free', 'Free', 0, 36, null, false, 1, true, true, 0.5),
  ('starter', 'Starter', 900, 150, 500, false, 2, false, true, 2),
  ('team', 'Team', 1500, 500, 500, true, 4, false, true, 2),
  ('tier1', 'Tier 1', 1999, 500, 500, false, 3, true, true, 2),
  ('tier2', 'Tier 2', 2999, 1000, 500, false, 5, true, true, 3),
  ('tier3', 'Tier 3', 3999, 1500, 500, false, 6, true, true, 4)
on conflict (id) do update set
  name = excluded.name, price_cents = excluded.price_cents, scan_quota = excluded.scan_quota, overage_cents_per_100 = excluded.overage_cents_per_100, seat_based = excluded.seat_based, sort_order = excluded.sort_order, active = excluded.active, listed = excluded.listed, daily_cost_cap_usd = excluded.daily_cost_cap_usd
  where (t.name, t.price_cents, t.scan_quota, t.overage_cents_per_100, t.seat_based, t.sort_order, t.active, t.listed, t.daily_cost_cap_usd) is distinct from (excluded.name, excluded.price_cents, excluded.scan_quota, excluded.overage_cents_per_100, excluded.seat_based, excluded.sort_order, excluded.active, excluded.listed, excluded.daily_cost_cap_usd);

insert into public.pipeline_config as t (stage, model, reasoning_effort, max_output_tokens, notes) values
  ('answer_key', 'gpt-5.6-luna', 'low', 3000, 'Reads the answer key. Straight extraction.'),
  ('assignment', 'gpt-5.6-luna', 'medium', 12000, 'Reads the worksheet, assigns standards. ~8x/month per teacher, so quality is worth more here than cost. Benchmark sol if accuracy is short.'),
  ('catalog', 'gpt-5.6-sol', 'low', 20000, 'Standards recall for states/grades with no stored catalog. Stopgap — load real standards instead.'),
  ('class_scan', 'gpt-5.6-luna', 'medium', 32000, 'Batch scan: grades a stack of pages already grouped by student. The app splits a class into batches that fit this ceiling rather than sending one request per class, which used to come back incomplete on a real class set.'),
  ('embedding', 'gpt-5.4-nano', 'low', 1, 'Placeholder row. Actual embeddings use text-embedding-3-small (1536 dims), billed separately.'),
  ('key_check', 'gpt-5.6-luna', 'medium', 12000, 'Second, independent solve of an answer key the app worked out itself (no key uploaded). Disagreements are flagged for the teacher. Not billed to quota.'),
  ('lesson', 'gpt-5.4-mini', 'low', 6000, 'Lesson plan generation.'),
  ('name_strip', 'gpt-5.6-luna', 'low', 4000, 'Reads the handwritten student name from the top part of each class-scan page (top 45%, reduced), anywhere near the Name line or in the margins, and where it sits. Shown no questions, no answer key and no roster; matching to a student happens in the app. Runs once per class scan; not billed to quota.'),
  ('passage', 'gpt-5.6-luna', 'low', 24000, 'Transcribes a photographed story or article into plain text, once per assessment. Shown no questions, no answer key, no student work and no roster -- it is asked to transcribe, not to answer. The text is kept on the assessment and travels with every student''s grading thereafter.'),
  ('responses', 'gpt-5.6-luna', 'low', 3000, 'THE VOLUME CALL — once per student per assessment. Grading against a supplied key is comparison, not reasoning. Benchmark luna first; fall back to terra only if accuracy fails.'),
  ('reteaching', 'gpt-5.4-mini', 'low', 6000, 'Generates reteaching material. Fires ONLY on a library cache miss.'),
  ('roster', 'gpt-5.4-nano', 'low', 1500, 'Reads names off a roster photo. Image deleted immediately after.'),
  ('rubric', 'gpt-5.6-luna', 'low', 4000, 'ELA writing: reads a teacher''s own rubric (photo or PDF) into traits with a descriptor and a suggested standard each. A one-off read the teacher confirms and edits.'),
  ('support', 'gpt-5.4-nano', 'low', 800, 'First-line ticket answering.'),
  ('writing', 'gpt-5.6-luna', 'low', 2000, 'ELA writing: scores one essay against the teacher''s rubric, a level + one-line reason per dimension. The one stage that uses judgment, so it runs at low reasoning; the teacher confirms every score.')
on conflict (stage) do update set
  model = excluded.model, reasoning_effort = excluded.reasoning_effort, max_output_tokens = excluded.max_output_tokens, notes = excluded.notes
  where (t.model, t.reasoning_effort, t.max_output_tokens, t.notes) is distinct from (excluded.model, excluded.reasoning_effort, excluded.max_output_tokens, excluded.notes);
