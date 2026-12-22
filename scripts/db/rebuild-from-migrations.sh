#!/usr/bin/env bash
# Rebuild the database from nothing but supabase/migrations/, in filename order,
# on a throwaway local Postgres, and stop at the first file that fails.
#
#   scripts/db/rebuild-from-migrations.sh            # all files
#   KEEP=1 scripts/db/rebuild-from-migrations.sh     # leave the server running
#
# Why: until December 2026 nothing proved the migration history could build the
# schema from scratch, and it could not -- a Supabase branch replaying
# production's recorded history stopped at tbf_18 because the first migration
# (20260908054530) was applied before tracking began. See
# supabase/migrations/README.md, "Rebuilding from scratch".
#
# Needs: Postgres 16 server binaries (initdb, pg_ctl, psql) and pgvector. The
# pg_cron stand-in in supabase/rebuild/ is copied into the server's extension
# directory (with sudo when that directory is not writable); the script refuses
# to run where a real pg_cron is installed rather than replace it. Must not run
# as root: initdb refuses.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIGRATIONS="$ROOT/supabase/migrations"
REBUILD="$ROOT/supabase/rebuild"
PG_CONFIG="${PG_CONFIG:-$(command -v pg_config || echo /usr/lib/postgresql/16/bin/pg_config)}"
BIN="${PGBIN:-$("$PG_CONFIG" --bindir)}"
SHARE="$("$PG_CONFIG" --sharedir)/extension"
PORT="${PGPORT_REBUILD:-55432}"
WORK=""
DB=rebuild

# pg_config on Debian/Ubuntu can point at a client-only bindir; prefer the server's.
if [ ! -x "$BIN/initdb" ] && [ -x /usr/lib/postgresql/16/bin/initdb ]; then BIN=/usr/lib/postgresql/16/bin; fi
[ -x "$BIN/initdb" ] || { echo "No initdb in $BIN. Install the Postgres 16 server." >&2; exit 2; }
[ -f "$SHARE/vector.control" ] || { echo "pgvector is not installed in $SHARE (apt: postgresql-16-pgvector)." >&2; exit 2; }

# Never overwrite a real pg_cron: the stand-in replaces its control file, which
# would break the real extension on a developer's machine (review of #248).
if [ -f "$SHARE/pg_cron.control" ] && ! grep -q "stand-in pg_cron" "$SHARE/pg_cron.control"; then
  echo "A real pg_cron is installed in $SHARE; this script would replace it with a stand-in." >&2
  echo "Run it on a machine without pg_cron (CI does), or remove the postgresql-16-cron package first." >&2
  exit 2
fi
if ! cmp -s "$REBUILD/pg_cron--1.0.sql" "$SHARE/pg_cron--1.0.sql" || ! cmp -s "$REBUILD/pg_cron.control" "$SHARE/pg_cron.control"; then
  if [ -w "$SHARE" ]; then SUDO=""; else SUDO="sudo"; fi
  $SUDO rm -f "$SHARE"/pg_cron--*.sql
  $SUDO cp "$REBUILD/pg_cron.control" "$REBUILD/pg_cron--1.0.sql" "$SHARE/"
fi

cleanup() {
  if [ -n "$WORK" ] && [ -z "${KEEP:-}" ]; then "$BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; fi
}
trap cleanup EXIT
WORK="$(mktemp -d)"

"$BIN/initdb" -D "$WORK/data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
"$BIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null
PSQL=("$BIN/psql" -h "$WORK" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" -d postgres -c "create database $DB" >/dev/null
# DEFAULT_GRANTS=none: a Supabase project made since 2026, where a new table or
# function is NOT open to the API roles by itself. The migrations have to grant
# everything the app needs, or a restore gives a database it cannot use.
STANDINS="$REBUILD/stand-ins.sql"
if [ "${DEFAULT_GRANTS:-old}" = none ]; then
  STANDINS="$WORK/stand-ins.sql"
  grep -v '^alter default privileges in schema public grant all' "$REBUILD/stand-ins.sql" >"$STANDINS"
  [ "$(grep -c '^alter default privileges' "$REBUILD/stand-ins.sql")" = 3 ] || { echo "stand-ins.sql: expected 3 default-privilege lines" >&2; exit 1; }
fi
"${PSQL[@]}" -d "$DB" -f "$STANDINS" >/dev/null 2>"$WORK/err" || { cat "$WORK/err" >&2; echo "FAILED: supabase/rebuild/stand-ins.sql" >&2; exit 1; }

applied=0
for f in "$MIGRATIONS"/*.sql; do
  if ! "${PSQL[@]}" -d "$DB" --single-transaction -f "$f" >/dev/null 2>"$WORK/err"; then
    { grep -v '^psql:.*NOTICE' "$WORK/err" || true; } | head -20 >&2
    echo "FAILED at $(basename "$f") after $applied migrations applied cleanly." >&2
    exit 1
  fi
  applied=$((applied + 1))
done

# A rebuild that "succeeds" with no tables would prove nothing: read back a few
# objects the app cannot run without, and round-trip an empty workspace.
"${PSQL[@]}" -d "$DB" -At >"$WORK/check" <<'SQL'
select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE';
select count(*) from pg_policies where schemaname = 'public';
select count(*) from cron.job;
begin;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000001', 'rebuild@example.invalid', '{}');
select 'SYNC:' || public.sync_workspace('00000000-0000-4000-8000-000000000001', '{"classes":[{"id":"c1","name":"Rebuild check","grade":"5"}]}'::jsonb)::text;
select 'ROUNDTRIP:' || coalesce(public.get_workspace_json('00000000-0000-4000-8000-000000000001') -> 'classes' -> 0 ->> 'name', '');
rollback;
SQL
mapfile -t got <"$WORK/check"
tables="${got[0]}"; policies="${got[1]}"; jobs="${got[2]}"
roundtrip="$(sed -n 's/^ROUNDTRIP://p' "$WORK/check")"
echo "Applied $applied migrations to an empty database: $tables tables, $policies RLS policies, $jobs cron jobs."
if [ "$roundtrip" != "Rebuild check" ]; then
  echo "FAILED: a class saved with sync_workspace did not come back from get_workspace_json (got '$roundtrip')." >&2
  exit 1
fi
echo "Workspace save/reload round trip on the rebuilt database: ok."
# Two made-up teachers: neither may read or change anything of the other's, and
# a reset or a deletion leaves nothing behind. Rolled back at the end.
if ! "${PSQL[@]}" -d "$DB" -At -f "$ROOT/scripts/db/isolation-checks.sql" 2>"$WORK/err"; then
  grep -v NOTICE "$WORK/err" >&2 || true
  echo "FAILED: scripts/db/isolation-checks.sql" >&2
  exit 1
fi
if ! "${PSQL[@]}" -d "$DB" -At -f "$ROOT/scripts/db/collector-checks.sql" 2>"$WORK/err"; then
  grep -v NOTICE "$WORK/err" >&2 || true
  echo "FAILED: scripts/db/collector-checks.sql" >&2
  exit 1
fi
[ -n "${KEEP:-}" ] && echo "Server left running: psql -h $WORK -p $PORT -U postgres -d $DB"
exit 0
