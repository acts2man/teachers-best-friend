set lock_timeout = '5s';

-- Student work photos are kept 14 days after upload, then deleted (decided by
-- both pilot founders in October 2026, PR #133; it was 30). This is now the
-- only timed rule: confirming a student's grading no longer deletes anything
-- early, so every photo follows the same 14-day clock whichever screen
-- confirmed it.
--
-- The purge (edge function purge-expired-uploads, daily 09:00 UTC, up to 200
-- rows per table per run) deletes every row whose expires_at has passed, so
-- the function itself does not change. Three things here:
--
--   1. re-uploading the same file (the one-row-per-hash trigger from
--      20261026120000) renews the row to 14 days from that upload, not 30;
--   2. new rows get a 14-day default;
--   3. live rows are pulled in to 14 days after their LAST upload. Under the
--      30-day rule a row's expires_at is its last upload + 30 days (the
--      insert default, or the trigger's renewal), so the last upload is
--      expires_at - 30 days. Rows already past that go at the next runs.
--
-- Only ever shortens: a row already due sooner keeps its date (least()), and
-- purged rows are left alone. Run once, as the migration tool does: on a
-- second run a row re-uploaded more than 16 days after it was created could
-- be shortened again.

-- 1. A re-upload of the same file renews to 14 days, like a new upload.
-- Patched in place (system map R9): the one fragment below was found exactly
-- once in production's live definition, so it runs first: a refusal
-- leaves everything below unchanged. Found on 14 Dec 2026 (read-only
-- pg_get_functiondef count). Refuses to run if it is not found exactly once.
do $patch$
declare
  def text;
  old_frag constant text := 'greatest(expires_at, now() + interval ''30 days'')';
  new_frag constant text := 'greatest(expires_at, now() + interval ''14 days'')';
  hits int;
begin
  def := pg_get_functiondef('public.teacher_uploads_reuse_live_row()'::regprocedure);
  if position(new_frag in def) > 0 and position(old_frag in def) = 0 then
    return; -- already applied
  end if;
  hits := (length(def) - length(replace(def, old_frag, ''))) / length(old_frag);
  if hits <> 1 then
    raise exception 'teacher_uploads_reuse_live_row: expected the 30-day renewal exactly once, found %', hits;
  end if;
  execute replace(def, old_frag, new_frag);
end
$patch$;

-- 2. New uploads.
alter table public.teacher_uploads
  alter column expires_at set default (now() + interval '14 days');

-- 3. Live rows: 14 days from their last upload.
update public.teacher_uploads
   set expires_at = least(expires_at, greatest(created_at, expires_at - interval '30 days') + interval '14 days')
 where purged_at is null
   and expires_at > greatest(created_at, expires_at - interval '30 days') + interval '14 days';

-- The older table the app no longer writes to (no re-upload trigger). Its
-- rows were given 90 days when they were written; they get the same 14 from
-- upload.
alter table public.uploads
  alter column expires_at set default (now() + interval '14 days');

update public.uploads
   set expires_at = created_at + interval '14 days'
 where purged_at is null
   and expires_at > created_at + interval '14 days';

comment on column public.teacher_uploads.expires_at is
  'When the nightly purge deletes this file: 14 days after it was last uploaded. Earlier deletes happen only when the teacher removes what uses it (a test, a class, a class''s students, the account) or once a passage or roster photo has been read.';
comment on column public.uploads.expires_at is
  'Legacy table, no longer written. When the nightly purge deletes this file: 14 days after upload.';
