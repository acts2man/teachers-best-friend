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
 * again (lib/analyze-client.ts treats a 5xx other than 503 as passing), and
 * the next poll collects the same job from the provider and tries the write
 * once more.
 */

/** What a Supabase update resolves to, narrowed to what is read here. */
type WriteOutcome = { error: { message: string } | null };

export const RESULT_WRITE_ATTEMPTS = 3;

/** Shown to the teacher only if every poll in a row hits it. */
export const RESULT_NOT_SAVED_MESSAGE =
  "Grading finished, but the results couldn’t be saved. Please try again in a minute.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function storeScanResult(
  write: () => PromiseLike<WriteOutcome>,
  { attempts = RESULT_WRITE_ATTEMPTS, wait = sleep }: { attempts?: number; wait?: (ms: number) => Promise<unknown> } = {},
): Promise<{ ok: true } | { ok: false; message: string; attempts: number }> {
  let message = "";
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await wait(400 * i);
    try {
      const { error } = await write();
      if (!error) return { ok: true };
      message = error.message;
    } catch (e) {
      // A dropped connection rejects instead of returning an error; it is the
      // same passing failure, so it is tried again the same way.
      message = e instanceof Error ? e.message : String(e);
    }
  }
  return { ok: false, message, attempts };
}
