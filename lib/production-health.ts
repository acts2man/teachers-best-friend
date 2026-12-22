/**
 * What the scheduled production monitor asks the database (14 Dec 2026).
 *
 * Before this, nothing told anyone when production broke: no error tracker, no
 * uptime check, no alert. The nightly cleanup jobs report "succeeded" in
 * cron.job_run_details even when the work they hand off fails -- the photo
 * purge is an HTTP call to an edge function, and pg_cron only records that the
 * call was queued. So every check here looks at the OUTCOME, not at the job:
 * is anything still sitting there that a working job would have removed?
 *
 * Counts only. Nothing here returns an id, a name, a message or anything a
 * student wrote (R8 in docs/system-map.md), because the answer travels to a
 * GitHub runner and into a public repository's issue.
 *
 * Each threshold is the first value that is a problem. A check is ok while its
 * count is below it.
 */
import { timingSafeEqual } from "node:crypto";

/** Hours past `expires_at` before an unpurged photo counts as overdue. The
 * purge runs daily at 09:00 UTC, so a file can legitimately wait up to 24h;
 * 26h leaves room for a slow run. */
export const PHOTO_GRACE_HOURS = 26;
/** Scan payloads are cleared after 48h by a 09:45 UTC daily job: 48 + 24 + 2. */
export const PAYLOAD_OVERDUE_HOURS = 74;
/** app_events are deleted after 30 days by a 09:50 UTC daily job: 30d + 2d. */
export const EVENTS_OVERDUE_DAYS = 32;
/** A scan still `analyzing` after this long is stuck. */
export const STUCK_AFTER_HOURS = 1;
/** Only stuck scans newer than this alert. Production has three name-pass
 * scans stuck since early Oct 2026; they are known and would otherwise keep
 * the alert open forever. */
export const STUCK_LOOKBACK_DAYS = 7;
/** Window for failed scans and logged app errors. */
export const RECENT_HOURS = 24;
/** Failed AI runs in RECENT_HOURS that alert. One failure is often a bad
 * photo or an oversized batch the teacher was already told about; three in a
 * day is a pattern. Production had one in the 30 days to 14 Dec 2026. */
export const FAILED_SCANS_ALERT_AT = 3;
/** Requests from the database to collect a finished grading job
 * (request_scan_collection) that the site never took up, in RECENT_HOURS, that
 * alert. One or two can fall into a deploy; more means the job is knocking on
 * the wrong address or the site is refusing it, which nothing else would show
 * until a teacher closed the browser mid-grade and lost the work. */
export const UNANSWERED_COLLECTIONS_ALERT_AT = 3;
/** app_events in RECENT_HOURS that alert. Any signed-in account can write
 * them (a 409 from a second device, a dropped network, a browser extension),
 * so one is not an outage. Production had one in the 30 days to 14 Dec 2026. */
export const APP_ERRORS_ALERT_AT = 10;
/** Lesson scans are left `analyzing` whenever a phone drops the POST response
 * (lib/lesson-orphan.ts), and some can only be cleared by hand, so they are
 * reported but never alert. Grading stages alert. */
export const STUCK_IGNORED_STAGES = ["lesson"];

/** Platform alerts that stop teachers working, or soon will. */
export const URGENT_ALERTS = {
  out_of_credit: "AI account out of credit",
  platform_cost_cap: "Daily AI spend ceiling reached",
  spend_check_failed: "AI runs refused because the spending check failed",
  classroom_size: "A classroom close to its size limit",
};

export type HealthCheck = {
  key: string;
  label: string;
  ok: boolean;
  count: number | null;
  detail: string;
};

export type HealthReport = { ok: boolean; checkedAt: string; checks: HealthCheck[] };

type Outcome = {
  status?: number;
  count?: number | null;
  data?: Record<string, unknown>[] | null;
  error: { message: string } | null;
};

/** The slice of the PostgREST builder this uses. Every filter returns the
 * same builder; awaiting it gives a count (head) or rows. */
export interface HealthQuery extends PromiseLike<Outcome> {
  is(col: string, v: null): HealthQuery;
  eq(col: string, v: unknown): HealthQuery;
  neq(col: string, v: unknown): HealthQuery;
  lt(col: string, v: string): HealthQuery;
  gte(col: string, v: string): HealthQuery;
  or(filter: string): HealthQuery;
  limit(n: number): HealthQuery;
}
export interface HealthClient {
  from(table: string): {
    select(cols: string, opts?: { count: "exact"; head: true }): HealthQuery;
  };
}

const hoursAgo = (now: Date, h: number) => new Date(now.getTime() - h * 3600_000).toISOString();

async function count(q: HealthQuery): Promise<number> {
  const { count, error, status } = await q;
  if (error) throw new Error(error.message || `HTTP ${status ?? "?"}`);
  // supabase-js turns a 404 on a HEAD request (a table that is gone or not in
  // PostgREST's schema cache) into status 204 with no error and no count.
  // Reading that as 0 would let a check pass forever without reading anything.
  if (typeof count !== "number") throw new Error(`no count returned (HTTP ${status ?? "?"})`);
  return count;
}

/** A check whose query throws is a failed check, never a crashed endpoint:
 * "we could not tell" has to reach someone too. */
async function guarded(
  key: string,
  label: string,
  run: () => Promise<{ count: number; ok: boolean; detail: string }>,
): Promise<HealthCheck> {
  try {
    const r = await run();
    return { key, label, ...r };
  } catch (e) {
    return {
      key,
      label,
      ok: false,
      count: null,
      detail: `could not read: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200),
    };
  }
}

/** Groups a column's values into "a=2, b=1" without returning any row. */
async function breakdown(q: HealthQuery, col: string): Promise<string> {
  const { data, error } = await q.limit(500);
  if (error || !data) return "";
  const sample = data.length >= 500 ? " (first 500)" : "";
  const tally = new Map<string, number>();
  for (const r of data) {
    const v = r[col] == null ? "none" : String(r[col]);
    tally.set(v, (tally.get(v) ?? 0) + 1);
  }
  return [...tally.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k}=${n}`)
    .join(", ") + sample;
}

export async function runHealthChecks(db: HealthClient, now: Date = new Date()): Promise<HealthReport> {
  const head = { count: "exact", head: true } as const;
  const checks: HealthCheck[] = [];

  // 1. Photo cleanup: purge-expired-uploads (edge function, daily 09:00 UTC).
  checks.push(
    await guarded("photo_cleanup", "Nightly photo cleanup", async () => {
      const cutoff = hoursAgo(now, PHOTO_GRACE_HOURS);
      let n = 0;
      for (const table of ["teacher_uploads", "uploads"]) {
        n += await count(db.from(table).select("id", head).is("purged_at", null).lt("expires_at", cutoff));
      }
      return {
        count: n,
        ok: n === 0,
        detail:
          n === 0
            ? "no photo is more than a day past its deletion date"
            : `${n} photo(s) are more than ${PHOTO_GRACE_HOURS}h past their deletion date and still stored`,
      };
    }),
  );

  // 2. Scan payload cleanup: purge_scan_payloads (pg_cron, daily 09:45 UTC).
  // Catalog rows keep their payload on purpose. `neq` alone would skip rows
  // whose stage is NULL (the oldest ones), so those are counted separately --
  // the same trap the purge function's own comment describes.
  checks.push(
    await guarded("scan_payload_cleanup", "Nightly scan-result cleanup", async () => {
      const cutoff = hoursAgo(now, PAYLOAD_OVERDUE_HOURS);
      const payload = "params.not.is.null,result.not.is.null,error.not.is.null";
      const n =
        (await count(db.from("scans").select("id", head).lt("created_at", cutoff).neq("stage", "catalog").or(payload))) +
        (await count(db.from("scans").select("id", head).lt("created_at", cutoff).is("stage", null).or(payload)));
      return {
        count: n,
        ok: n === 0,
        detail:
          n === 0
            ? "no AI result is kept past 48 hours"
            : `${n} scan(s) still hold AI input or output more than ${PAYLOAD_OVERDUE_HOURS}h after they ran`,
      };
    }),
  );

  // 3. Error-log cleanup: purge-app-events (pg_cron, daily 09:50 UTC).
  checks.push(
    await guarded("event_log_cleanup", "Nightly error-log cleanup", async () => {
      const n = await count(
        db.from("app_events").select("id", head).lt("created_at", hoursAgo(now, EVENTS_OVERDUE_DAYS * 24)),
      );
      return {
        count: n,
        ok: n === 0,
        detail: n === 0 ? "no error-log entry older than 30 days" : `${n} error-log entries are older than ${EVENTS_OVERDUE_DAYS} days`,
      };
    }),
  );

  // 4. Failed scans (grading, name pass, lessons, key checks) in the last day.
  checks.push(
    await guarded("failed_scans", `Failed AI runs (last ${RECENT_HOURS}h)`, async () => {
      const since = hoursAgo(now, RECENT_HOURS);
      const n = await count(db.from("scans").select("id", head).eq("status", "failed").gte("created_at", since));
      const by = n ? await breakdown(db.from("scans").select("stage").eq("status", "failed").gte("created_at", since), "stage") : "";
      return {
        count: n,
        ok: n < FAILED_SCANS_ALERT_AT,
        detail: n === 0 ? "none" : `${n} failed${by ? ` (by stage: ${by})` : ""}; alerts at ${FAILED_SCANS_ALERT_AT}`,
      };
    }),
  );

  // 5. Scans stuck in `analyzing`. Lesson scans are reported, never alerted on.
  checks.push(
    await guarded("stuck_scans", "AI runs stuck in progress", async () => {
      const stuck = () =>
        db
          .from("scans")
          .select("stage")
          .eq("status", "analyzing")
          .lt("created_at", hoursAgo(now, STUCK_AFTER_HOURS))
          .gte("created_at", hoursAgo(now, STUCK_LOOKBACK_DAYS * 24));
      // Grading stages, NULL stage included: `neq` alone drops NULL rows, so
      // they are counted separately (the same split as the payload check).
      // Plain neq/is rather than `not.in` inside `or`, so nothing here relies
      // on filter syntax the tests' stub cannot vouch for.
      const stuckHead = () =>
        db
          .from("scans")
          .select("id", head)
          .eq("status", "analyzing")
          .lt("created_at", hoursAgo(now, STUCK_AFTER_HOURS))
          .gte("created_at", hoursAgo(now, STUCK_LOOKBACK_DAYS * 24));
      let n = await count(stuckHead().is("stage", null));
      // The ignored list is one stage today; each extra one is another neq.
      let q = stuckHead();
      for (const st of STUCK_IGNORED_STAGES) q = q.neq("stage", st);
      n += await count(q);
      const all = await count(stuckHead());
      const by = all ? await breakdown(stuck(), "stage") : "";
      const lessons = Math.max(0, all - n);
      return {
        count: n,
        ok: n === 0,
        detail:
          all === 0
            ? `none started in the last ${STUCK_LOOKBACK_DAYS} days`
            : `${all} still analyzing after more than ${STUCK_AFTER_HOURS}h${by ? ` (by stage: ${by})` : ""}` +
              (lessons ? `; ${lessons} lesson run(s) do not alert -- clear them with the admin lesson-orphan sweep` : ""),
      };
    }),
  );

  // 5b. The background collector knocking with nobody answering. A token is
  // spent the moment the site takes the request, whatever happens next.
  checks.push(
    await guarded("collector", "Collecting grading when no browser is open", async () => {
      const n = await count(
        db
          .from("scan_collections")
          .select("token", head)
          .is("used_at", null)
          .lt("created_at", hoursAgo(now, 5 / 60))
          .gte("created_at", hoursAgo(now, RECENT_HOURS)),
      );
      return {
        count: n,
        ok: n < UNANSWERED_COLLECTIONS_ALERT_AT,
        detail: n === 0 ? "none unanswered" : `${n} request(s) the site never took up; alerts at ${UNANSWERED_COLLECTIONS_ALERT_AT}. Check the address in the collect-finished-grading cron job`,
      };
    }),
  );

  // 6. Errors the app itself logged (browser errors, failed API calls, AI and
  // sync failures). forced_test is the deliberate test event and never counts.
  checks.push(
    await guarded("app_errors", `Errors logged by the app (last ${RECENT_HOURS}h)`, async () => {
      const since = hoursAgo(now, RECENT_HOURS);
      const n = await count(
        db.from("app_events").select("id", head).neq("event_type", "forced_test").gte("created_at", since),
      );
      const by = n
        ? await breakdown(
            db.from("app_events").select("event_type").neq("event_type", "forced_test").gte("created_at", since),
            "event_type",
          )
        : "";
      return {
        count: n,
        ok: n < APP_ERRORS_ALERT_AT,
        detail: n === 0 ? "none" : `${n} logged${by ? ` (${by})` : ""}; alerts at ${APP_ERRORS_ALERT_AT}`,
      };
    }),
  );

  // 7. Alerts the app filed for an operator (lib/platform-alerts.ts). They show
  // on the admin dashboard, which nobody opens at the moment one is filed. One
  // check per kind: a size warning waiting to be read must not hide the AI
  // account running dry. A teacher reaching their own cap is ordinary, not here.
  for (const [kind, label] of Object.entries(URGENT_ALERTS)) {
    checks.push(
      await guarded(`alert_${kind}`, label, async () => {
        const n = await count(db.from("platform_alerts").select("id", head).eq("kind", kind).is("acknowledged_at", null));
        return { count: n, ok: n === 0, detail: n === 0 ? "none" : `${n} waiting; read and acknowledge on the admin dashboard` };
      }),
    );
  }

  return { ok: checks.every((c) => c.ok), checkedAt: now.toISOString(), checks };
}

/** Constant-time comparison of the bearer token. A token shorter than 32
 * characters counts as not configured, so a placeholder can't open it. */
export function monitorTokenState(
  configured: string | undefined,
  authorization: string | null,
): "unconfigured" | "denied" | "allowed" {
  const want = (configured ?? "").trim();
  if (want.length < 32) return "unconfigured";
  const m = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "");
  if (!m) return "denied";
  const a = Buffer.from(want);
  const b = Buffer.from(m[1]);
  return a.length === b.length && timingSafeEqual(a, b) ? "allowed" : "denied";
}

export type PublicHealth = { ok: boolean; checkedAt: string; checks: { key: string; label: string; ok: boolean }[] };

/** What anyone may read: which checks pass, with no count and no detail. It is
 * exactly what the monitor already publishes in an issue on a public
 * repository when a check fails. */
export function publicHealth(report: HealthReport): PublicHealth {
  return {
    ok: report.ok,
    checkedAt: report.checkedAt,
    checks: report.checks.map(({ key, label, ok }) => ({ key, label, ok })),
  };
}

/** How long a public answer is kept. Less than the monitor's second look (75 s)
 * either way: a kept failure would confirm itself, and a kept pass on another
 * instance would cancel a real one. */
export const ANSWER_KEPT_MS = 60_000;

/** Failing checks for an uptime service that reads only the status code. The
 * size warning is left out: it can wait unread for weeks, and a service already
 * at 503 has nothing new to say when something worse breaks. */
export function strictlyHealthy(health: PublicHealth): boolean {
  return health.checks.every((c) => c.ok || c.key === "alert_classroom_size");
}

/** Remembers one answer for `keptMs`, and shares a run in
 * progress, so polling the public answer cannot become load on the database. A
 * run that hangs is given up on after `timeoutMs`, so it cannot hold everyone. */
export function cached<T>(
  run: () => Promise<T>,
  keptMs: number,
  { clock = Date.now, timeoutMs = 15_000 }: { clock?: () => number; timeoutMs?: number } = {},
): () => Promise<T> {
  let value: { until: number; result: T } | null = null;
  let running: Promise<T> | null = null;
  return () => {
    if (value && clock() < value.until) return Promise.resolve(value.result);
    if (running) return running;
    let timer: ReturnType<typeof setTimeout>;
    const giveUp = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Health checks took too long.")), timeoutMs);
    });
    running = Promise.race([Promise.resolve().then(run), giveUp])
      .then((result) => {
        value = { until: clock() + keptMs, result };
        return result;
      })
      .finally(() => {
        clearTimeout(timer);
        running = null;
      });
    return running;
  };
}
