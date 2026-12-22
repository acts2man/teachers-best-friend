import { readJson } from "@/lib/utils";
import { announceScanComplete } from "@/lib/quota-client";

// Background analyses are polled until they finish. A slow reasoning model on a
// large document can take a few minutes, so allow generous headroom before
// giving up; the teacher's uploads are saved regardless.
const POLL_DEADLINE_MS = 13 * 60 * 1000;

/**
 * How many polls in a row may fail before the wait gives up.
 *
 * A poll only asks whether a job that is already running -- and already paid
 * for -- has finished. One poll failing says nothing about the job: a school
 * wifi blip, a phone waking from sleep, or the host answering one request with
 * its own gateway page instead of ours. Before this, any one of those ended the
 * wait at once, and a class set's grading stopped mid-run on a single bad
 * request out of the hundred or so a run makes. Eight in a row, with the waits
 * between polls growing to 5 s, is about half a minute of the server being
 * unreachable before the teacher is told.
 */
export const POLL_FAILURES_TOLERATED = 8;

/**
 * The analyze endpoint answers with a different shape for every mode --
 * questions, responses, groups, pages, standards -- and each caller narrows it
 * to the one it asked for. Naming that here keeps the escape hatch in a single
 * documented place instead of a disable comment on every signature.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnalyzeResult = any;

/** A failed analysis, with what kind of failure it was, so a caller can tell
 * a passing fault (worth one more try) from a refusal (never). */
export class AnalyzeError extends Error {
  constructor(
    message: string,
    /** The HTTP status, or "job-failed" / "deadline" for a background job. */
    public reason: number | "job-failed" | "deadline",
  ) {
    super(message);
  }
}

/**
 * Whether trying again could help (#125 follow-up review): a network failure or
 * a server error other than 503. Never a refusal -- a 4xx, including the
 * teacher's daily cap (429); never 503, which is also the platform's spending
 * cap; never the 13-minute poll deadline, which would only start a duplicate of
 * a job that may still finish; and never "job-failed" (review of #216): the
 * background job has already run and failed, so resuming it only polls a failure
 * again -- the work must start afresh, not be retried in place.
 */
export function isRetryableAnalyzeError(e: unknown): boolean {
  if (e instanceof AnalyzeError) {
    if (e.reason === "job-failed") return false;
    if (e.reason === "deadline") return false;
    return e.reason >= 500 && e.reason !== 503;
  }
  // fetch rejects with a TypeError when the network fails.
  return e instanceof TypeError;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs an analysis request against /api/analyze. When the server answers
 * synchronously the result comes straight back; when it starts a background
 * job the server returns a scan id and this polls /api/analyze/{id} until the
 * analysis completes. Resolves to the same `{ result }` shape either way, and
 * throws a teacher-facing Error on failure or timeout.
 */
/**
 * `onScanId` hands back the id of a background job as soon as the server
 * issues one, before the wait begins. A caller that records it can pick the
 * same job up later instead of starting a new one: the work is already running
 * on the provider's side, and the teacher has already been charged for it.
 */
export async function analyzeRequest(
  body: unknown,
  opts?: { onScanId?: (scanId: string) => void },
): Promise<AnalyzeResult> {
  const r = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await readJsonOrGatewayError(r);
  if (!r.ok) {
    // A refused scan still moves the meter's meaning (402 = out of scans), so
    // let the UI re-read it rather than showing a stale "you have N left".
    announceScanComplete();
    throw new AnalyzeError(d.error, r.status);
  }
  if (!d.scanId) {
    announceScanComplete();
    return d;
  }
  opts?.onScanId?.(d.scanId);
  // The credits are held from this moment, so the meter moves now, and again
  // when the work lands or is given back.
  announceScanComplete();
  try {
    return await pollScan(d.scanId);
  } finally {
    announceScanComplete();
  }
}

/**
 * Picks a background analysis back up.
 *
 * The phone that started a scan is what finishes it: polling is where the
 * result is validated and written. A teacher who taps "done" on a class set and
 * locks their phone -- which is the workflow they asked for, scan now and grade
 * later at a desk -- would otherwise come back to a job still running and
 * grades that never landed. Resuming costs nothing: the model call already
 * happened and was already billed.
 */
export async function resumeScan(scanId: string): Promise<AnalyzeResult> {
  try {
    return await pollScan(scanId);
  } finally {
    announceScanComplete();
  }
}

/**
 * Reads our JSON reply. When the host answers with its own page instead (a
 * gateway timeout or a function crash renders HTML, not JSON), the failure
 * carries the HTTP status as an AnalyzeError, so a caller can tell a passing
 * server fault (worth trying again) from a refusal -- a plain Error, which is
 * what readJson throws, is never retried (isRetryableAnalyzeError).
 */
async function readJsonOrGatewayError(r: Response) {
  try {
    return await readJson(r);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // A refusal keeps its own status (an HTML 429 or 413 page is still a
    // refusal, never retried); only an answer that claimed success, or none,
    // but could not be read is counted as a gateway fault.
    throw new AnalyzeError(message, r.status >= 400 ? r.status : 502);
  }
}

/**
 * A server fault that a later poll may not see again: a 5xx other than 503.
 * 503 is how the server says the AI account is out of credit or not set up
 * (aiHttpError), which half a minute will not change, so it ends the wait at
 * once, as isRetryableAnalyzeError never retries it either.
 */
function passingServerFault(e: unknown) {
  return (
    e instanceof AnalyzeError &&
    typeof e.reason === "number" &&
    e.reason >= 500 &&
    e.reason !== 503
  );
}

/** Seams for tests; the app always uses the defaults. */
export type PollOptions = {
  fetchImpl?: typeof fetch;
  wait?: (ms: number) => Promise<unknown>;
  now?: () => number;
};

/**
 * Waits for a background job, polling /api/analyze/{id}.
 *
 * A passing failure of the poll itself -- no connection, a host gateway page,
 * a 5xx other than 503 -- is not the job failing, so the wait carries on, up to
 * POLL_FAILURES_TOLERATED polls in a row. Only then is the last failure thrown,
 * still retryable, so a caller that resumes by scan id can pick the same job
 * up. A refusal (a 4xx: not signed in, not this teacher's scan) and a job the
 * server reports as failed end the wait at once, as before.
 */
export async function pollScan(
  scanId: string,
  { fetchImpl = fetch, wait = sleep, now = Date.now }: PollOptions = {},
): Promise<AnalyzeResult> {
  const deadline = now() + POLL_DEADLINE_MS;
  let delay = 1500;
  let failures = 0;
  while (now() < deadline) {
    await wait(delay);
    delay = Math.min(Math.round(delay * 1.3), 5000);
    // Only the request itself failing counts as "no connection": a TypeError
    // thrown by our own handling of a reply is a bug, and is not retried.
    let r: Response;
    try {
      r = await fetchImpl("/api/analyze/" + encodeURIComponent(scanId), {
        cache: "no-store",
      });
    } catch (e) {
      if (!(e instanceof TypeError) || ++failures >= POLL_FAILURES_TOLERATED) throw e;
      continue;
    }
    let d;
    try {
      d = await readJsonOrGatewayError(r);
      if (!r.ok) throw new AnalyzeError(d?.error, r.status);
    } catch (e) {
      if (!passingServerFault(e) || ++failures >= POLL_FAILURES_TOLERATED) throw e;
      continue;
    }
    failures = 0;
    if (d.status === "complete") return { result: d.result };
    if (d.status === "failed")
      throw new AnalyzeError(
        d.error ||
          "The analysis couldn’t be completed. Your documents are saved.",
        "job-failed",
      );
  }
  throw new AnalyzeError(
    "The analysis is taking longer than expected. Your uploads are saved — please check back shortly.",
    "deadline",
  );
}
