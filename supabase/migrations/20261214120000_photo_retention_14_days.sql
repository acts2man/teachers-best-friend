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
--   1. new rows get a 14-day default;
--   2. re-uploading the same file (the one-row-per-hash trigger from
--      20261026120000) renews the row to 14 days from that upload, not 30;
--   3. live rows are pulled in to 14 days after their LAST upload. Under the
--      30-day rule a row's expires_at is its last upload + 30 days (the
--      insert default, or the trigger's renewal), so the last upload is
--      expires_at - 30 days. Rows already past that go at the next runs.
--
-- Only ever shortens: a row already due sooner keeps its date (least()), and
-- purged rows are left alone. Run once, as the migration tool does: on a
-- second run a row re-uploaded more than 16 days after it was created could
-- be shortened again.

-- 1. New uploads.
alter table public.teacher_uploads
  alter column expires_at set default (now() + interval '14 days');

-- 2. A re-upload of the same file renews to 14 days, like a new upload.
create or replace function public.teacher_uploads_reuse_live_row()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  existing uuid;
begin
  if new.content_sha256 is null then
    return new; -- teacher_uploads_require_hash refuses it
  end if;
  select id into existing
    from public.teacher_uploads
   where owner_id = new.owner_id
     and content_sha256 = new.content_sha256
     and purged_at is null
     and superseded_by is null
   limit 1;
  if existing is null then
    return new;
  end if;
  -- In use again: keep it as long as a new upload would be kept, 14 days.
  update public.teacher_uploads
     set expires_at = greatest(expires_at, now() + interval '14 days')
   where id = existing;
  return null; -- no second row
end
$function$;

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
