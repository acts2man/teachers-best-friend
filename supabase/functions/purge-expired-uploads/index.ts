import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Deletes uploaded student work whose retention window has passed.
//
// This has to run here rather than in SQL: Postgres blocks direct DELETE
// against storage.objects, and the documented escape hatch only removes the
// database row while leaving the file itself orphaned in the bucket. A
// privacy commitment to delete student work needs the file actually gone, so
// this goes through the Storage API.
//
// Two tables are covered. teacher_uploads is what the app writes to today;
// uploads is the older table kept for the rows already in it.
//
// Scheduled by pg_cron (job "purge-expired-uploads", daily at 09:00 UTC),
// which calls this over pg_net. See supabase/migrations/README.md.
//
// Deployed with verify_jwt OFF: that check only knows Supabase's old project
// keys, which are being retired. The job sends a secret of its own instead, and
// nothing below runs until the database has said it is the right one.

const BATCH = 200;

// One run used to take a single batch of 200 rows per table and stop. A class
// scan writes two rows per page (the page and its name strip), so a busy day
// -- 169 rows on 19 Nov 2026, one class set short of 200 -- would leave the
// rest for the next day's run, a day past the 14 days the published pages
// promise. Now a run keeps taking batches until none is left, a batch moves
// nothing (every row in it failed; the next run tries them again), or this
// much time has passed, well inside the edge runtime's own wall-clock limit.
const BUDGET_MS = 50_000;

type Row = { id: string; object_path: string; bucket_id?: string | null };
type Report = { due: number; deleted: number; more?: true; failures?: string[]; error?: string };

/**
 * The project's default secret key, from the variable Supabase documents for
 * it. The older variable goes with the old project keys; it is read only where
 * the new one is missing.
 */
function serverKey(): string | undefined {
  try {
    const key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}")?.default;
    if (typeof key === "string" && key) return key;
  } catch {
    // Unreadable: fall through to the older variable.
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
}

const refuse = (status: number, error: string) =>
  new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (request: Request) => {
  const sent = request.headers.get("x-cleanup-key");
  if (!sent) return refuse(401, "not allowed");

  const url = Deno.env.get("SUPABASE_URL");
  const key = serverKey();
  if (!url || !key) {
    return new Response(
      JSON.stringify({ ok: false, error: "missing service credentials" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
  const db = createClient(url, key, {
    // The database refuses the server key without it (lib/app-release.ts).
    global: { headers: { "x-app-release": "1" } },
  });
  const { data: allowed, error: keyError } = await db.rpc("is_photo_cleanup_key", { p_key: sent });
  if (keyError) {
    console.error("Checking the cleanup key failed", keyError.message);
    return refuse(500, "could not check the caller");
  }
  if (allowed !== true) return refuse(401, "not allowed");

  const report: Record<string, Report> = {};
  const started = Date.now();

  for (const table of ["teacher_uploads", "uploads"] as const) {
    const out: Report = { due: 0, deleted: 0 };
    report[table] = out;
    const failures: string[] = [];

    for (;;) {
      const { data, error } = await db
        .from(table)
        .select(table === "uploads" ? "id, object_path, bucket_id" : "id, object_path")
        .is("purged_at", null)
        .lte("expires_at", new Date().toISOString())
        .limit(BATCH);

      if (error) {
        out.error = error.message;
        break;
      }
      const rows = (data ?? []) as Row[];
      if (rows.length === 0) break;

      // Group by bucket so one call per bucket removes its objects.
      const byBucket = new Map<string, Row[]>();
      for (const row of rows) {
        const bucket = row.bucket_id ?? "teacher-documents";
        byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), row]);
      }

      const purgedIds: string[] = [];
      for (const [bucket, bucketRows] of byBucket) {
        // Never the regression fixtures: those are copies a teacher agreed to
        // keep for testing, deleted by revoking them or with the account. No
        // upload row points there today; this keeps it that way by construction.
        if (bucket === "regression-fixtures") continue;
        const paths = bucketRows.map((r) => r.object_path).filter(Boolean);
        const { error: rmError } = await db.storage.from(bucket).remove(paths);
        if (rmError) {
          // Leave purged_at unset so the next run retries rather than
          // reporting work as deleted when the file is still there.
          failures.push(`${bucket}: ${rmError.message}`);
          continue;
        }
        purgedIds.push(...bucketRows.map((r) => r.id));
      }

      let marked = 0;
      if (purgedIds.length > 0) {
        const { error: markError } = await db
          .from(table)
          .update({ purged_at: new Date().toISOString() })
          .in("id", purgedIds);
        if (markError) failures.push(`mark: ${markError.message}`);
        else marked = purgedIds.length;
      }

      out.due += rows.length;
      out.deleted += marked;
      if (rows.length < BATCH) break;
      // Nothing moved: the same rows would come back forever. Stop; the next
      // run tries them again, and the overdue count shows they are waiting.
      if (marked === 0 || Date.now() - started > BUDGET_MS) {
        out.more = true;
        break;
      }
    }
    if (failures.length) out.failures = failures;
  }

  // Files no live row names: the bytes were stored and the row was lost, or
  // the row went and the file did not. The loop above can never see them, and
  // the 14 days are promised for the photo, not for its row.
  const orphans: Report = { due: 0, deleted: 0 };
  report.files_without_row = orphans;
  for (;;) {
    const { data, error } = await db.rpc("expired_documents_without_row", { p_limit: BATCH });
    if (error) {
      orphans.error = error.message;
      break;
    }
    const paths = ((data ?? []) as { object_path: string }[]).map((r) => r.object_path).filter(Boolean);
    if (paths.length === 0) break;
    orphans.due += paths.length;
    const { data: removed, error: rmError } = await db.storage.from("teacher-documents").remove(paths);
    if (rmError) {
      orphans.failures = [rmError.message];
      break;
    }
    const gone = removed?.length ?? 0;
    orphans.deleted += gone;
    // One that will not go is reported, but does not hold up the rest.
    if (gone < paths.length) orphans.failures = [`${paths.length - gone} file(s) were not removed`];
    if (gone === 0 || paths.length < BATCH) break;
    // Out of time: stop, and let the next run carry on.
    if (Date.now() - started > BUDGET_MS) {
      orphans.more = true;
      break;
    }
  }

  // A run that could not delete everything it was due to answers 500, so the
  // call's own record (net._http_response) shows it. pg_cron marks the job
  // "succeeded" either way: it only records that the request was sent.
  const ok = Object.values(report).every((r) => !r.error && !r.failures && !r.more);
  return new Response(JSON.stringify({ ok, ...report }), {
    status: ok ? 200 : 500,
    headers: { "Content-Type": "application/json" },
  });
});
