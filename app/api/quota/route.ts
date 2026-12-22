import { hasSupabaseConfig } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { resolveOwningTeacher, guardOrigin, apiError, HttpError } from "@/lib/teacher-server";

type QuotaRow = {
  plan_id: string | null;
  quota: number;
  used: number;
  remaining: number;
  can_scan: boolean;
};

export async function GET(request: Request) {
  try {
    guardOrigin(request);
    const { id: teacher, impersonating } = await resolveOwningTeacher();
    if (!hasSupabaseConfig())
      throw new HttpError(503, "Plans are not available on this host yet.");
    // Asked for by id, not through my_scan_quota(), which answers for whoever
    // is signed in: an app manager viewing a teacher's account saw their own
    // credits there. The id comes from the session, never from the request.
    const { data, error } = await createServiceClient().rpc("scan_quota_status", {
      p_teacher: teacher,
    });
    if (error) {
      console.error("scan_quota_status failed", error.code ?? "", error.message);
      throw new HttpError(500, "Couldn’t load your plan. Please try again.");
    }
    const row = (Array.isArray(data) ? data[0] : data) as
      | Partial<QuotaRow>
      | undefined;
    const quota: QuotaRow = row
      ? {
          plan_id: row.plan_id ?? null,
          quota: Number(row.quota ?? 0),
          used: Number(row.used ?? 0),
          remaining: Number(row.remaining ?? 0),
          can_scan: Boolean(row.can_scan),
        }
      : { plan_id: null, quota: 0, used: 0, remaining: 0, can_scan: false };
    // Whose number this is. A "view as" session can lapse while the page still
    // shows the teacher; the meter drops an answer for the other account.
    return Response.json({ ...quota, viewing: impersonating }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return apiError(error);
  }
}
