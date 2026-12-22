import { z } from "zod";
import {
  apiError,
  guardOrigin,
  HttpError,
  owningTeacherId,
  writingTeacherId,
} from "@/lib/teacher-server";
import { hasSupabaseConfig } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { onlyFailedChanged, withoutSeen } from "@/lib/scan-session";

/**
 * A class scan in progress, kept on the teacher's account so the phone and the
 * computer show the same scan (class_scan_sessions; lib/scan-session.ts).
 *
 * GET    ?assessmentId=…  -> { state, revision } or { state: null, revision: 0 }
 * PUT    { assessmentId, state, baseRevision } -> { revision }, or 409 with the
 *        newer { state, revision } when another device saved first
 * DELETE ?assessmentId=…  -> clears it (the class was saved, or started over)
 *
 * Writes are conditional on the revision the device last saw, so two devices
 * cannot silently overwrite each other; the client merges on a 409.
 *
 * A device that has seen a scan (baseRevision above 0) is refused when there is
 * no scan any more: it was saved or started over, and a save still on its way
 * must not bring it back. The answer is a 409 with no state.
 */

const NO_STORE = { "Cache-Control": "private, no-store" };
/** A class set's session is tens of KB; this only stops something absurd. */
const MAX_STATE_BYTES = 1_000_000;

const putInput = z.object({
  assessmentId: z.string().min(1).max(200),
  state: z.record(z.string(), z.unknown()),
  baseRevision: z.number().int().min(0),
  scan: z.string().min(1).max(64).optional(),
});

/** Which scan a row is: named when it is first saved, kept through every save,
 * and sent back with each answer. A clear names the scan it is for, so one that
 * arrives late cannot delete the scan started after it. Kept in the state (a
 * key the app's own reading of a scan ignores); a row from before 22 Dec 2026
 * has none. */
const scanOf = (state: unknown) => {
  const id = (state as { scan?: unknown } | null)?.scan;
  return typeof id === "string" ? id : null;
};
const answer = (row: { state: unknown; revision: number } | null, status = 200) =>
  Response.json(
    row ? { state: row.state, revision: row.revision, scan: scanOf(row.state) } : { state: null, revision: 0, scan: null },
    { status, headers: NO_STORE },
  );

/** A new scan's first revision: seconds since 2026, so it is always higher
 * than any revision of the scan before it. Counting from 1 again, a device
 * still holding the old scan could match the new one's number by chance: its
 * save replaced the new scan, or it never noticed there was one. */
const firstRevision = () => Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 1000);

function unavailable() {
  // The single-node deployment has no account storage: the client keeps its
  // local draft, exactly as before this existed.
  return Response.json({ error: "Not available on this host." }, { status: 503, headers: NO_STORE });
}

function assessmentParam(request: Request) {
  const id = new URL(request.url).searchParams.get("assessmentId") ?? "";
  if (!id || id.length > 200) throw new HttpError(400, "Choose an assessment first.");
  return id;
}

async function current(teacher: string, assessmentId: string) {
  const { data, error } = await createServiceClient()
    .from("class_scan_sessions")
    .select("state, revision, expires_at")
    .eq("teacher_id", teacher)
    .eq("assessment_id", assessmentId)
    .maybeSingle();
  if (error) throw new HttpError(500, "Couldn’t load the scan in progress.", error.message);
  if (!data) return null;
  // Expired rows are treated as gone; the next write replaces them and the
  // nightly purge deletes any nobody comes back for.
  if (new Date(data.expires_at as string).getTime() < Date.now()) return null;
  return { state: data.state as unknown, revision: data.revision as number, expiresAt: data.expires_at as string };
}

export async function GET(request: Request) {
  try {
    if (!hasSupabaseConfig()) return unavailable();
    // A read, so a "view as" session may see it, like the rest of the workspace.
    const teacher = await owningTeacherId();
    const row = await current(teacher, assessmentParam(request));
    return answer(row);
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    guardOrigin(request);
    if (!hasSupabaseConfig()) return unavailable();
    const teacher = await writingTeacherId();
    const body = await request.text();
    if (body.length > MAX_STATE_BYTES)
      throw new HttpError(413, "This scan is too large to save to your account.");
    const input = putInput.safeParse(JSON.parse(body || "{}"));
    if (!input.success) throw new HttpError(400, "Couldn’t read the scan to save.");
    const { assessmentId, state: sent, baseRevision } = input.data;
    const svc = createServiceClient();
    const existing = await current(teacher, assessmentId);
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const scan = (existing && scanOf(existing.state)) ?? input.data.scan ?? (existing ? null : crypto.randomUUID());
    const state: Record<string, unknown> = { ...sent };
    delete state.scan;
    if (scan) state.scan = scan;

    if (!existing) {
      if (baseRevision > 0) return answer(null, 409);
      // Nothing live: write fresh, once any expired row is out of the way.
      const old = await svc
        .from("class_scan_sessions")
        .delete()
        .eq("teacher_id", teacher)
        .eq("assessment_id", assessmentId)
        .lt("expires_at", new Date().toISOString());
      if (old.error) throw new HttpError(500, "Couldn’t save the scan in progress.", old.error.message);
      const { data, error } = await svc
        .from("class_scan_sessions")
        .insert({
          teacher_id: teacher,
          assessment_id: assessmentId,
          state,
          revision: firstRevision(),
          updated_at: new Date().toISOString(),
          expires_at: expires,
        })
        .select("revision")
        .single();
      // The other device's first save got there in between.
      if (error?.code === "23505") {
        return answer(await current(teacher, assessmentId), 409);
      }
      if (error) throw new HttpError(500, "Couldn’t save the scan in progress.", error.message);
      return Response.json({ revision: data.revision, scan }, { headers: NO_STORE });
    }

    if (existing.revision !== baseRevision) return answer(existing, 409);
    // A save that changes only the failed-page counts keeps the scan's expiry
    // (review of #194): a count from a device never opened again must not
    // keep the scan -- and the block on grading -- alive for ever.
    const keepExpiry = onlyFailedChanged(existing.state, state);

    // Conditional on the revision still being the one this device saw: if the
    // other device saved in between, nothing is updated and it is a conflict.
    const { data, error } = await svc
      .from("class_scan_sessions")
      .update({
        state,
        revision: baseRevision + 1,
        updated_at: new Date().toISOString(),
        expires_at: keepExpiry ? existing.expiresAt : expires,
      })
      .eq("teacher_id", teacher)
      .eq("assessment_id", assessmentId)
      .eq("revision", baseRevision)
      .select("revision");
    if (error) throw new HttpError(500, "Couldn’t save the scan in progress.", error.message);
    if (!data?.length) {
      return answer(await current(teacher, assessmentId), 409);
    }
    return Response.json({ revision: data[0].revision, scan }, { headers: NO_STORE });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    guardOrigin(request);
    if (!hasSupabaseConfig()) return unavailable();
    const teacher = await writingTeacherId();
    const svc = createServiceClient();
    const assessmentId = assessmentParam(request);
    // `pages`: the pages the device had on screen when the teacher saved or
    // started over. Only those go. The clear can arrive long after the tap, and
    // the other device may have scanned more since. `scan`: which scan it was;
    // another one is left alone, even where it holds the same files again.
    // Without them (a test being deleted, an older tab): whatever is there.
    const query = new URL(request.url).searchParams;
    const scan = query.get("scan");
    const pages = query.get("pages");
    if (pages === null) {
      const { error } = await svc
        .from("class_scan_sessions")
        .delete()
        .eq("teacher_id", teacher)
        .eq("assessment_id", assessmentId);
      if (error) throw new HttpError(500, "Couldn’t clear the scan in progress.", error.message);
    } else {
      const seen = new Set(pages.split(",").filter(Boolean));
      for (let attempt = 0; ; attempt++) {
        const row = await current(teacher, assessmentId);
        const its = row && scanOf(row.state);
        if (!row || (its && scan && its !== scan)) break;
        const rest = withoutSeen(row.state, seen);
        const table = svc.from("class_scan_sessions");
        const { data, error } = await (rest
          ? table.update({
              // A new scan: a second copy of this clear is not for it.
              state: { ...rest, scan: crypto.randomUUID() },
              revision: Math.max(firstRevision(), row.revision + 1),
              updated_at: new Date().toISOString(),
            })
          : table.delete()
        )
          .eq("teacher_id", teacher)
          .eq("assessment_id", assessmentId)
          // Only the scan that was just looked at.
          .eq("revision", row.revision)
          .select("revision");
        if (error) throw new HttpError(500, "Couldn’t clear the scan in progress.", error.message);
        if (data?.length) break;
        if (attempt === 4) throw new HttpError(500, "Couldn’t clear the scan in progress. Try again.");
      }
    }
    // Tidy this teacher's expired rows while we are here.
    await svc
      .from("class_scan_sessions")
      .delete()
      .eq("teacher_id", teacher)
      .lt("expires_at", new Date().toISOString());
    return Response.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    return apiError(error);
  }
}
