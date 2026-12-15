/**
 * What the class-scan panel tells the teacher when the scan in progress does
 * not reach their account, and whether the hook should try the same save again
 * on its own.
 *
 * Before this, `useScanSession`'s save returned on any refusal (a 413 for a
 * scan too large, a 500, a sign-in that expired) and on a dropped connection,
 * and said nothing. A failed save was also never retried unless something else
 * changed, so the last change before the teacher put the phone down -- often
 * "Finished" -- could stay on the phone while the computer showed an older
 * scan, or none. The phone-then-computer workflow is the one the pilot asked
 * for (Michael, 7 Oct), so a save that does not land is said out loud.
 */

export type SyncFailure =
  | { kind: "refused"; status: number; message?: string }
  | { kind: "network" }
  | { kind: "conflict" };

export type SyncProblem = {
  /** One plain sentence or two for the panel. */
  message: string;
  /** Whether the hook should resend the same scan on its next check. */
  retry: boolean;
};

const STILL_HERE = "It’s still safe on this device.";

export const NOT_REACHING_ACCOUNT =
  "This scan isn’t reaching your account yet, so your other device can’t see the latest pages. " +
  STILL_HERE +
  " We’ll keep trying.";

export function syncProblem(f: SyncFailure): SyncProblem {
  if (f.kind === "refused") {
    // Too large, or a body the server could not read: sending the same scan
    // again gets the same answer, so wait for the next change instead.
    if (f.status === 413)
      return {
        message:
          (f.message || "This scan is too large to save to your account.") +
          " " +
          STILL_HERE +
          " Finish it here; your other device won’t see it.",
        retry: false,
      };
    if (f.status === 401)
      return {
        message:
          "You’ve been signed out, so this scan isn’t reaching your account. " +
          STILL_HERE +
          " Sign in again in another tab, then come back here.",
        retry: true,
      };
    if (f.status >= 400 && f.status < 500 && f.status !== 408 && f.status !== 429)
      return { message: NOT_REACHING_ACCOUNT.replace(" We’ll keep trying.", ""), retry: false };
  }
  return { message: NOT_REACHING_ACCOUNT, retry: true };
}
