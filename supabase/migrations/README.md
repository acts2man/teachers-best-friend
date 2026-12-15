# Database migrations

These files mirror `supabase_migrations.schema_migrations` on the
**Teachers Best Friend** Supabase project, one file per applied migration,
named `<version>_<name>.sql` exactly as the remote records it.

Until this was done the repository held 2 migration files against 47 applied
on the server. The schema the whole application depends on — every table,
every RLS policy, `get_workspace_json`, `sync_workspace`, the admin views, the
metering RPCs — existed only inside the running database. It could not be
reviewed in a pull request, recreated from scratch, or diffed when something
broke. Two agents working the same project at the same time made that
concrete: a `CREATE OR REPLACE VIEW` silently dropped a `security_invoker`
flag another session had just set, and the only way to notice was to query
the live catalog.

## How these were produced

Each file's contents were read back from
`supabase_migrations.schema_migrations.statements` and written verbatim.
Every one was then checked against an MD5 taken from the database — not a
re-derivation, and not a `pg_dump` of the current shape.

64 of the 73 are byte-identical to what was applied. The other nine were
written here first and applied from here, so they carry a comment header the
remote's copy does not have, or differ in line-wrapping. Their SQL is the same
in both places, checked with comments and blank lines stripped from each side.
Where the two disagree on anything that is not a comment or whitespace, the
database is right and the file is wrong.

Those two numbers go stale every time a migration is applied, so do not trust
them — re-measure. `select version || '_' || name, md5(statements[1] || E'\n')
from supabase_migrations.schema_migrations` gives the MD5 of each file as it
should be on disk; compare it against `md5sum`. Every applied migration must
have a file, and the count of files that differ must be those same nine.

The file **name** is not a free choice: it is `<version>_<name>.sql` exactly as
`schema_migrations` records it. Nine files carried invented timestamps for a
while, and two of them merged a pair of applied migrations into one file, which
meant `supabase migration list` and this directory disagreed about what had run
and in what order.

## Three things to know

**`20260908054530_add_teacher_workspace_backend.sql` is not in the applied
history.** It creates `teacher_workspaces`, `teacher_uploads`, their RLS
policies and the `teacher-documents` storage bucket. Those objects exist in
production, but the migration was applied before migration tracking started,
so the remote has no record of it. It is kept here because it is the only
written account of how they were made. Do not expect
`supabase migration list` to show it.

**Drift against production, re-measured 2026-12-14 (read-only).** 111 `.sql` files here,
109 rows in `schema_migrations` (105 until the four below were recorded on 14 Dec). What does
not line up, and why:

- *Four files are live on production but were applied outside migration tracking*, so they
  had no row: `20261012190000_app_events_and_regression_replay`,
  `20261012200000_question_answer_parts`, `20261013120000_response_graded_alone` and
  `20261013130000_question_second_choice`. Their objects were checked on production: the
  `app_events` and six `regression_*` tables, the `app_events_rate_limit` trigger, the
  `purge-app-events` cron job, the `answer_parts` / `second_choice` / `graded_alone` columns,
  and both `sync_workspace` and `get_workspace_json` naming all three fields. On Troy's go they were
  recorded on 2026-12-14 (rows only, none of their SQL re-run); each row's `statements[1]`
  has the same MD5 as its file here, and `created_by` says it was recorded after the fact.
- *`20260930170000_grading_verdicts_reasoning_none.sql` has never been applied.* Production
  still runs `responses` at reasoning `low` and `class_scan` at `medium` (the latter set on
  13 Oct, after this file was written). Applying it changes how grading runs, so it is a
  founder decision, not a cleanup. Until that decision is made, do not apply it and do not
  record it.
- *28 files from 23 Sep on carry a hand-picked timestamp, not the version production
  recorded* (for example `20261214120000_photo_retention_14_days.sql` is
  `20261214205924` on the server). The name after the timestamp matches in every case. This
  breaks the naming rule above; renaming them also touches tests and docs that cite the
  timestamps, so it is a separate change.
- *Seven of those 28 ran on production as a narrower or patched version of the file*
  (`persist_ela_area`, `persist_student_order`, `answer_key_check`,
  `points_final_answers_stable_order`, `atomic_workspace_revision`,
  `custom_standards_per_framework`, `provider_deleted_at`): the recorded SQL differs from the
  file even with comments and whitespace stripped. The ones read so far carry a header saying
  they are the schema part or an in-place patch of the file. The end state was not compared
  object by object.

**The history is not a clean linear design.** Several migrations replace
functions defined a few files earlier — `get_workspace_json` is defined four
times, `upsert_global_standards` three, `create_scan` four. That is what was
actually run, in the order it was run, so a replay reproduces the real
database. Read the *last* definition of anything to know its current shape.

**Three cron jobs are not represented by a file here.** `purge-expired-uploads`
(09:00 UTC), `purge-expired-student-notes` (09:15 UTC) and
`roll-expired-billing-periods` (09:30 UTC, calling
`public.roll_expired_billing_periods()`) were all scheduled from the SQL
editor, so `cron.job` is the only record of them. The functions they call do
have migrations; the schedules do not. Check `select * from cron.job` before
assuming a nightly job exists. Since 2026-12-15 `purge-expired-uploads`'s
`net.http_post` passes `timeout_milliseconds := 60000` (the edge function now
checks its 50-second budget between batches, so a run can go slightly past it;
pg_net's default is 5), also set only in `cron.job` (checked read-only on
production 2026-12-15).

A fourth, `purge-scan-payloads` (09:45 UTC, calling
`public.purge_scan_payloads()`), **is** in a migration --
`20260921233844_clear_scan_payloads_after_48_hours.sql` schedules it as well as
defining the function, so this one replays from the directory rather than
existing only in `cron.job`. New scheduled jobs should follow it rather than
the three above. The full nightly sequence is now:

| Time (UTC) | Job | What it clears |
|---|---|---|
| 09:00 | `purge-expired-uploads` | Uploaded images and PDFs 14 days after upload |
| 09:15 | `purge-expired-student-notes` | Teacher notes past a teacher-set expiry |
| 09:30 | `roll-expired-billing-periods` | Rolls billing periods that have ended |
| 09:45 | `purge-scan-payloads` | `scans.params`, `.result`, `.error` past 48 hours |

## Working on the schema from here

Apply changes as migrations against the project so the remote and this
directory stay in step, and commit the file in the same change as the code
that depends on it. A schema change that reaches production without a file
here puts the repository straight back where it started.

Before changing an `admin_*` view, note that `CREATE OR REPLACE VIEW` does
**not** carry `reloptions` forward, so it silently resets `security_invoker`.
Re-assert the setting and the revokes in the same migration —
`20260915013908_admin_views_definer_again_keep_grants_revoked.sql` exists
because that bit twice in one afternoon.
