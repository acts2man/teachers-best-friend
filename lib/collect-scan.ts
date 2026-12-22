import "server-only";
import { withoutNameSeen } from "@/lib/name-seen";
import { storedScanReply, type PollReply } from "@/lib/scan-poll";
import { withSeenFits } from "@/lib/answer-mixups";
import { RESULT_NOT_SAVED_MESSAGE, storeScanResult } from "@/lib/scan-result-store";
import { incompleteMessage, lessonPartIsFree } from "@/lib/lesson-billing";
import { buildStamp } from "@/lib/build-info";
import {
  HttpError,
  aiConfig,
  readWorkspace,
} from "@/lib/teacher-server";
import { catalogFor } from "@/lib/teacher-catalog";
import type { Standard, Workspace } from "@/lib/teacher-types";
import { createServiceClient } from "@/lib/supabase/service";
import { analyzeInput, finalizeAnalysis, parseModelOutput, responseText } from "@/lib/analyze-shared";
import {
  chargesForMode,
  confirmPages,
  generationKey,
  releasePages,
} from "@/lib/page-ledger";
import {
  aiHttpError,
  deleteBackgroundResponse,
  getBackgroundResponse,
  recordScanUsage,
  shareCatalog,
} from "@/lib/analyze-server";
import { logAiFailure, type AiFailureKind } from "@/lib/app-events-server";

/**
 * Collecting never charges. That is the whole reason it cannot double-charge.
 *
 * It replays scan.params, and a poll can be repeated any number of times -- by
 * a phone waking up, by two tabs, by a client retrying. If charging lived here
 * it would have to remember whether it had already run for this scan. Instead
 * the pages were paid for once, in POST /api/analyze, before the job started;
 * all this does is say whether that work was delivered (confirm, which
 * is idempotent) or not (release, which only ever gives back a reservation
 * that was never confirmed).
 */

// A stored background analysis reports one of these provider statuses. Anything
// other than "completed" that is terminal means the job will not produce usable
// output.
const TERMINAL_FAILURES = new Set(["failed", "cancelled", "canceled", "incomplete"]);

/**
 * Collects one background job for one teacher: asks the provider, stores the
 * result, settles the pages and deletes the provider's copy.
 *
 * Two callers, one path: the browser's poll (app/api/analyze/[scanId]) and the
 * background collector (app/api/scans/collect) that runs when no browser is
 * open. Safe to repeat and safe to run twice at once; see the charging note
 * above. `user` must already have been established by the caller.
 *
 * `background`: nobody is there to receive the result, so it is collected only
 * while the scan in progress still waits for it. A save or start-over landing
 * while the provider answers leaves the job as it was: not stored, not charged.
 * (One landing in the moment after that check, while the result is being
 * written, is still charged, as it is when a browser is collecting.)
 */
export async function collectScan(
  user: string,
  scanId: string,
  { background = false }: { background?: boolean } = {},
): Promise<PollReply> {
  const config = await aiConfig();
  const svc = createServiceClient();

  const { data: scan, error } = await svc
    .from("scans")
    .select(
      "id, status, error, provider_response_id, provider_model, params, result, completed_at",
    )
    .eq("id", scanId)
    .eq("teacher_id", user)
    .maybeSingle();
  if (error) {
    console.error("Reading scan failed", error.message);
    throw new HttpError(500, "Couldn't check the analysis. Please try again.");
  }
  if (!scan) throw new HttpError(404, "This analysis could not be found.");

  // A settled row answers for itself. A `complete` row whose result the
  // 48-hour purge cleared answers `failed` at once, not "analyzing" until the
  // browser's 13-minute deadline, so a class-scan resume sends the batch
  // again straight away (lib/scan-poll.ts).
  const stored = storedScanReply(scan);
  if (stored?.status === "complete") return { ...stored, result: await withKeptFits(svc, scanId, stored.result) };
  if (stored) return stored;

  const providerId = scan.provider_response_id as string;
  const model = (scan.provider_model as string) || "";

  // Parse the stored request so the result can be validated and reconciled
  // exactly as the synchronous path would have.
  const parsedParams = analyzeInput.safeParse(scan.params);
  if (!parsedParams.success) {
    // No params means no upload ids, so there is nothing to hand back by
    // name. The reservation ages out on its own after two hours and stops
    // counting against the teacher, which is the same outcome.
    await failScan(svc, scanId, config.key, providerId, model, false, "");
    throw new HttpError(500, "The analysis settings couldn’t be read.");
  }
  const p = parsedParams.data;
  const isLesson = p.mode === "lesson";

  // getBackgroundResponse already retries a transient refusal. Anything that
  // still escapes is converted here so a teacher gets the sentence that
  // matches the failure -- an account out of credit reads as an outage, not
  // as a problem with what they uploaded.
  let remote;
  try {
    remote = await getBackgroundResponse(providerId, config.key);
  } catch (e) {
    // The provider's copy is gone (404) or expired (410): with store:false it
    // is deleted automatically within about 10 minutes, so a
    // teacher who comes back much later finds nothing to collect. There is no
    // result and no endless spinner -- fail the scan with a clear message and
    // hand the pages (and their credit) back. The copy is already gone, so
    // record that too.
    const status = (e as { status?: number }).status;
    if (status === 404 || status === 410) {
      const message = "This took too long to collect — please run it again; you weren't charged.";
      // A parallel poll (another tab, a retry, a phone waking) may already have
      // delivered or failed this scan between our first read and now.
      // record_scan_usage has no status guard, so failing here would overwrite
      // a delivered 'complete' back to 'failed' and release pages that were
      // confirmed. Re-read and only fail a scan that is still analyzing; a scan
      // already settled was settled by that other poll, which also recorded the
      // provider copy as gone, so there is nothing left to do here.
      const { data: fresh } = await svc
        .from("scans")
        .select("status, result, error")
        .eq("id", scanId)
        .eq("teacher_id", user)
        .maybeSingle();
      if (!fresh || fresh.status !== "analyzing") {
        if (fresh?.status === "complete" && fresh.result)
          return { status: "complete", result: await withKeptFits(svc, scanId, fresh.result) };
        return { status: "failed", error: fresh?.error || message };
      }
      // Still `analyzing`, but the grading is on the row: an earlier poll
      // stored it and deleted the provider's copy, and only the write that
      // flips the row to complete failed (recordScanUsage logs and carries
      // on). Finished work is delivered, not thrown away as expired.
      if (fresh.result) {
        await recordScanUsage(svc, scanId, { ok: true, model, isLesson, usage: undefined, errorMessage: "" });
        const deliveredNothing = gaveNothing(p.mode, fresh.result as Record<string, unknown>);
        await settle(svc, user, p, scanId, !deliveredNothing);
        if (deliveredNothing) await svc.from("scans").update({ billable: false }).eq("id", scanId);
        return { status: "complete", result: await withKeptFits(svc, scanId, fresh.result) };
      }
      // Still analyzing: the provider copy is already gone (that is what the
      // 404/410 means), so skip the DELETE call recordProviderDeleted would
      // make and just record the usage failure, hand the pages back, and stamp
      // provider_deleted_at once.
      await recordScanUsage(svc, scanId, { ok: false, model, isLesson, usage: undefined, errorMessage: message });
      await settle(svc, user, p, scanId, false);
      await svc.from("scans").update({ provider_deleted_at: new Date().toISOString() }).eq("id", scanId);
      await logAiFailure({
        teacherId: user,
        mode: p.mode,
        kind: "timeout",
        model,
        assessmentId: p.assessmentId,
        scanId,
        message: "provider copy expired before collection",
        status,
      });
      return { status: "failed", error: message };
    }
    const failure = aiHttpError(e);
    await logAiFailure({
      teacherId: user,
      mode: p.mode,
      kind: failure.status === 504 ? "timeout" : "error",
      model,
      assessmentId: p.assessmentId,
      scanId,
      message: "poll failed: " + failure.message,
      status: failure.status,
    });
    throw failure;
  }
  const status = remote.status ?? "in_progress";

  if (status !== "completed") {
    if (!TERMINAL_FAILURES.has(status))
      return { status: "analyzing" };
    const userMessage =
      status === "incomplete"
        ? incompleteMessage(p.mode)
        : "The analysis couldn’t be completed. Your documents are saved.";
    // Persist the provider's own terminal reason (e.g. max_output_tokens,
    // content_filter) to scans.error so a failure can be diagnosed from the
    // table without re-running it.
    const reason = remote.incomplete_details?.reason;
    const storedMessage = `${status}${reason ? ": " + reason : ""} — ${userMessage}`;
    await failScan(
      svc,
      scanId,
      config.key,
      providerId,
      model,
      isLesson,
      storedMessage,
      remote.usage,
    );
    await logAiFailure({
      teacherId: user,
      mode: p.mode,
      kind: (status === "incomplete" ? "incomplete" : "error") as AiFailureKind,
      model,
      assessmentId: p.assessmentId,
      scanId,
      message: storedMessage,
      counts: { outputTokens: remote.usage?.output_tokens ?? 0 },
    });
    await settle(svc, user, p, scanId, false);
    return { status: "failed", error: userMessage };
  }

  const text = responseText(remote);
  if (!text) {
    const message =
      "The document couldn’t be analyzed reliably. Please review it manually.";
    await failScan(
      svc,
      scanId,
      config.key,
      providerId,
      model,
      isLesson,
      message,
      remote.usage,
    );
    await logAiFailure({
      teacherId: user,
      mode: p.mode,
      kind: ("empty") as AiFailureKind,
      model,
      assessmentId: p.assessmentId,
      scanId,
      message: message,
      counts: { outputTokens: remote.usage?.output_tokens ?? 0 },
    });
    await settle(svc, user, p, scanId, false);
    return { status: "failed", error: message };
  }

  const saved = await readWorkspace(user);
  if (!saved) throw new HttpError(400, "Open your classroom first.");
  const w = saved.data as Workspace;
  const catalog = catalogFor(w, p.grade, p.framework, p.subject);

  let output: Record<string, unknown>;
  try {
    output = finalizeAnalysis(p, parseModelOutput(text), w, catalog);
    if (p.mode === "catalog")
      await shareCatalog(svc, p, (output.standards ?? []) as Standard[]);
  } catch (e) {
    const message =
      e instanceof HttpError ? e.message : "The analysis needs manual review.";
    await failScan(
      svc,
      scanId,
      config.key,
      providerId,
      model,
      isLesson,
      message,
      remote.usage,
    );
    await logAiFailure({
      teacherId: user,
      mode: p.mode,
      kind: ("unparseable") as AiFailureKind,
      model,
      assessmentId: p.assessmentId,
      scanId,
      message: message,
      counts: { outputTokens: remote.usage?.output_tokens ?? 0 },
    });
    await settle(svc, user, p, scanId, false);
    return { status: "failed", error: message };
  }

  // The names read on the piles are never stored, and whoever reads the stored
  // result later has none to check with. So which students each could be is
  // kept, before the result, for as long as the scan in progress waits on this
  // job: without it the "answers may belong to another page" check would
  // silently not run after a closed browser or a lost reply.
  if (p.mode === "class_scan" && p.assessmentId) {
    const { data: wanted, error: fitsError } = await svc.rpc("keep_seen_fits", {
      p_teacher: user,
      p_assessment: p.assessmentId,
      p_scan: scanId,
      p_fits: seenFitsByGroup(output, w, p.assessmentId),
    });
    if (background) {
      if (fitsError) throw new HttpError(500, RESULT_NOT_SAVED_MESSAGE, fitsError.message);
      if (!wanted) return { status: "analyzing" };
    } else if (fitsError) {
      // This browser has the names in the reply it is about to get.
      console.error("Keeping seen fits failed", fitsError.message);
    }
  }

  // Write the result before recording usage: record_scan_usage flips the row
  // to "complete", and a concurrent poll must not see that status with no
  // result attached.
  const resultWrite = await storeScanResult(() =>
    svc
      .from("scans")
      // Stamped with the build that actually ran finalizeAnalysis, which is
      // the code every "it should already be fixed" question turns on.
      // Kept without the names read on the piles: those reach only this reply
      // (lib/name-seen.ts withoutNameSeen, review of #203).
      .update({ result: withoutNameSeen(output), build_ref_finish: buildStamp() })
      .eq("id", scanId)
      // An account deleted meanwhile keeps its scan rows, without a teacher
      // and without their contents: never write the work back onto one.
      .eq("teacher_id", user),
  );
  if (!resultWrite.ok && resultWrite.permanent) {
    // Postgres refused the value itself; trying again cannot help. Deliver
    // to this tab as before -- the teacher has the grades in front of them --
    // and log it. A later poll of this job is told the result was not kept
    // (storedScanReply, lib/scan-poll.ts).
    console.error("Storing scan result refused", resultWrite.message);
    await logAiFailure({
      teacherId: user,
      mode: p.mode,
      kind: "error",
      model,
      assessmentId: p.assessmentId,
      scanId,
      message: "result refused by database: " + resultWrite.message.slice(0, 200),
      counts: { attempts: resultWrite.attempts },
    });
  } else if (!resultWrite.ok) {
    // Stop before anything is charged, flipped to complete or deleted at the
    // provider: the row stays `analyzing`, so the browser's next poll (a 500
    // is retried, lib/analyze-client.ts) collects this same job again and
    // tries the write once more. A later poll after the provider's copy has
    // expired takes the 404 branch above, which hands the pages back. Before, this
    // was a console line and the row went `complete` with no result
    // (lib/scan-result-store.ts).
    console.error("Storing scan result failed", resultWrite.message);
    await logAiFailure({
      teacherId: user,
      mode: p.mode,
      kind: "error",
      model,
      assessmentId: p.assessmentId,
      scanId,
      message: "result not stored: " + resultWrite.message.slice(0, 200),
      counts: { attempts: resultWrite.attempts },
    });
    throw new HttpError(500, RESULT_NOT_SAVED_MESSAGE);
  }
  await recordScanUsage(svc, scanId, {
    ok: true,
    model,
    isLesson,
    usage: remote.usage,
    errorMessage: "",
  });
  // An assignment read that found no questions delivered nothing the teacher
  // can use, so it is not charged: hand the pages back rather than confirm
  // them, and mark the scan non-billable so the pages-charged invariant --
  // every billable, complete, charging-mode scan has an attributable charge
  // -- stays true. The result is still returned so the client can keep the
  // upload and say what to check.
  const deliveredNothing = gaveNothing(p.mode, output);
  await settle(svc, user, p, scanId, !deliveredNothing);
  if (deliveredNothing)
    await svc.from("scans").update({ billable: false }).eq("id", scanId);
  await recordProviderDeleted(svc, scanId, providerId, config.key);

  return { status: "complete", result: output };
}

type Groups = { group: number; seenFits?: string[] }[];

/** Group number -> which students in the test's classes its name could be. */
function seenFitsByGroup(output: Record<string, unknown>, w: Workspace, assessmentId: string | undefined) {
  const test = w.assessments.find((a) => a.id === assessmentId);
  const classes = new Set([test?.classId, ...(test?.classIds ?? [])]);
  const students = w.students.filter((s) => classes.has(s.classId));
  const groups = (withSeenFits(output, students).groups ?? []) as Groups;
  return Object.fromEntries(groups.flatMap((g) => (g.seenFits ? [[String(g.group), g.seenFits]] : [])));
}

/** A stored result with which students its names could be put back. */
async function withKeptFits(svc: ReturnType<typeof createServiceClient>, scanId: string, result: unknown) {
  const groups = (result as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(groups)) return result;
  const { data, error } = await svc
    .from("scan_seen_fits")
    .select("fits")
    .eq("scan_id", scanId)
    .limit(1);
  // The poll is asked again rather than answered without the check.
  if (error) throw new HttpError(500, "Couldn't check the analysis. Please try again.", error.message);
  const fits = data?.[0]?.fits as Record<string, string[]> | undefined;
  if (!fits) return result;
  return {
    ...(result as object),
    groups: (groups as Groups).map((g) => (fits[String(g.group)] ? { ...g, seenFits: fits[String(g.group)] } : g)),
  };
}

/** An assignment read that found no questions: not charged. */
function gaveNothing(mode: string, output: Record<string, unknown>) {
  return mode === "assignment" && Array.isArray(output.questions) && output.questions.length === 0;
}

/**
 * Deletes the provider's copy of this job and records when (provider_deleted_at)
 * so the one-time backfill and its confirm SQL can prove nothing is left. A
 * delete that fails every retry leaves the stamp null; the backfill picks it up.
 * Never throws.
 */
async function recordProviderDeleted(
  svc: ReturnType<typeof createServiceClient>,
  scanId: string,
  providerId: string,
  key: string,
) {
  try {
    const outcome = await deleteBackgroundResponse(providerId, key);
    if (outcome === "failed") return;
    const { error } = await svc.from("scans").update({ provider_deleted_at: new Date().toISOString() }).eq("id", scanId);
    if (error) console.error("Recording provider deletion failed", error.message);
  } catch (error) {
    console.error("Recording provider deletion failed", error instanceof Error ? error.name : "unknown");
  }
}

async function failScan(
  svc: ReturnType<typeof createServiceClient>,
  scanId: string,
  key: string,
  providerId: string,
  model: string,
  isLesson: boolean,
  message: string,
  usage?: Parameters<typeof recordScanUsage>[2]["usage"],
) {
  await recordScanUsage(svc, scanId, {
    ok: false,
    model,
    isLesson,
    usage,
    errorMessage: message,
  });
  await recordProviderDeleted(svc, scanId, providerId, key);
}

/**
 * Confirms or releases the pages this scan reserved.
 *
 * Both calls are safe to repeat: confirm only touches reservations that are
 * not confirmed yet, and release only touches reservations that were never
 * confirmed. A page that graded successfully in an earlier batch is not handed
 * back because a later one failed.
 */
async function settle(
  svc: ReturnType<typeof createServiceClient>,
  teacher: string,
  p: ReturnType<typeof analyzeInput.parse>,
  scanId: string,
  ok: boolean,
) {
  if (!chargesForMode(p.mode) || lessonPartIsFree(p)) return;
  const genKey = p.uploadIds.length === 0 ? generationKey(scanId) : null;
  if (ok) await confirmPages(svc, teacher, p.uploadIds, genKey);
  else await releasePages(svc, teacher, p.uploadIds, genKey);
}
