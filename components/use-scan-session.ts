"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  mergeSessions,
  parseSession,
  releaseGrading,
  scanPollMs,
  sessionFingerprint,
  type ScanSession,
} from "@/lib/scan-session";
import { syncProblem, type SyncFailure } from "@/lib/scan-sync-notice";
/** How long after the last change a save waits, so a burst of edits is one save. */
const SAVE_DELAY_MS = 800;

/** This browser's id, so a device can tell its own grading lock from another's. */
/** This tab's id, kept across its reloads (sessionStorage) and different in
 * every other tab: the failed-page count is kept per tab, so two tabs on one
 * device never overwrite each other's (review of #194). */
export function tabId(): string {
  try {
    const key = "tbf.tab";
    const found = sessionStorage.getItem(key);
    if (found) return found;
    const made = crypto.randomUUID();
    sessionStorage.setItem(key, made);
    return made;
  } catch {
    return "tab-" + Math.random().toString(36).slice(2);
  }
}

export function deviceId(): string {
  try {
    const key = "tbf.device";
    const found = localStorage.getItem(key);
    if (found) return found;
    const made = crypto.randomUUID();
    localStorage.setItem(key, made);
    return made;
  } catch {
    return "device-" + Math.random().toString(36).slice(2);
  }
}

type Remote = { state: unknown; revision: number };

/**
 * Whether this device's copy of the scan has ever been on the account. If it
 * has, and the account now has nothing, the other device finished (or started
 * over) -- so this device clears its copy instead of putting a finished scan
 * back. If it never has, it is a scan started offline, and it goes up.
 */
const syncedKey = (assessmentId: string) => "tbf.scan-synced." + assessmentId;
function markSynced(assessmentId: string, on: boolean) {
  try {
    if (on) localStorage.setItem(syncedKey(assessmentId), "1");
    else localStorage.removeItem(syncedKey(assessmentId));
  } catch {
    // Storage refused: worst case an offline scan is offered again.
  }
}
function wasSynced(assessmentId: string) {
  try {
    return localStorage.getItem(syncedKey(assessmentId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Keeps a class scan in step with the teacher's account, so a scan started on
 * the phone shows on the computer and the other way round (lib/scan-session.ts,
 * /api/scans/session).
 *
 * `session` is what this device has now. Every change is saved shortly after it
 * happens; the server's copy is checked when the panel opens, when the tab
 * comes back into view, and every 15 seconds while it is open. A newer copy
 * from the other device is handed to `apply`. If both devices changed the scan
 * since they last agreed, the two are merged (no page is ever dropped) and the
 * merge is saved.
 *
 * `paused` holds off applying the other device's changes while this device is
 * in the middle of something (uploading, grading, saving) -- this device is the
 * one writing then. Without account storage (a host with no Supabase) it does
 * nothing and the local draft carries on as before.
 */
export function useScanSession({
  assessmentId,
  device,
  failedKey,
  session,
  apply,
  paused,
}: {
  assessmentId: string;
  /** This browser's id, so it can release only its own grading note. */
  device: string;
  /** The key this tab's failed-page count is kept under (device + tab):
   * merges keep this one as this tab knows it. Defaults to the device. */
  failedKey?: string;
  session: ScanSession | null;
  apply: (next: ScanSession | null) => void;
  paused: boolean;
}) {
  const [available, setAvailable] = useState(true);
  // Whether the first pull from the account has come back yet, exposed to the
  // caller so it can wait for the session before acting on it (the class-set
  // camera must not open over a saved matching screen that hasn't loaded).
  const [loadedState, setLoadedState] = useState(false);
  // A real error reaching the account (500, 401, ...) -- NOT the 503 "no account
  // storage" case, which `available` already covers. Exposed so a tap that was
  // waiting on the session is decided rather than left hanging: the caller can
  // tell the teacher the saved work could not be reached instead of a silent
  // dead button (review of #222, blocker 2).
  const [errorState, setErrorState] = useState(false);
  // What this device was last told by, or last told, the server.
  const revision = useRef(0);
  const agreed = useRef<string | null>(null);
  const loaded = useRef(false);
  const latest = useRef(session);
  const applyRef = useRef(apply);
  const pausedRef = useRef(paused);
  useEffect(() => {
    latest.current = session;
    applyRef.current = apply;
    pausedRef.current = paused;
  });
  const saving = useRef(false);
  // Counts this device's own writes, when each starts and when it lands. A read
  // that was asked for before one and answered after it describes an account
  // that no longer exists, and `pull` drops it.
  const writes = useRef(0);
  // A save that did not land, said out loud (lib/scan-sync-notice.ts), and
  // whether the next check should send the same scan again. Cleared by the
  // next save that lands.
  const [saveProblem, setSaveProblem] = useState("");
  const retrySave = useRef(false);
  // Conflict rounds (two 409s each) since a save last landed.
  const conflicts = useRef(0);
  const failed = useCallback((f: SyncFailure) => {
    const p = syncProblem(f);
    retrySave.current = p.retry;
    // Two 409s in a row is both devices saving at once: the merge was just
    // applied and goes up on the next check. Not worth a red line unless the
    // retry loses the race too (independent review).
    if (f.kind === "conflict" && ++conflicts.current < 2) return;
    // Offline already has its own line on the panel.
    if (f.kind === "network" && typeof navigator !== "undefined" && navigator.onLine === false) return;
    setSaveProblem(p.message);
  }, []);
  // Shown as a one-line note when the other device's work appears here.
  const [notice, setNotice] = useState("");

  const url = "/api/scans/session?assessmentId=" + encodeURIComponent(assessmentId);

  const put = useCallback(
    async (first: ScanSession): Promise<void> => {
      saving.current = true;
      writes.current++;
      let state = first;
      try {
        // Two tries: the second is the merge after a conflict.
        for (let attempt = 0; attempt < 2; attempt++) {
          const r = await fetch("/api/scans/session", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ assessmentId, state, baseRevision: revision.current }),
          });
          if (r.status === 503) {
            void r.text().catch(() => {});
            return setAvailable(false);
          }
          if (r.status === 409) {
            // The other device saved first. Keep both sides' work and try again.
            const remote = (await r.json()) as Remote;
            revision.current = remote.revision;
            const theirs = parseSession(remote.state);
            agreed.current = theirs ? sessionFingerprint(theirs) : null;
            state = theirs ? mergeSessions(theirs, state, failedKey ?? device) : state;
            applyRef.current(state);
            continue;
          }
          if (!r.ok) {
            let message: string | undefined;
            try {
              message = ((await r.json()) as { error?: string }).error;
            } catch {
              // A proxy's error page: the status says enough.
            }
            return failed({ kind: "refused", status: r.status, message });
          }
          const d = (await r.json()) as { revision: number };
          revision.current = d.revision;
          agreed.current = sessionFingerprint(state);
          markSynced(assessmentId, true);
          retrySave.current = false;
          conflicts.current = 0;
          setSaveProblem("");
          return;
        }
        // Two conflicts in a row: the other device keeps saving. Merged here;
        // the next check sends it again.
        failed({ kind: "conflict" });
      } catch {
        // Offline or a blip: the local draft still has it, and the next check
        // sends it again (retrySave), not only the next change.
        failed({ kind: "network" });
      } finally {
        saving.current = false;
        writes.current++;
      }
    },
    [assessmentId, device, failedKey, failed],
  );

  const pull = useCallback(async () => {
    if (saving.current) return;
    const asked = writes.current;
    // Settle the loaded flag and flag the error on EVERY way the account can
    // fail to answer -- the fetch throwing (offline), a non-ok status
    // (500/401/...), or a body that is not the JSON we expect (a proxy error
    // page, a truncated reply). Before, a thrown fetch or a malformed body set
    // neither flag, so the panel sat in "loading" forever and a "+ Add student
    // work" tap could never resolve. Now the load state is always settled so
    // the header falls back to navigating, and `error` is set so a caller can
    // tell a genuine failure from an empty account. `loaded.current` is left
    // false on failure, so the first SUCCESSFUL pull still runs its
    // offline-upload path. The next poll retries and clears the error on
    // success (review of #222).
    let r: Response;
    try {
      // NOT given a deadline, deliberately. A read that never answers does
      // leave the panel in "loading" -- but a deadline aborts a slow-but-REAL
      // read too, and the abort lands in the catch below, which settles
      // `loaded`. That makes `cameraControlState` report "ready" while the
      // session has not in fact reported back, so the header opens the shutter
      // over a saved matching screen the teacher cannot see, and nothing is
      // ever written to the account. Measured: with a 16s read, main renders
      // the matching screen and saves; a 15s deadline renders nothing, saves
      // nothing, and opens the camera. The hang is the lesser harm, and fixing
      // it properly means an errored session must NAVIGATE rather than report
      // ready -- which is a change to the camera gate, not to this fetch.
      r = await fetch(url, { cache: "no-store" });
    } catch {
      setLoadedState(true);
      setErrorState(true);
      return;
    }
    // An answer nobody reads, sent with no-store, keeps its connection open for
    // as long as the page is (Chromium, 22 Dec 2026).
    if (!r.ok) void r.text().catch(() => {});
    if (r.status === 503) return setAvailable(false);
    if (!r.ok) {
      setLoadedState(true);
      setErrorState(true);
      return;
    }
    let remote: Remote;
    try {
      remote = (await r.json()) as Remote;
    } catch {
      setLoadedState(true);
      setErrorState(true);
      return;
    }
    try {
      setErrorState(false);
      // Out of date (see `writes`): taken at its word, "nothing here" from before
      // our first save wiped the pages off the screen, and the scan from before
      // a "Start over" came back. The next check asks again, and
      // counts as the first look if this one would have been.
      if (writes.current !== asked) return;
      const first = !loaded.current;
      loaded.current = true;
      if (first) setLoadedState(true);
      const mine = latest.current;
      if (remote.revision === revision.current && !first) {
        // Nothing new on the account. A save of ours that did not land is
        // sent again here: without this it waited for the next change, which
        // after "Finished" may never come.
        if (retrySave.current && mine) await put(mine);
        return;
      }
      const theirs = parseSession(remote.state);
      if (!theirs) {
        revision.current = remote.revision;
        // Nothing on the account. If this device has a scan (an offline start,
        // or one from before this existed), put it there for the other device.
        if (first && mine) {
          if (wasSynced(assessmentId)) {
            markSynced(assessmentId, false);
            if (!pausedRef.current) applyRef.current(null);
          } else await put(mine);
        } else if (!first && remote.revision === 0 && agreed.current) {
          // The other device saved the class or started over.
          agreed.current = null;
          markSynced(assessmentId, false);
          if (!pausedRef.current) applyRef.current(null);
        }
        return;
      }
      if (pausedRef.current) return;
      revision.current = remote.revision;
      markSynced(assessmentId, true);
      const mineChanged =
        !!mine && sessionFingerprint(mine) !== (agreed.current ?? sessionFingerprint(theirs));
      if (mine && mineChanged && (first || agreed.current)) {
        // Both sides moved: keep everything from both, then save that.
        const merged = mergeSessions(theirs, mine, failedKey ?? device);
        agreed.current = sessionFingerprint(theirs);
        applyRef.current(merged);
        await put(merged);
      } else {
        agreed.current = sessionFingerprint(theirs);
        applyRef.current(theirs);
      }
      setNotice(first && !mine ? "Picked up the scan from your other device." : "");
    } catch {
      // Offline: carry on with what this device has.
    }
  }, [url, put, assessmentId, device, failedKey]);

  // First load, then whenever the tab comes back or the network returns, then
  // on a self-scheduling timer: a few seconds while a scan is being worked (so a
  // phone scan shows on the computer on its own), the slow idle poll otherwise.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const tick = () => {
      if (document.visibilityState === "visible") void pull();
      if (!stopped) timer = setTimeout(tick, scanPollMs(latest.current));
    };
    const first = setTimeout(tick, 0);
    const onVisible = () => {
      if (document.visibilityState === "visible") void pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      clearTimeout(first);
      clearTimeout(timer);
    };
  }, [pull]);

  // Save shortly after anything changes here.
  const fingerprint = session ? sessionFingerprint(session) : "";
  useEffect(() => {
    if (!available || !loaded.current) return;
    if (!session) return;
    if (fingerprint === agreed.current) return;
    const t = setTimeout(() => void put(session), SAVE_DELAY_MS);
    return () => clearTimeout(t);
    // `session` is captured through the fingerprint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fingerprint, available, put]);

  /**
   * Hand the grading note back when this device leaves mid-grade, so the device
   * the teacher moves to can resume at once instead of waiting out the stale
   * window. Best effort with keepalive so it still goes out as the page tears
   * down; only this device's own note is ever cleared. The regular save on the
   * next pull reconciles the revision.
   */
  const releaseGradingNote = useCallback(() => {
    const s = latest.current;
    if (!s || !available) return;
    const next = releaseGrading(s, device);
    if (next === s) return; // nothing of ours to release
    try {
      void fetch("/api/scans/session", {
        method: "PUT",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assessmentId, state: next, baseRevision: revision.current }),
      }).catch(() => {});
    } catch {
      // Leaving anyway; the stale window is the backstop.
    }
  }, [assessmentId, device, available]);

  /** The class was saved or the teacher started over: clear it everywhere. */
  const clear = useCallback(async () => {
    agreed.current = null;
    // A problem with the scan just cleared is not this new one's.
    retrySave.current = false;
    conflicts.current = 0;
    setSaveProblem("");
    revision.current = 0;
    markSynced(assessmentId, false);
    writes.current++;
    if (!available) return;
    try {
      await (await fetch(url, { method: "DELETE" })).text();
    } catch {
      // The row expires on its own after 7 days.
    } finally {
      writes.current++;
    }
  }, [url, available, assessmentId]);

  return {
    clear,
    releaseGrading: releaseGradingNote,
    notice,
    saveProblem,
    synced: available,
    loaded: loadedState,
    error: errorState,
  };
}
