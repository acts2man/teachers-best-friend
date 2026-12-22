"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { dropBody } from "@/lib/utils";
import {
  EMPTY_SESSION,
  gradingElsewhere,
  isEmptySession,
  mergeSessions,
  parseSession,
  releaseGrading,
  sameClass,
  sameScan,
  scanPollMs,
  shortId,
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

/** Said when the scan on this screen went because of another device. */
const GONE = "Your other device saved or cleared this class, so it was cleared here too.";
/** The same, when names were matched here in the seconds before. */
const GONE_WITH_CHANGES =
  "Your other device saved or cleared this class just as you changed a match here, so that change was not part of it. Check whose scores those papers went to.";
/** Which of the two: `had` is what the account last had from this device. */
const goneNotice = (had: ScanSession | null, mine: ScanSession | null) => {
  const rows = (s: ScanSession | null) => s && { ...EMPTY_SESSION, groups: s.groups, discarded: s.discarded };
  return had?.groups && mine?.groups && !sameClass(rows(had), rows(mine)) ? GONE_WITH_CHANGES : GONE;
};

type Remote = { state: unknown; revision: number; scan?: string | null };

/**
 * The pages of this scan the account has had, kept across a reload. If the
 * account now has nothing, the other device finished (or started over) -- so
 * this device lets those pages go instead of putting a finished scan back. A
 * page that never got there (taken offline) goes up. With them, which scan
 * that was, for a clear made before the account has answered.
 *
 * "1" is what older builds wrote. It does not say which pages, so it counts for
 * all of them only when the account has nothing left; beside a scan that is
 * still there, a page the account never had would be taken for one the other
 * device removed.
 */
const syncedKey = (assessmentId: string) => "tbf.scan-synced." + assessmentId;
function markSynced(assessmentId: string, s: ScanSession | null, scan?: string) {
  try {
    if (s) localStorage.setItem(syncedKey(assessmentId), JSON.stringify({ scan, pages: s.piles.flat().map((p) => p.bodyId) }));
    else localStorage.removeItem(syncedKey(assessmentId));
  } catch {
    // Storage refused: worst case an offline scan is offered again.
  }
}
/** What `mine` and the account last agreed on, as far as a reloaded tab can
 * know: only which of its pages the account had. (A page missing from `mine`
 * says nothing -- this browser may have lost its copy -- so it is left out.) */
function readSynced(assessmentId: string): { scan?: string; pages: string[] | null } | null {
  try {
    const raw = localStorage.getItem(syncedKey(assessmentId));
    if (!raw) return null;
    const had = JSON.parse(raw) as { scan?: unknown; pages?: unknown } | number;
    if (typeof had !== "object") return { pages: null };
    return { ...(typeof had.scan === "string" ? { scan: had.scan } : {}), pages: Array.isArray(had.pages) ? had.pages : null };
  } catch {
    return null;
  }
}
function syncedBefore(assessmentId: string, mine: ScanSession | null, stillThere: boolean): ScanSession | null {
  if (!mine) return null;
  try {
    const had = readSynced(assessmentId);
    if (!had || (!had.pages && stillThere)) return null;
    const ids = had.pages && new Set(had.pages);
    const piles = mine.piles.map((pile) => pile.filter((p) => !ids || ids.has(p.bodyId)));
    return { ...EMPTY_SESSION, piles, progress: mine.progress };
  } catch {
    return null;
  }
}

/**
 * "Start over" and "saved" on their way to the account, by test. Outside the
 * hook because closing and reopening the panel starts the hook afresh, and the
 * clear is still owed (LEAD-14): a save that lands after it put the cleared
 * scan back, and a clear that landed after the next scan's first save removed
 * that. So nothing is saved or read until the clear has been answered, and it
 * is sent once more when a save was in flight as it went out.
 */
type Channel = {
  cleared: number;
  /** Clears the account has not answered yet: the scan ("" when not known)
   * and the pages that were on screen. Kept across a reload. */
  owed: Map<string, string[]>;
  /** Clears that were answered. A save given up on can still land after one
   * and put its scan back; the next check then finds it by name here. */
  settled: Map<string, string[]>;
  clearing: Promise<boolean> | null;
  saving: Promise<void> | null;
};
const channels = new Map<string, Channel>();
const owedKey = (assessmentId: string) => "tbf.scan-owed." + assessmentId;
function channel(assessmentId: string): Channel {
  let c = channels.get(assessmentId);
  if (!c) {
    let owed: [string, string[]][] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(owedKey(assessmentId)) ?? "[]") as unknown;
      if (Array.isArray(raw)) owed = raw.filter((x) => Array.isArray(x) && typeof x[0] === "string" && Array.isArray(x[1]));
    } catch {
      // Nothing readable: nothing owed.
    }
    channels.set(assessmentId, (c = { cleared: 0, owed: new Map(owed), settled: new Map(), clearing: null, saving: null }));
  }
  return c;
}
function rememberOwed(assessmentId: string) {
  const { owed } = channel(assessmentId);
  try {
    if (owed.size) localStorage.setItem(owedKey(assessmentId), JSON.stringify([...owed]));
    else localStorage.removeItem(owedKey(assessmentId));
  } catch {
    // Storage refused: it is still owed until this tab closes.
  }
}
/** How long anything waits for a request that is not answering. */
const PATIENCE_MS = 10_000;
/** How long one save may take. Every later save waits for it, so one that is
 * never answered has to end; long enough for a big scan on a slow connection. */
const SAVE_LIMIT_MS = 60_000;
async function sendWithin(ms: number, body: unknown) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  const send = async () => {
    const r = await fetch("/api/scans/session", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: stop.signal,
    });
    // Read inside the limit: an answer can stop half-way too.
    const text = await r.text();
    return { status: r.status, ok: r.ok, json: () => JSON.parse(text) as unknown };
  };
  try {
    return await Promise.race([
      send(),
      new Promise<never>((_, no) => stop.signal.addEventListener("abort", () => no(new Error("No answer.")))),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const atMost = <T,>(p: Promise<T>, otherwise: T) =>
  Promise.race([p, new Promise<T>((done) => setTimeout(() => done(otherwise), PATIENCE_MS))]);

/** Sends the clears that are owed, if any. False when one did not get there.
 * Each names its scan and the pages that were on screen, so a late one takes
 * neither the scan after it nor pages the other device added since. */
function settleClear(assessmentId: string, url: string): Promise<boolean> {
  const c = channel(assessmentId);
  if (!c.owed.size) return Promise.resolve(true);
  if (c.clearing) return atMost(c.clearing, false);
  const send = async ([scan, pages]: [string, string[]]) => {
    const r = await fetch(url + (scan && "&scan=" + encodeURIComponent(scan)) + "&pages=" + pages.map(encodeURIComponent).join(","), {
      method: "DELETE",
    });
    dropBody(r);
    // Refused for good (a "view as" session, a host with no account storage):
    // asking again changes nothing.
    return r.ok || r.status === 503 || (r.status < 500 && ![401, 408, 429].includes(r.status));
  };
  c.clearing = (async () => {
    try {
      const flying = c.saving;
      const due = [...c.owed];
      const sendAll = async () => {
        for (const clear of due) if (!(await send(clear))) return false;
        return true;
      };
      if (!(await sendAll())) return false;
      if (flying) {
        const ended = await atMost(flying.then(() => true), false);
        // Still going: the clear is sent again whenever it does end.
        if (!ended) void flying.then(sendAll).catch(() => {});
        else if (!(await sendAll())) return false;
      }
      for (const [scan, pages] of due) {
        if (c.owed.get(scan) === pages) c.owed.delete(scan);
        if (scan) c.settled.set(scan, pages);
      }
      rememberOwed(assessmentId);
      return true;
    } catch {
      return false;
    } finally {
      c.clearing = null;
    }
  })();
  return atMost(c.clearing, false);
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
 * one writing then. `closing`: it is saving the class, so a scan cleared on the
 * other device meanwhile was saved there and does not go back up from here.
 * Without account storage (a host with no Supabase) it does
 * nothing and the local draft carries on as before.
 */
export function useScanSession({
  assessmentId,
  device,
  failedKey,
  session,
  apply,
  paused,
  closing = false,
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
  closing?: boolean;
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
  // The same, whole: what a merge compares both sides with, to tell what each
  // changed (mergeSessions). Null when not known.
  const base = useRef<ScanSession | null>(null);
  // Saves whose answer never came. If the account turns out to hold one, that
  // is what was agreed, not another device's work.
  const unanswered = useRef<ScanSession[]>([]);
  // Which scan this is, as the route names it: made up here for a scan the
  // account does not have yet, and taken from the account once it has one.
  const scan = useRef("");
  const known = useCallback((r: { revision: number; scan?: string | null }) => {
    revision.current = r.revision;
    if (r.scan) scan.current = r.scan;
  }, []);
  const loaded = useRef(false);
  const latest = useRef(session);
  const applyRef = useRef(apply);
  const pausedRef = useRef(paused);
  const closingRef = useRef(closing);
  useEffect(() => {
    latest.current = session;
    applyRef.current = apply;
    pausedRef.current = paused;
    closingRef.current = closing;
  });
  /** Puts `next` on screen. `latest` moves with it, not on the next render: a
   * save already waiting its turn would send the scan from before, and a class
   * the other device had just cleared went back up whole. */
  const show = useCallback((next: ScanSession | null) => {
    latest.current = next;
    applyRef.current(next);
  }, []);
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

  /** Both sides moved. `theirs` null: the scan is gone from the account, so
   * the pages it had go here too, and only what never got there is kept. */
  const merge = useCallback(
    (theirs: ScanSession | null, mine: ScanSession): ScanSession => {
      const from = unanswered.current.find((s) => theirs && sameScan(s, theirs)) ?? base.current;
      // The note is not part of what `sameScan` compares: the agreed one says
      // whether this device's own was there and has been taken back.
      const agreedOn = from && { ...from, grading: base.current?.grading ?? from.grading };
      return mergeSessions(theirs ?? EMPTY_SESSION, mine, failedKey ?? device, agreedOn);
    },
    [device, failedKey],
  );
  /** This device and the account now both have `s`. */
  const agree = useCallback((s: ScanSession | null) => {
    agreed.current = s ? sessionFingerprint(s) : null;
    base.current = s;
    unanswered.current = [];
  }, []);

  const put = useCallback(
    async (): Promise<void> => {
      const c = channel(assessmentId);
      const at = c.cleared;
      // One save at a time: a second one sent beside the first is refused
      // because of it, and would be merged as if another device had written it.
      // And after any clear that is owed.
      do {
        while (c.saving) await c.saving;
        if (!(await settleClear(assessmentId, url))) {
          if (c.cleared === at) failed({ kind: "network" });
          return;
        }
      } while (c.saving);
      // Cleared while waiting: this is the scan that was cleared.
      if (c.cleared !== at) return;
      const mineNow = latest.current;
      if (!mineNow || sessionFingerprint(mineNow) === agreed.current) return;
      let state: ScanSession = mineNow;
      let done = () => {};
      const mine = new Promise<void>((resolve) => (done = resolve));
      c.saving = mine;
      saving.current = true;
      writes.current++;
      try {
        // Two tries: the second is the merge after a conflict.
        for (let attempt = 0; attempt < 2; attempt++) {
          if (c.cleared !== at) return;
          unanswered.current.push(state);
          scan.current ||= crypto.randomUUID();
          const r = await sendWithin(SAVE_LIMIT_MS, { assessmentId, state, baseRevision: revision.current, scan: scan.current });
          if (r.status === 503) {
            return setAvailable(false);
          }
          if (r.status === 409) {
            // The other device saved first. Keep both sides' work and try again.
            const remote = r.json() as Remote;
            if (c.cleared !== at) return;
            // What is on screen now: it may have changed since this was sent.
            const now = latest.current ?? state;
            const theirs = parseSession(remote.state);
            if (!theirs && ((pausedRef.current && !closingRef.current) || !base.current)) {
              // Cleared there while this device is part-way through its own
              // work (scanning, grading): that work goes up as a new scan. Not
              // while it saves the class: the other device has saved it.
              revision.current = remote.revision;
              scan.current = "";
              agree(null);
              state = now;
              continue;
            }
            state = merge(theirs, now);
            const gone = goneNotice(base.current, now);
            if (!theirs) scan.current = "";
            known(remote);
            agree(theirs);
            if (!theirs && isEmptySession(state)) {
              markSynced(assessmentId, null);
              show(null);
              setNotice(gone);
              return;
            }
            show(state);
            continue;
          }
          if (!r.ok) {
            let message: string | undefined;
            try {
              message = (r.json() as { error?: string }).error;
            } catch {
              // A proxy's error page: the status says enough.
            }
            // Turned down before anything was written.
            if (r.status < 500) unanswered.current.pop();
            return failed({ kind: "refused", status: r.status, message });
          }
          const d = r.json() as { revision: number; scan?: string | null };
          if (c.cleared !== at) return;
          known(d);
          agree(state);
          markSynced(assessmentId, state, scan.current);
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
        if (c.cleared === at) failed({ kind: "network" });
      } finally {
        saving.current = false;
        writes.current++;
        c.saving = null;
        done();
      }
    },
    [assessmentId, url, merge, agree, failed, known, show],
  );

  const pull = useCallback(async () => {
    if (saving.current) return;
    // A cleared scan that is still on the account would be read straight back.
    if (!(await settleClear(assessmentId, url))) {
      setLoadedState(true);
      setErrorState(true);
      return;
    }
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
    if (!r.ok) dropBody(r);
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
      const c = channel(assessmentId);
      const back = remote.scan ? c.settled.get(remote.scan) : undefined;
      if (remote.scan && back) {
        // A scan cleared here, put back by a save that landed late. Cleared
        // once more; the next check reads what is there then.
        c.settled.delete(remote.scan);
        c.owed.set(remote.scan, back);
        rememberOwed(assessmentId);
        await settleClear(assessmentId, url);
        c.settled.delete(remote.scan);
        return;
      }
      const first = !loaded.current;
      loaded.current = true;
      if (first) setLoadedState(true);
      const mine = latest.current;
      if (remote.revision === revision.current && !first) {
        // Nothing new on the account. A save of ours that did not land is
        // sent again here: without this it waited for the next change, which
        // after "Finished" may never come.
        if (retrySave.current && mine) await put();
        return;
      }
      const theirs = parseSession(remote.state);
      if (first && !base.current) base.current = syncedBefore(assessmentId, mine, !!theirs);
      if (!theirs) {
        // Busy: this device's work goes up as a new scan (the 409 in `put`).
        if (pausedRef.current && !first) return;
        scan.current = "";
        known(remote);
        // Nothing on the account. What it once had, the other device saved or
        // cleared; what it never had (an offline start) goes up now.
        const gone = !!base.current;
        const kept = mine && gone && !pausedRef.current ? merge(null, mine) : mine;
        const why = goneNotice(base.current, mine);
        agree(null);
        markSynced(assessmentId, null);
        if (gone && kept !== mine) {
          show(kept && !isEmptySession(kept) ? kept : null);
          if (!first) setNotice(why);
        }
        if (kept && !isEmptySession(kept)) {
          latest.current = kept;
          await put();
        }
        return;
      }
      if (pausedRef.current) return;
      known(remote);
      markSynced(assessmentId, theirs, scan.current);
      const mineChanged =
        !!mine && sessionFingerprint(mine) !== (agreed.current ?? sessionFingerprint(theirs));
      if (mine && (mineChanged || !agreed.current) && !sameScan(mine, theirs)) {
        // Both sides moved: keep everything from both, then save that.
        const merged = merge(theirs, mine);
        agree(theirs);
        show(merged);
        await put();
      } else {
        agree(theirs);
        show(theirs);
      }
      setNotice(first && !mine ? "Picked up the scan from your other device." : "");
    } catch {
      // Offline: carry on with what this device has.
    }
  }, [url, put, assessmentId, merge, agree, known, show]);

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
    const t = setTimeout(() => void put(), SAVE_DELAY_MS);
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
        body: JSON.stringify({ assessmentId, state: next, baseRevision: revision.current, scan: scan.current || undefined }),
      }).catch(() => {});
    } catch {
      // Leaving anyway; the stale window is the backstop.
    }
  }, [assessmentId, device, available]);

  /**
   * The class was saved or the teacher started over: clear it everywhere.
   * `taken`: the pages the save was made from. One that came in while it ran
   * was neither graded nor saved, so it stays.
   */
  const clear = useCallback(async (taken?: string[]) => {
    const c = channel(assessmentId);
    c.cleared++;
    const synced = readSynced(assessmentId);
    const its = scan.current || synced?.scan || "";
    const pagesOf = (s: ScanSession | null) => (s ? s.piles.flat().map((p) => p.bodyId) : []);
    const since = new Set(taken ? pagesOf(latest.current).filter((id) => !taken.includes(id)) : []);
    const seen = [latest.current, base.current, ...unanswered.current].flatMap(pagesOf);
    c.owed.set(its, [...new Set([...(c.owed.get(its) ?? []), ...[...seen, ...(synced?.pages ?? [])].filter((id) => !since.has(id)).map(shortId)])]);
    rememberOwed(assessmentId);
    scan.current = "";
    agree(null);
    // A problem with the scan just cleared is not this new one's.
    retrySave.current = false;
    conflicts.current = 0;
    setSaveProblem("");
    revision.current = 0;
    markSynced(assessmentId, null);
    writes.current++;
    if (!available) {
      c.owed.clear();
      rememberOwed(assessmentId);
      return;
    }
    // Not reached: the next check sends it again, before anything else.
    await settleClear(assessmentId, url);
    writes.current++;
  }, [url, available, assessmentId, agree]);

  /**
   * Takes the scan for this device just before it grades it (SCAN-11) or saves
   * the class, so a correction made on the other device a moment ago is not
   * saved over and no essay is scored by both. The note each device saves while grading reaches the other a few seconds later; two
   * that start in those seconds both sent the class. This asks the account
   * first, and the account takes only one of two saves made from one revision.
   *
   * "elsewhere": another device has it. "changed": the scan is not what it was
   * when this was asked (the account's was newer and is now on screen, here or
   * through a save that was already on its way), so what was about to be graded
   * or saved is out of date. An account that cannot be reached does not stop a
   * teacher.
   */
  const claim = useCallback(async (): Promise<"ok" | "elsewhere" | "changed"> => {
    const c = channel(assessmentId);
    const asked = latest.current;
    const heldElsewhere = (s: ScanSession) => gradingElsewhere(s, device, Date.now());
    // Grading has gone ahead without the answer: nothing on screen changes now.
    let late = false;
    const run = async (): Promise<"ok" | "elsewhere" | "changed"> => {
      do {
        while (c.saving) await c.saving;
        if (late || !available || !loaded.current || !(await settleClear(assessmentId, url))) return "ok";
      } while (c.saving);
      let done = () => {};
      c.saving = new Promise<void>((resolve) => (done = resolve));
      saving.current = true;
      writes.current++;
      const at = c.cleared;
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          const mine = latest.current;
          if (!mine) return "ok";
          // Known already: writing our note now would only replace theirs.
          if (heldElsewhere(mine)) return "elsewhere";
          const state = { ...mine, grading: { device, at: Date.now() } };
          scan.current ||= crypto.randomUUID();
          const r = await sendWithin(PATIENCE_MS, { assessmentId, state, baseRevision: revision.current, scan: scan.current });
          if (late) return "ok";
          if (c.cleared !== at) return "changed";
          if (r.ok) {
            known(r.json() as Remote);
            agree(state);
            markSynced(assessmentId, state, scan.current);
            return "ok";
          }
          if (r.status !== 409) return "ok";
          const remote = r.json() as Remote;
          if (late) return "ok";
          const theirs = parseSession(remote.state);
          if (!theirs) {
            // The other device saved or cleared the class a moment ago: grading
            // or saving it here would do it twice. Pages it never had stay.
            const left = base.current ? merge(null, mine) : mine;
            const why = goneNotice(base.current, mine);
            revision.current = remote.revision;
            scan.current = "";
            agree(null);
            markSynced(assessmentId, null);
            if (left === mine || sameScan(left, mine)) continue;
            show(isEmptySession(left) ? null : left);
            setNotice(why);
            return "changed";
          }
          const merged = merge(theirs, mine);
          known(remote);
          agree(theirs);
          const busy = heldElsewhere(theirs);
          if (!busy && sameScan(merged, mine)) continue;
          show(merged);
          if (busy) return "elsewhere";
          if (!sameClass(merged, mine)) return "changed";
        }
        return "ok";
      } catch {
        return "ok";
      } finally {
        saving.current = false;
        writes.current++;
        c.saving = null;
        done();
      }
    };
    const got = await atMost(run(), "ok");
    late = true;
    return got === "ok" && !sameClass(asked, latest.current) ? "changed" : got;
  }, [assessmentId, url, available, device, merge, agree, known, show]);

  /** The scan as this device last saw it, ahead of the next render. */
  const current = useCallback(() => latest.current, []);

  return {
    clear,
    claim,
    current,
    releaseGrading: releaseGradingNote,
    notice,
    saveProblem,
    synced: available,
    loaded: loadedState,
    error: errorState,
  };
}
