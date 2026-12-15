/**
 * Stores a finished analysis on its scan row, trying a passing failure again.
 *
 * Kept apart from the poll route (app/api/analyze/[scanId]/route.ts) so the
 * rule can be tested without a database.
 *
 * Why it matters: the poll route used to log a failed write of `scans.result`
 * and carry on -- charge the pages, flip the row to `complete`, and delete the
 * provider's copy. The tab that asked got its result, but the row was left
 * `complete` with nothing in it, so any later poll for the same job (a class
 * scan resumed after a reload, the other device, a second tab) found nothing,
 * and the only copy that could have been collected again was gone. Nobody was
 * told. Now a write that still fails after these tries stops the poll before
 * anything is charged or deleted: the poll answers 500, the browser polls
 * again (lib/analyze-client.ts treats a 5xx other than 503 as passing, since
 * PR #233), and the next poll collects the same job from the provider and
 * tries the write once more. If the browser gives up and nobody resumes, the
 * row stays `analyzing`: the reservation stops counting after 2 hours
 * (lib/page-ledger.ts) and the stuck-scan check flags it.
 */

/** What a Supabase update resolves to, narrowed to what is read here. */
type WriteOutcome = { error: { message: string; code?: string } | null };

/**
 * Postgres refused the value itself, which no retry changes: class 22 (data
 * exception, e.g. a \u0000 jsonb will not hold) and 54 (a size limit). For
 * these the route keeps the old way out -- the tab that asked gets its
 * result, and a later poll is told plainly it was not kept -- rather than
 * have the browser poll a job whose result can never be stored.
 */
export function wontFixItself(code: string | undefined) {
  return !!code && (code.startsWith("22") || code.startsWith("54"));
}

export const RESULT_WRITE_ATTEMPTS = 3;

/** Shown to the teacher only if every poll in a row hits it. */
export const RESULT_NOT_SAVED_MESSAGE =
  "Grading finished, but the results couldn’t be saved. Please try again in a minute.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function storeScanResult(
  write: () => PromiseLike<WriteOutcome>,
  { attempts = RESULT_WRITE_ATTEMPTS, wait = sleep }: { attempts?: number; wait?: (ms: number) => Promise<unknown> } = {},
): Promise<{ ok: true } | { ok: false; message: string; attempts: number; permanent: boolean }> {
  let message = "";
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await wait(400 * i);
    try {
      const { error } = await write();
      if (!error) return { ok: true };
      message = error.message;
      if (wontFixItself(error.code)) return { ok: false, message, attempts: i + 1, permanent: true };
    } catch (e) {
      // A dropped connection rejects instead of returning an error; it is the
      // same passing failure, so it is tried again the same way.
      message = e instanceof Error ? e.message : String(e);
    }
  }
  return { ok: false, message, attempts, permanent: false };
}
