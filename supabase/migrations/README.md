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

## What to know

**`20260908054530_add_teacher_workspace_backend.sql` was applied before migration
tracking began.** It creates `teacher_workspaces`, `teacher_uploads`, their RLS policies
and the `teacher-documents` storage bucket. Those objects exist in production, but until
it is recorded production's history starts at `20260909173020`, and anything that replays
that history (a Supabase branch, or a restore from it) stops at
`20260909210815_tbf_18_demo_template_and_reset` with `relation
"public.teacher_workspaces" does not exist`. That is exactly how the Supabase branch made
on 15 Dec 2026 failed (18 migrations applied, then `MIGRATIONS_FAILED`), and the same
failure reproduces on a scratch Postgres. `/mnt/project-files/migration-history/record-first-migration.sql`
(prepared 15 Dec) records it as a row without re-running it, and records the
`custom_standards_key` drop below; until Troy runs it, `supabase migration list` will not show
this file.

**Rebuilding from scratch** (checked 2026-12-15 on a scratch Postgres 16, never on a real
project). `scripts/db/rebuild-from-migrations.sh` replays every file here, in filename order,
on an empty database with stand-ins for what Supabase provides first (`supabase/rebuild/`:
roles, `auth.users`, `storage.*`, `net.http_*`, a catalog-only `pg_cron`, and Supabase's
default grants on `public`), stops at the first file that fails, and then saves and reloads
one class through `sync_workspace` / `get_workspace_json`. The `migrations` job in
`.github/workflows/tests.yml` runs it on every pull request. On 15 Dec two rebuilds were
compared with production's live catalog (read-only): columns, constraints, indexes, RLS
flags and policies, views, triggers, function options, function bodies with comments and
whitespace removed, and grants to `anon` / `authenticated` / `service_role`.
- *From these files* (all but the not-yet-applied `20261215200000`): identical to production.
- *From production's recorded history* (its 110 `statements`, 99 taken from these files
  after an MD5 match and the 11 patch versions read from the database), with the
  first migration put back: identical except one index. Production's recorded
  `custom_standards_per_framework` is an in-place patch that does not drop the old
  `custom_standards_key` on `(teacher_id, code)`; production lost that index by hand.
  `20261215210000_drop_leftover_custom_standards_key.sql` drops it (a no-op on production).
  With both rows added, the rebuild from history matches production on every check above.
Not compared: data in config tables (`pipeline_config`, `plans`, `model_pricing`, the
standards catalog), and whatever Supabase itself owns (`auth`, `storage`, `cron`).

**Drift against production, re-measured 2026-12-15 (read-only).** 114 `.sql` files here,
110 rows in `schema_migrations`. Files with no row: the first migration and
`20261215210000` (both in the SQL file above), `20260930170000_grading_verdicts_reasoning_none`
and `20261215200000_close_tenant_isolation_and_burst_gaps` (see below and
`docs/system-map.md` §1.15). What does not line up, and why:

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
  record it. It only updates `pipeline_config` rows, so it changes no schema; a database
  rebuilt from these files does carry its settings.
- *28 files carried a hand-picked timestamp instead of the version production recorded.*
  Renamed on 2026-12-15 to the recorded version (the name after the timestamp was already
  the same), so every applied migration now has the file name `schema_migrations` gives it.
  Tests, docs and `lib/` comments were updated; comments *inside* older migration files were
  left alone (they are what ran), so a few still cite a pre-rename timestamp. The old name of
  each is in this file's git history (`git log --follow`). Replaying in the new order was
  checked to give the same schema.
- *Eleven applied rows ran as a narrower or patched version of their file*
  (`persist_ela_area`, `persist_student_order`, `answer_key_check`,
  `points_final_answers_stable_order`, `atomic_workspace_revision`,
  `custom_standards_per_framework`, `class_grading_mode`, `refund_lesson_generation`,
  `refund_only_on_failed_version`, `response_check_pages`, `provider_deleted_at`): the
  recorded SQL differs from the file even with comments and whitespace stripped. All eleven
  were read on 2026-12-15 and replayed; apart from `custom_standards_key` above they end in
  the same schema as the files.

**The history is not a clean linear design.** Several migrations replace
functions defined a few files earlier — `get_workspace_json` is defined four
times, `upsert_global_standards` three, `create_scan` four. That is what was
actually run, in the order it was run, so a replay reproduces the real
database. Read the *last* definition of anything to know its current shape.

**Two cron jobs are not represented by a file here.**
`purge-expired-student-notes` (09:15 UTC) and
`roll-expired-billing-periods` (09:30 UTC, calling
`public.roll_expired_billing_periods()`) were all scheduled from the SQL
editor, so `cron.job` is the only record of them. The functions they call do
have migrations; the schedules do not. Check `select * from cron.job` before
assuming a nightly job exists.

`purge-expired-uploads` (09:00 UTC) is scheduled by
`20261222160000_photo_cleanup_has_its_own_key.sql`. It sends a secret kept in
Vault (`photo_cleanup_key`), and the edge function, deployed with `verify_jwt`
off, asks `is_photo_cleanup_key()` before doing anything. **On a new project,
change the address in the job.** Its `net.http_post` passes `timeout_milliseconds := 60000` (the edge function now
checks its 50-second budget between batches, so a run can go slightly past it;
pg_net's default is 5).

Another, `purge-scan-payloads` (09:45 UTC, calling
`public.purge_scan_payloads()`), **is** in a migration --
`20260921233844_clear_scan_payloads_after_48_hours.sql` schedules it as well as
defining the function, so this one replays from the directory rather than
existing only in `cron.job`. New scheduled jobs should follow it rather than
the two above. The full nightly sequence is now:

| Time (UTC) | Job | What it clears |
|---|---|---|
| 09:00 | `purge-expired-uploads` | Uploaded images and PDFs 14 days after upload |
| 09:15 | `purge-expired-student-notes` | Teacher notes past a teacher-set expiry |
| 09:30 | `roll-expired-billing-periods` | Rolls billing periods that have ended |
| 09:45 | `purge-scan-payloads` | `scans.params`, `.result`, `.error` past 48 hours |

One job is not nightly: `collect-finished-grading` runs every minute
(`20261222060000_collect_finished_grading_without_a_browser.sql`). It asks the app, at the
address written in the job, to collect class-set grading nobody has a browser open for.
That address is `https://gradelume.com` (`20261222070000_collect_grading_at_gradelume_com.sql`).
**Reschedule it with the new address when the app's domain changes.**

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
