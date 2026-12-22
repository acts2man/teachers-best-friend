import { z } from "zod";
import { collectScan } from "@/lib/collect-scan";
import { HttpError } from "@/lib/teacher-server";
import { hasSupabaseConfig } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 26;

const input = z.object({ token: z.string().uuid() });

/**
 * Collects one finished class-set grading job when no browser is open.
 *
 * Called by the database, not by a person (request_scan_collection, run every
 * minute by the `collect-finished-grading` job). There is no session: the
 * caller proves itself with a token the database made for this one scan,
 * which works once and for two minutes, and the database -- not the request --
 * says which scan and which teacher it is for.
 *
 * The reply says only how it went. pg_net keeps replies for hours, so nothing
 * a student wrote may ever be in it.
 */
export async function POST(request: Request) {
  const reply = (status: string, http = 200) => Response.json({ status }, { status: http });
  if (!hasSupabaseConfig()) return reply("unavailable", 503);
  const body = input.safeParse(await request.json().catch(() => null));
  if (!body.success) return reply("refused", 403);
  try {
    const { token } = body.data;
    const { data, error } = await createServiceClient().rpc("redeem_scan_collection", { p_token: token });
    if (error) throw new HttpError(500, "redeem_scan_collection failed", error.message);
    const due = (data as { scan_id: string; teacher_id: string }[] | null)?.[0];
    if (!due) return reply("refused", 403);
    return reply((await collectScan(due.teacher_id, due.scan_id, { collection: token })).status);
  } catch (e) {
    // The next minute's run asks again while the provider still has the job.
    console.error("Collecting a finished job failed", e instanceof HttpError ? String(e.detail || e.message) : e instanceof Error ? e.name : "unknown");
    return reply("error", 500);
  }
}
