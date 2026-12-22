/**
 * Database health for the scheduled production monitor
 * (.github/workflows/production-monitor.yml). See lib/production-health.ts for
 * what is checked and why each check looks at outcomes rather than at jobs.
 *
 * Two answers:
 *
 *   No Authorization header: which checks pass, by name, and nothing else. No
 *   counts, ids or text. The monitor publishes the same names in an issue on a
 *   public repository. Until 22 Dec 2026 this needed a secret set in two
 *   places; it never was, so for the monitor's first week nothing watched the
 *   photo cleanup or failed grading. A passing answer is kept for five
 *   minutes and a failing one for 45 seconds, so polling is not database load. `?strict=1` answers 503 when a
 *   check fails, for uptime services that only read the status code.
 *
 *   `Authorization: Bearer <MONITOR_TOKEN>`: the same checks with their counts.
 *     503  MONITOR_TOKEN is not set on this site (or is under 32 characters)
 *     401  wrong token
 *
 * Otherwise a failing check is still a 200: the HTTP status says whether the
 * monitor could ask, `ok` says what it found.
 */
import { apiError, HttpError } from "@/lib/teacher-server";
import { hasSupabaseConfig } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { cached, FAILING_KEPT_MS, HEALTHY_KEPT_MS, monitorTokenState, publicHealth, runHealthChecks, type HealthClient } from "@/lib/production-health";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const check = () => runHealthChecks(createServiceClient() as unknown as HealthClient);
const recentCheck = cached(check, (r) => (r.ok ? HEALTHY_KEPT_MS : FAILING_KEPT_MS));

export async function GET(req: Request) {
  try {
    const authorization = req.headers.get("authorization");
    const headers = { "cache-control": "no-store" };
    if (authorization === null) {
      if (!hasSupabaseConfig()) throw new HttpError(503, "No database on this deployment.");
      const report = publicHealth(await recentCheck());
      const strict = new URL(req.url).searchParams.get("strict") === "1";
      return Response.json(report, { status: strict && !report.ok ? 503 : 200, headers });
    }
    const state = monitorTokenState(process.env.MONITOR_TOKEN, authorization);
    if (state === "unconfigured") throw new HttpError(503, "Monitoring is not configured on this site.");
    if (state === "denied") throw new HttpError(401, "Not allowed.");
    if (!hasSupabaseConfig()) throw new HttpError(503, "No database on this deployment.");
    return Response.json(await check(), { headers });
  } catch (e) {
    return apiError(e);
  }
}
