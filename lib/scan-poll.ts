/**
 * What GET /api/analyze/[scanId] answers from the stored scan row alone,
 * before it asks the provider anything.
 *
 * Kept apart from the route so the rule can be tested without a database.
 *
 * The case this exists for: `purge_scan_payloads` clears `result` (and `error`)
 * on every scan older than 48 hours. A class scan banks the id of the batch it
 * was waiting on, and the scan in progress lives for 7 days, so a teacher who
 * scans on Friday and grades on Monday resumes a job whose row says
 * `complete` with no result. The route used to answer "analyzing" for that row,
 * and the browser polled it for the full 13-minute deadline before giving up
 * and sending the batch again: a spinner for 13 minutes with nothing wrong. A
 * `complete` row with no result is now answered as failed, at once, with a
 * sentence that says what happened.
 */

export type StoredScan = {
  status: string | null;
  result: unknown;
  error: string | null;
  provider_response_id: string | null;
  /** When the job settled; tells a cleared result from one never stored. */
  completed_at?: string | null;
};

export type PollReply =
  | { status: "complete"; result: unknown }
  | { status: "failed"; error: string }
  | { status: "analyzing" };

export const RESULT_CLEARED_MESSAGE =
  "This result is no longer stored (results are cleared 48 hours after they finish). Please run it again.";

/** `complete` with no result inside the 48 hours: the result write failed
 * (the route logs it) -- a row the purge has not reached yet. */
export const RESULT_NOT_STORED_MESSAGE =
  "This result couldn’t be kept after it finished. Please run it again.";

const CLEARED_AFTER_MS = 47 * 60 * 60 * 1000;

export const DEFAULT_FAILED_MESSAGE =
  "The analysis couldn’t be completed. Your documents are saved.";

/**
 * The reply the stored row settles on its own, or `null` when the provider
 * has to be asked (a background job still running).
 */
export function storedScanReply(scan: StoredScan, now = Date.now()): PollReply | null {
  if (scan.status === "complete") {
    if (scan.result) return { status: "complete", result: scan.result };
    const done = scan.completed_at ? Date.parse(scan.completed_at) : NaN;
    // No completion time, or one old enough for the purge: the 48-hour clear.
    const recent = Number.isFinite(done) && now - done < CLEARED_AFTER_MS;
    return { status: "failed", error: recent ? RESULT_NOT_STORED_MESSAGE : RESULT_CLEARED_MESSAGE };
  }
  if (scan.status === "failed")
    return { status: "failed", error: scan.error || DEFAULT_FAILED_MESSAGE };
  if (scan.status !== "analyzing" || !scan.provider_response_id)
    return { status: "analyzing" };
  return null;
}
