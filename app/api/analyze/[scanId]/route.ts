import { collectScan } from "@/lib/collect-scan";
import { apiError, HttpError, owningTeacherId } from "@/lib/teacher-server";
import { hasSupabaseConfig } from "@/lib/supabase/server";

export const maxDuration = 26;

/** The browser's poll for one background job. The work is in lib/collect-scan.ts. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ scanId: string }> },
) {
  try {
    if (!hasSupabaseConfig())
      throw new HttpError(404, "This analysis could not be found.");
    const user = await owningTeacherId();
    const { scanId } = await context.params;
    return Response.json(await collectScan(user, scanId));
  } catch (e) {
    return apiError(e);
  }
}
