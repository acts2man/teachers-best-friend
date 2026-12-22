/**
 * One tab of this browser grades a test's scan at a time (SCAN-11).
 *
 * Two tabs are one device, so the "I am grading this" note a scan carries does
 * not tell them apart, and both sent the class to be graded. The browser's own
 * lock does, and lets go by itself when a tab closes or crashes. A browser
 * without it (none we support) grades as before: a repeat costs the teacher
 * nothing, since a page is charged once.
 */
const lockName = (assessmentId: string) => "tbf.grading." + assessmentId;
const locks = () => (typeof navigator === "undefined" ? undefined : navigator.locks);

/** Takes the lock and returns how to let go of it, or null when another tab has it. */
export function takeScanLock(assessmentId: string): Promise<(() => void) | null> {
  const manager = locks();
  if (!manager) return Promise.resolve(() => {});
  return new Promise((answer) => {
    manager
      .request(lockName(assessmentId), { ifAvailable: true }, (lock) => {
        if (!lock) return answer(null);
        return new Promise<void>((letGo) => answer(letGo));
      })
      .catch(() => answer(() => {}));
  });
}

/** Calls `free` once no other tab is grading this scan. Returns how to stop waiting. */
export function onScanLockFree(assessmentId: string, free: () => void): () => void {
  const stop = new AbortController();
  locks()
    ?.request(lockName(assessmentId), { signal: stop.signal }, () => free())
    .catch(() => {});
  return () => stop.abort();
}
