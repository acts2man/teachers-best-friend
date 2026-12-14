/**
 * Database health for the scheduled production monitor
 * (.github/workflows/production-monitor.yml). See lib/production-health.ts for
 * what is checked and why each check looks at outcomes rather than at jobs.
 *
 * Not public: it needs `Authorization: Bearer <MONITOR_TOKEN>`, the same value
 * set in Netlify's environment and as the MONITOR_TOKEN secret on the GitHub
 * repository. It answers counts only, never ids or text, but a stranger has no
 * business polling our failure rate either.
 *
 *   503  MONITOR_TOKEN is not set on this site (or is under 32 characters)
 *   401  wrong or missing token
 *   200  { ok, checkedAt, checks: [{ key, label, ok, count, detail }] }
 *
 * A failing check is still a 200: the HTTP status says whether the monitor
 * could ask, `ok` says what it found.
 */
import { apiError, HttpError } from "@/lib/teacher-server";
import { hasSupabaseConfig } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { monitorTokenState, runHealthChecks, type HealthClient } from "@/lib/production-health";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(req: Request) {
  try {
    const state = monitorTokenState(process.env.MONITOR_TOKEN, req.headers.get("authorization"));
    if (state === "unconfigured") throw new HttpError(503, "Monitoring is not configured on this site.");
    if (state === "denied") throw new HttpError(401, "Not allowed.");
    if (!hasSupabaseConfig()) throw new HttpError(503, "No database on this deployment.");
    const db = createServiceClient() as unknown as HealthClient;
    const report = await runHealthChecks(db);
    return Response.json(report, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return apiError(e);
  }
}
