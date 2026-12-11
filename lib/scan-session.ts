import type { GradedGroup, ResolvedGroup } from "./teacher-class-scan";

/**
 * A class scan in progress, as it is saved to the teacher's account so the
 * phone and the computer see the same thing (class_scan_sessions, via
 * /api/scans/session).
 *
 * Michael scanned his class on his phone, opened his computer, and saw nothing
 * of it: the scan lived only in the phone's localStorage. Everything a teacher
 * would expect to carry over is here -- the pages in scan order and where each
 * student's pile ends, how far grading got, the name matches waiting to be
 * confirmed, and which device is grading right now. Pure, so the merge rules
 * can be tested without a network.
 */

/** One uploaded page: the whole page for grading and its name-area copy. */
export type ScanPage = {
  key: string;
  label: string;
  bodyId: string;
  stripId: string | null;
  /** Pages in the body upload, counted server-side. A photograph is 1. */
  pages: number;
  /** Size of the body upload, so a grading request stays under the route's
   * 12 MB limit. Absent on pages scanned before it was recorded. */
  bytes?: number;
  /** Uploaded as part of a whole stack at once (the desktop "upload a stack"
   * path), so the pile it sits in is NOT a student the teacher declared: the
   * names on the pages split it. Absent on camera and per-pile pages. */
  stack?: true;
};

/**
 * A page that still failed to upload after uploadFile's retries. It waits on
 * the scan screen with a Retry button while the rest of the batch carries on,
 * and remembers where it belongs: the student's pile, and how many of that
 * pile's pages came before it.
 */
export type FailedPage = {
  key: string;
  file: File;
  label: string;
  pile: number;
  index: number;
  stack?: true;
  reason: string;
  /** The camera's saved copy of this page (scan-store), when it came from the
   * in-app camera: deleted when the Retry lands or the page is left out. */
  shotId?: string;
  /** A camera page whose student had not started uploading when the tab
   * reloaded: no pile yet (`pile` is -1). Its camera student number, so the
   * pages of one student share the one new pile they are given. */
  cameraGroup?: number;
};

/**
 * Puts a page that uploaded on a retry back where it was: into its student's
 * pile, at its place among that pile's pages. If that pile is gone (the scan
 * was reorganised meanwhile) it joins the last pile. A page from a whole stack
 * is marked as one. (A page with no pile yet is given one first:
 * pileForNewStudent.)
 */
export function placeRetriedPage(
  piles: ScanPage[][],
  failed: Pick<FailedPage, "pile" | "index" | "stack">,
  page: ScanPage,
): ScanPage[][] {
  const next = piles.length ? piles.map((pile) => [...pile]) : [[]];
  const target = failed.pile < next.length ? failed.pile : next.length - 1;
  const placed = failed.stack ? { ...page, stack: true as const } : page;
  next[target].splice(Math.min(Math.max(0, failed.index), next[target].length), 0, placed);
  return next;
}

/**
 * The pile a camera student with no pile yet goes into (review of #188): the
 * open pile at the end when it is still empty, else a new one after it.
 * Returns the piles (with the new one) and its index. Pure.
 */
export function pileForNewStudent(piles: ScanPage[][]): { piles: ScanPage[][]; pile: number } {
  const last = piles[piles.length - 1];
  if (last && !last.length) return { piles, pile: piles.length - 1 };
  return { piles: [...piles, []], pile: piles.length };
}

/** How far grading got: batches done, the next to send, one still running. */
export type ScanProgress = {
  graded: GradedGroup[];
  nextBatch: number;
  scanId: string | null;
  /**
   * What `graded[].group` and `nextBatch` are numbered against: the body
   * upload ids of every student group the run graded, in group order.
   * Without it a resume re-planned the groups from the piles as they are NOW
   * and laid the saved answers on them by index -- a whole-stack upload that
   * failed came back as ONE student holding every page, wearing the first
   * student's answers and another child's name (G3, docs/system-map.md); a
   * page added before resuming shifted every later student (G1). Absent on
   * progress saved before it existed, which therefore cannot be resumed.
   */
  layout?: string[][];
  /** The whole-scan groups of the batch `scanId` was sent for. A resume
   * waits on that job only if the next batch it plans holds exactly these
   * groups; otherwise the job's answers are numbered against some other set
   * of students, and it is sent again (free: pages are charged once). */
  inFlight?: number[];
};

/** Whether a saved in-flight job may be waited on for this batch. */
export function inFlightMatches(progress: ScanProgress | null | undefined, groupIndexes: number[]): boolean {
  const saved = progress?.inFlight;
  return (
    !!progress?.scanId &&
    Array.isArray(saved) &&
    saved.length === groupIndexes.length &&
    saved.every((g, i) => g === groupIndexes[i])
  );
}

/** The layout a run's progress is numbered against: each group's body ids. */
export function groupLayout(pageGroups: number[][], ids: string[]): string[][] {
  return pageGroups.map((g) => g.map((p) => ids[p]));
}

/**
 * Whether saved grading progress can be picked up for the pages on screen.
 *
 *   - `fresh`: nothing saved; grade from the start.
 *   - `resume`: the pages are exactly the ones the progress was graded
 *     against, in the same order. `pageGroups` is the saved grouping -- NOT
 *     one re-derived from the current piles -- so every banked answer lands on
 *     the group it was read from.
 *   - `changed`: the pages differ (added, removed, reordered, merged in from
 *     another device), the progress predates layouts, or it names a group the
 *     layout does not have. The banked answers cannot be put back on the
 *     right children, so nothing is guessed: the teacher is asked to grade
 *     again (pages already paid for cost nothing a second time).
 */
export type ResumePlan =
  | { kind: "fresh" }
  | { kind: "resume"; pageGroups: number[][] }
  | { kind: "changed" };

export function planResume(progress: ScanProgress | null | undefined, ids: string[]): ResumePlan {
  if (!progress) return { kind: "fresh" };
  const layout = progress.layout;
  if (!Array.isArray(layout) || !layout.length) return { kind: "changed" };
  if (layout.some((g) => !Array.isArray(g) || !g.length)) return { kind: "changed" };
  const flat = layout.flat();
  // The same pages in the same order, each once. Anything else is a stack
  // whose group numbers no longer mean what they meant.
  if (flat.length !== ids.length || flat.some((id, i) => id !== ids[i])) return { kind: "changed" };
  if (new Set(ids).size !== ids.length) return { kind: "changed" };
  if (progress.graded.some((g) => !Number.isInteger(g.group) || g.group < 0 || g.group >= layout.length))
    return { kind: "changed" };
  let page = 0;
  return { kind: "resume", pageGroups: layout.map((g) => g.map(() => page++)) };
}

/** Saved progress as it came back from storage, or null when unusable. */
export function parseProgress(raw: unknown): ScanProgress | null {
  const p = raw as Partial<ScanProgress> | null | undefined;
  if (!p || !Array.isArray(p.graded) || !Number.isInteger(p.nextBatch) || (p.nextBatch as number) < 0) return null;
  const layout =
    Array.isArray(p.layout) && p.layout.every((g) => Array.isArray(g) && g.every((id) => typeof id === "string"))
      ? (p.layout as string[][])
      : undefined;
  const inFlight =
    Array.isArray(p.inFlight) && p.inFlight.every((g) => Number.isInteger(g)) ? (p.inFlight as number[]) : undefined;
  return {
    graded: p.graded,
    nextBatch: p.nextBatch as number,
    scanId: typeof p.scanId === "string" ? p.scanId : null,
    ...(layout ? { layout } : {}),
    ...(inFlight ? { inFlight } : {}),
  };
}

export type ScanSession = {
  v: 1;
  /** piles[i] is student i's pages in scan order; the last pile is open. */
  piles: ScanPage[][];
  progress: ScanProgress | null;
  /** Graded students waiting for the teacher to confirm whose paper is whose.
   * Each row carries a stable `key`, a logical `rev` and an `opId`: the merge
   * orders changes by (rev, opId), which the server's revision seeds, instead
   * of guessing what changed from two snapshots. */
  groups: ResolvedGroup[] | null;
  /** Rows the teacher removed (a split's pre-split row, an undone-away row),
   * recorded as gone rather than merely absent: a removal is an operation, so
   * the other device -- which still has the row but never saw it go -- does not
   * resurrect it on a merge (the split row used to come back onto one child).
   * Each tombstone carries the removed row's `key` and the (rev, opId) of the
   * removal, so a later re-creation of that key can still win. */
  removed?: Tombstone[];
  /** Keys of rows the teacher set aside on the matching screen. DERIVED from
   * the rows' `setAside` flag and kept only so an older reader still sees it;
   * the row flag is the source of truth, and the merge reads that. */
  discarded: string[];
  /** The graded pages' upload ids, in scan order (for the matching screen). */
  pageUploadIds: string[];
  /**
   * The device grading this scan right now, and when it last said so. Another
   * device shows "grading on your other device" instead of grading the same
   * stack a second time -- which would read the names twice and send the same
   * pages to the model twice.
   */
  grading: { device: string; at: number } | null;
  /**
   * Pages each device holds that did not upload (review of #188), by
   * "device/tab" key: a page failed on the phone blocks grading on the
   * computer too, until the phone retries it or leaves it out. Each tab
   * writes only its own entry: the keys of its failed pages (since the
   * review of #194, so the same page reported by two tabs, or by a tab
   * reopened after the first was closed, counts once). Absent is none. An
   * older session's count reads as that many unnamed pages.
   */
  failed?: Record<string, string[]>;
  /**
   * Other devices' failed pages the teacher left out (review of #194), by
   * page key: a device never opened again must not block grading for ever.
   * By page, not by count: a page that fails later blocks again, whatever
   * the count. A merge keeps the union; a key no device still reports goes.
   */
  dismissed?: string[];
};

/** A removed row, recorded so the removal survives a merge (ScanSession.removed).
 * `key` is the row's stable id; `rev`/`opId` order the removal against any
 * edit or re-creation of that same id, exactly as a live row is ordered. */
export type Tombstone = { key: string; rev: number; opId: string };

/** How often a grading device refreshes its "I am grading this" note. The
 * component heartbeat; kept here so the stale window below is derived from it. */
export const GRADING_HEARTBEAT_MS = 30 * 1000;

/** A grading device that has not checked in for this long has stopped (the
 * phone slept, the tab closed, the teacher moved to the computer). Another
 * device may then pick the scan up. Two missed heartbeats plus a margin: long
 * enough that a device still grading is never judged stopped, short enough that
 * a teacher who moves to another device is not left watching a halted grade for
 * two minutes (Ricky: "leaving the screen stops grading"). A device that leaves
 * cleanly also releases its note (releaseGrading), so this is the backstop for
 * an unclean exit like a slept phone, not the normal path. */
export const GRADING_STALE_MS = 70 * 1000;

/**
 * Clear this device's grading note so another device can pick the scan up at
 * once. Used when the grading device navigates away: without it the other
 * device must wait out GRADING_STALE_MS before resuming. Leaves another
 * device's note untouched, and returns the session unchanged when there is
 * nothing to release. Pure.
 */
export function releaseGrading(s: ScanSession, device: string): ScanSession {
  if (!s.grading || s.grading.device !== device) return s;
  return { ...s, grading: null };
}

/** How soon the open panel should check the other device again. While a scan is
 * being worked (either device scanning or grading) a few seconds keeps the two
 * in step so a phone scan shows on the computer on its own; when nothing is in
 * flight the slow idle poll is enough and costs fewer requests. */
export function scanPollMs(s: ScanSession | null, fast = 4000, idle = 15000): number {
  if (!s) return idle;
  const step = sessionStep(s);
  return step === "scanning" || step === "grading" ? fast : idle;
}

export const EMPTY_SESSION: ScanSession = {
  v: 1,
  piles: [[]],
  progress: null,
  groups: null,
  discarded: [],
  pageUploadIds: [],
  grading: null,
};

function isPage(x: unknown): x is ScanPage {
  const p = x as ScanPage;
  return !!p && typeof p.bodyId === "string" && typeof p.key === "string";
}

/**
 * A session read back from the server, or null if there is nothing usable in
 * it. Trusts nothing: a row written by an older app, or half-written, must not
 * crash the panel a teacher is standing in front of.
 */
export function parseSession(raw: unknown): ScanSession | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<ScanSession>;
  const piles = Array.isArray(r.piles)
    ? r.piles
        .filter(Array.isArray)
        .map((pile) =>
          pile.filter(isPage).map((p) => ({
            key: p.key,
            label: typeof p.label === "string" ? p.label : "Page",
            bodyId: p.bodyId,
            stripId: typeof p.stripId === "string" ? p.stripId : null,
            pages: Number.isInteger(p.pages) && p.pages > 0 ? p.pages : 1,
            ...(typeof p.bytes === "number" && p.bytes > 0 ? { bytes: p.bytes } : {}),
            ...(p.stack === true ? { stack: true as const } : {}),
          })),
        )
    : [];
  const progress = parseProgress(r.progress);
  // Rows saved by an older app carried their set-aside state in a separate
  // `discarded` list and no (rev, opId): migrate both so the row is the single
  // source of truth. A row with no rev reads as rev 0, so any edit since beats
  // it. The new identity/operation fields (key, rev, opId, setAside) MUST ride
  // through here or a reload would silently reset them -- tests/scan-ops.test.mjs
  // fails if any does.
  const wasDiscarded = new Set(
    Array.isArray(r.discarded) ? r.discarded.filter((k): k is string => typeof k === "string") : [],
  );
  const groups = Array.isArray(r.groups)
    ? r.groups
        .filter(
          (g): g is ResolvedGroup =>
            !!g &&
            typeof g.key === "string" &&
            Array.isArray(g.pageUploadIds) &&
            Array.isArray(g.candidateIds) &&
            Array.isArray(g.responses),
        )
        .map((g) => {
          const { setAside: _s, ...rest } = g as ResolvedGroup;
          void _s;
          const setAside = (g as ResolvedGroup).setAside === true || wasDiscarded.has(g.key);
          return {
            ...rest,
            rev: typeof g.rev === "number" && Number.isFinite(g.rev) ? g.rev : 0,
            opId: typeof g.opId === "string" ? g.opId : "",
            ...(setAside ? { setAside: true as const } : {}),
          } satisfies ResolvedGroup;
        })
    : null;
  const removed = Array.isArray(r.removed)
    ? r.removed
        .filter(
          (t): t is Tombstone =>
            !!t && typeof t.key === "string" && typeof t.rev === "number" && typeof t.opId === "string",
        )
        .map((t) => ({ key: t.key, rev: t.rev, opId: t.opId }))
    : undefined;
  const grading =
    r.grading && typeof r.grading.device === "string" && typeof r.grading.at === "number"
      ? { device: r.grading.device, at: r.grading.at }
      : null;
  const failed = cleanFailed(r.failed);
  const dismissed = failed ? cleanDismissed(r.dismissed, failed) : undefined;
  const liveGroups = groups && groups.length ? groups : null;
  const session: ScanSession = {
    v: 1,
    ...(failed ? { failed } : {}),
    ...(dismissed ? { dismissed } : {}),
    ...(removed && removed.length ? { removed } : {}),
    piles: piles.length ? piles : [[]],
    progress,
    groups: liveGroups,
    // The mirror of the rows' set-aside flags (see ScanSession.discarded).
    discarded: liveGroups ? liveGroups.filter((g) => g.setAside).map((g) => g.key) : [],
    pageUploadIds: Array.isArray(r.pageUploadIds)
      ? r.pageUploadIds.filter((k): k is string => typeof k === "string")
      : [],
    grading,
  };
  return isEmptySession(session) ? null : session;
}

/** The failed pages, with only real devices and page keys kept. An older
 * session's count reads as that many unnamed pages of that device. */
function cleanFailed(raw: unknown): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string[]> = {};
  for (const [device, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!device || device.length > 200) continue;
    const keys = Array.isArray(v)
      ? [...new Set(v.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 200))].slice(0, 500)
      : Number.isInteger(v) && (v as number) > 0
        ? Array.from({ length: Math.min(v as number, 500) }, (_, i) => device + "#" + (i + 1))
        : [];
    if (keys.length) out[device] = keys.sort();
  }
  return Object.keys(out).length ? out : undefined;
}

/** Left-out page keys that some device still reports; an older session's
 * left-out counts are dropped (that device's pages ask once more). */
function cleanDismissed(raw: unknown, failed: Record<string, string[]> | undefined): string[] | undefined {
  if (!Array.isArray(raw) || !failed) return undefined;
  const reported = new Set(Object.values(failed).flat());
  const out = [...new Set(raw.filter((k): k is string => typeof k === "string" && reported.has(k)))].sort();
  return out.length ? out : undefined;
}

/** The device part of a "device/tab" key. */
export function deviceOf(key: string): string {
  const at = key.indexOf("/");
  return at < 0 ? key : key.slice(0, at);
}

/** A value as stable text: object keys sorted, so the same state read back
 * from jsonb (which reorders keys) compares equal. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object")
    return (
      "{" +
      Object.keys(v as Record<string, unknown>)
        .sort()
        .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k]))
        .join(",") +
      "}"
    );
  return JSON.stringify(v ?? null);
}

/**
 * Whether a save changes nothing but the failed-page counts (review of #194):
 * such a save must not push the scan's expiry back, or a count nobody can
 * settle (a phone never opened again) would keep the scan alive -- and the
 * computer blocked -- for ever. Pure.
 */
export function onlyFailedChanged(before: unknown, after: unknown): boolean {
  const strip = (s: unknown) => {
    if (!s || typeof s !== "object") return s;
    const { failed: _f, ...rest } = s as Record<string, unknown>;
    void _f;
    return rest;
  };
  return canonical(strip(before)) === canonical(strip(after));
}

/** The page keys that did not upload somewhere other than this tab, and are
 * not left out. A page this tab holds itself is never "elsewhere", whichever
 * other key also lists it: a tab reopened after the first was closed gets
 * the camera's saved pages back under the same keys, and used to see them as
 * another device's (review of #194: the "ghost" count). The same page
 * reported under two keys counts once. Another tab's own pages still count. */
export function failedPagesElsewhere(s: Pick<ScanSession, "failed" | "dismissed"> | null, key: string): string[] {
  const mine = new Set(s?.failed?.[key] ?? []);
  const left = new Set(s?.dismissed ?? []);
  const out = new Set<string>();
  for (const [k, pages] of Object.entries(s?.failed ?? {}))
    if (k !== key) for (const p of pages) if (!mine.has(p) && !left.has(p)) out.add(p);
  return [...out].sort();
}

/**
 * Drops the entries of this device's other tabs that hold nothing this tab
 * does not: a closed tab's pages, reopened here. Without it the old tab's
 * entry stayed in the session for good, and every other device counted it.
 */
function foldOwnTabs(failed: Record<string, string[]>, key: string): Record<string, string[]> {
  const mine = new Set(failed[key] ?? []);
  if (!mine.size) return failed;
  const out: Record<string, string[]> = {};
  for (const [k, pages] of Object.entries(failed))
    if (k === key || deviceOf(k) !== deviceOf(key) || pages.some((p) => !mine.has(p))) out[k] = pages;
  return out;
}

/** How many pages other devices hold that did not upload (failedPagesElsewhere). */
export function failedElsewhere(s: Pick<ScanSession, "failed" | "dismissed"> | null, key: string): number {
  return failedPagesElsewhere(s, key).length;
}

/** "Leave them out": the other devices' failed pages, by page, recorded as
 * left out -- a page that fails there later still blocks. */
export function dismissFailed(s: Pick<ScanSession, "failed" | "dismissed">, key: string): string[] {
  return [...new Set([...(s.dismissed ?? []), ...failedPagesElsewhere(s, key)])].sort();
}

/** Nothing scanned, nothing graded, nothing to match, nothing waiting to
 * upload on any device. */
export function isEmptySession(s: ScanSession): boolean {
  return !s.piles.some((p) => p.length) && !s.progress && !s.groups && !cleanFailed(s.failed);
}

/** Where the teacher is: still scanning, grading, or matching names. */
export function sessionStep(s: ScanSession): "scanning" | "grading" | "matching" {
  if (s.groups) return "matching";
  if (s.progress || s.grading) return "grading";
  return "scanning";
}

/** Whether some OTHER device is grading this scan right now. */
export function gradingElsewhere(s: ScanSession | null, device: string, now: number): boolean {
  if (!s?.grading) return false;
  return s.grading.device !== device && now - s.grading.at < GRADING_STALE_MS;
}

/**
 * Both devices changed the scan since they last agreed: put them together
 * rather than letting either side's pages vanish.
 *
 * The server's version is the base. A page only this device has (photographed
 * while the other device was also adding pages, or while offline) is kept: if
 * its pile already shares pages with one of the server's piles it joins that
 * student, otherwise it keeps its own pile boundaries and goes after the
 * server's students. Nothing is dropped -- a lost reference is a page the
 * teacher paid to upload and can no longer reach.
 *
 * Grading progress goes to whichever side got further, and the name-matching
 * groups to whichever side has them (the server's if both do: it is the
 * version the other device has been editing).
 */
/** Whether (aRev, aOp) is a later operation than (bRev, bOp): higher rev wins,
 * and an equal rev is broken by the opId lexically. A total order independent
 * of which side it is compared from, so a merge is commutative. */
function laterOp(aRev: number, aOp: string, bRev: number, bOp: string): boolean {
  if (aRev !== bRev) return aRev > bRev;
  return aOp > bOp;
}

/**
 * Merge two devices' name-matching rows by the operations recorded on them,
 * not by guessing what changed from two snapshots.
 *
 * Each row and each tombstone carries (rev, opId). For every row id the latest
 * operation wins: an edit (which bumped the row's rev above its creation) beats
 * a stale copy of the same row, and a removal (a tombstone) beats a device that
 * still holds the row but never saw it go -- so a split's pre-split row stays
 * gone instead of coming back onto one child. A re-created id with a higher rev
 * still wins over its own tombstone. Then a final pass guarantees the one
 * invariant the matching screen and save depend on: a scanned page sits on at
 * most one surviving row. If two rows of different ids claim the same page
 * (two devices split the same row, say), the later row keeps it whole and the
 * earlier is removed -- a row is never left with some of its pages. Pure and
 * commutative in its winner selection.
 */
export function mergeGroups(
  serverGroups: ResolvedGroup[] | null,
  serverRemoved: Tombstone[] | undefined,
  localGroups: ResolvedGroup[] | null,
  localRemoved: Tombstone[] | undefined,
): { groups: ResolvedGroup[] | null; removed: Tombstone[] } {
  const best = new Map<string, { rev: number; opId: string; tomb: boolean; row?: ResolvedGroup }>();
  const order: string[] = [];
  const put = (key: string, rev: number, opId: string, tomb: boolean, row?: ResolvedGroup) => {
    const cur = best.get(key);
    if (!cur) order.push(key);
    if (!cur || laterOp(rev, opId, cur.rev, cur.opId)) best.set(key, { rev, opId, tomb, row: tomb ? undefined : row });
  };
  for (const g of serverGroups ?? []) put(g.key, g.rev ?? 0, g.opId ?? "", false, g);
  for (const g of localGroups ?? []) put(g.key, g.rev ?? 0, g.opId ?? "", false, g);
  for (const t of serverRemoved ?? []) put(t.key, t.rev ?? 0, t.opId ?? "", true);
  for (const t of localRemoved ?? []) put(t.key, t.rev ?? 0, t.opId ?? "", true);

  const removed: Tombstone[] = [];
  const winners: { key: string; rev: number; opId: string; row: ResolvedGroup }[] = [];
  for (const key of order) {
    const b = best.get(key)!;
    if (b.tomb) removed.push({ key, rev: b.rev, opId: b.opId });
    else if (b.row) winners.push({ key, rev: b.rev, opId: b.opId, row: b.row });
  }
  // One page on at most one row: hand each page to the later row, and remove
  // (tombstone) any row that loses a page it shared, whole, so no row is left
  // half its pages.
  const byLatest = [...winners].sort((a, b) =>
    a.rev !== b.rev
      ? b.rev - a.rev
      : a.opId !== b.opId
        ? a.opId < b.opId
          ? 1
          : -1
        : // opIds are uuids, so equal only for the same operation; the key is a
          // last tiebreak so the order never depends on which side was passed first.
          a.key < b.key
          ? 1
          : a.key > b.key
            ? -1
            : 0,
  );
  const claimed = new Set<string>();
  const keep = new Set<string>();
  for (const w of byLatest) {
    if (w.row.pageUploadIds.some((u) => claimed.has(u))) {
      removed.push({ key: w.key, rev: w.rev, opId: w.opId });
      continue;
    }
    for (const u of w.row.pageUploadIds) claimed.add(u);
    keep.add(w.key);
  }
  const groups = winners.filter((w) => keep.has(w.key)).map((w) => w.row);
  return { groups: groups.length ? groups : null, removed };
}

/**
 * Lift this device's UNSENT operations above everything the account already
 * holds, so two devices are ordered by the order the server accepted their
 * writes -- not by how much each device happened to have polled.
 *
 * Without this, `rev` ranks a device by what it has SEEN. A phone that fell
 * behind (an upload in flight, the camera open, a failed poll) stamps its edits
 * low, so the teacher's LATER correction on the phone loses to the computer's
 * EARLIER one and the page is filed under the wrong child (review of #225).
 *
 * An operation is unsent when it differs from `agreed` -- the last state this
 * device and the account agreed on. That is the only thing that distinguishes
 * "this device edited this row" from "this device is holding an old copy and
 * the account has since moved on". Comparing against the account's CURRENT
 * state cannot tell those apart, and promoting the second would hand a stale
 * row victory over the other device's newer edit -- the same harm, reversed.
 * With no agreed state yet (a first sync, or an offline start), every local
 * operation counts as unsent, which is correct: none of it has been accepted.
 *
 * Unsent operations keep their order relative to each other and are placed
 * above the account's revision and above every rev the account holds, so the
 * write now arriving ranks last. That is the deliberate rule, and it is worth
 * stating plainly: the device whose write the server accepts LATER wins, even
 * where its edit was made earlier.
 */
export function restampPendingOps(
  agreed: ScanSession | null,
  server: ScanSession,
  local: ScanSession,
  serverRevision: number,
): ScanSession {
  const agreedOps = new Map<string, string>();
  for (const g of agreed?.groups ?? []) agreedOps.set("g:" + g.key, g.opId ?? "");
  for (const t of agreed?.removed ?? []) agreedOps.set("t:" + t.key, t.opId ?? "");
  const unsent = (id: string, opId: string | undefined) => agreedOps.get(id) !== (opId ?? "");

  const pending: { id: string; rev: number }[] = [];
  for (const g of local.groups ?? [])
    if (unsent("g:" + g.key, g.opId)) pending.push({ id: "g:" + g.key, rev: g.rev ?? 0 });
  for (const t of local.removed ?? [])
    if (unsent("t:" + t.key, t.opId)) pending.push({ id: "t:" + t.key, rev: t.rev ?? 0 });
  if (!pending.length) return local;

  const floor = Math.max(
    serverRevision,
    ...(server.groups ?? []).map((g) => g.rev ?? 0),
    ...(server.removed ?? []).map((t) => t.rev ?? 0),
  );
  const lifted = new Map<string, number>();
  [...pending]
    .sort((a, b) => a.rev - b.rev || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .forEach((p, i) => lifted.set(p.id, floor + 1 + i));

  return {
    ...local,
    groups: local.groups
      ? local.groups.map((g) =>
          lifted.has("g:" + g.key) ? { ...g, rev: lifted.get("g:" + g.key)! } : g,
        )
      : local.groups,
    removed: local.removed
      ? local.removed.map((t) =>
          lifted.has("t:" + t.key) ? { ...t, rev: lifted.get("t:" + t.key)! } : t,
        )
      : local.removed,
  };
}

export function mergeSessions(server: ScanSession, local: ScanSession, device?: string): ScanSession {
  const piles = server.piles.map((p) => [...p]);
  const onServer = new Set(piles.flat().map((p) => p.bodyId));
  for (const pile of local.piles) {
    const fresh = pile.filter((p) => !onServer.has(p.bodyId));
    if (!fresh.length) continue;
    const shared = piles.findIndex((sp) =>
      sp.some((p) => pile.some((lp) => lp.bodyId === p.bodyId)),
    );
    if (shared >= 0) piles[shared].push(...fresh);
    else {
      // Before the server's open pile when that pile is empty, so the open
      // pile stays last; otherwise after everything.
      const last = piles[piles.length - 1];
      if (last && !last.length) piles.splice(piles.length - 1, 0, fresh);
      else piles.push(fresh);
    }
    for (const p of fresh) onServer.add(p.bodyId);
  }
  // "Further" is more students graded. nextBatch counts batches of a plan
  // that differs between runs (planRemainingBatches), so it says nothing
  // across two devices. Either way planResume still checks the pages.
  const progress =
    !server.progress
      ? local.progress
      : !local.progress
        ? server.progress
        : local.progress.graded.length > server.progress.graded.length ||
            (local.progress.graded.length === server.progress.graded.length &&
              local.progress.nextBatch > server.progress.nextBatch)
          ? local.progress
          : server.progress;
  // Rows are merged by recorded operation (mergeGroups), not by taking one
  // side's whole list: a correction on one device and a set-aside on the other
  // both survive, and a split's removed row does not come back.
  const { groups, removed } = mergeGroups(server.groups, server.removed, local.groups, local.removed);
  // Failed pages: every other device's count as the server has it, and this
  // device's own as this device knows it (it is the only one that writes it).
  // Without a device, the larger of the two for each.
  const failedMap: Record<string, string[]> = { ...(server.failed ?? {}) };
  for (const [d, pages] of Object.entries(local.failed ?? {}))
    if (!device) failedMap[d] = [...new Set([...(failedMap[d] ?? []), ...pages])];
  if (device) failedMap[device] = local.failed?.[device] ?? [];
  const failed = cleanFailed(device ? foldOwnTabs(failedMap, device) : failedMap);
  // A leave-out made on either side holds, for pages some device still reports.
  const dismissed = cleanDismissed([...(server.dismissed ?? []), ...(local.dismissed ?? [])], failed);
  return {
    v: 1,
    ...(failed ? { failed } : {}),
    ...(dismissed ? { dismissed } : {}),
    ...(removed.length ? { removed } : {}),
    piles: piles.length ? piles : [[]],
    progress: groups ? null : progress,
    groups,
    // The set-aside mirror follows the merged rows' own flags (the merge read
    // each row's `setAside` with its (rev, opId), so a keep/discard cannot be
    // flipped back by the other side).
    discarded: groups ? groups.filter((g) => g.setAside).map((g) => g.key) : [],
    // The scan-order upload list belongs to whichever side authored the
    // matching; the server's when both have one, as it is the base.
    pageUploadIds: server.groups ? server.pageUploadIds : groups ? local.pageUploadIds : [],
    grading: server.grading ?? local.grading,
  };
}

/** Stable text for "has anything changed since we last agreed". */
export function sessionFingerprint(s: ScanSession): string {
  return JSON.stringify(s);
}

/**
 * The scanned pages no SAVED row covers, in their piles.
 *
 * A row is saved only when it has answers and a name (saveAll /
 * applyScannedGroups skip the rest). Pages without such a row are a run that
 * stopped part-way ("confirm those, then tap the Grade button for the rest"), pages the
 * other device added while this one was grading, or rows that came back with
 * no answers or had their name cleared (G1). Saving the class used to clear
 * every pile, so those pages -- uploaded, never saved -- vanished with no
 * message. They are kept for the next grading instead. Pages of a row the
 * teacher DISCARDED are covered: they set them aside on purpose.
 */
export function pagesWithoutRow(
  piles: ScanPage[][],
  groups: Pick<ResolvedGroup, "key" | "pageUploadIds" | "responses" | "name" | "studentId">[] | null,
  discarded: Set<string> = new Set(),
  /**
   * When a row's pages count as saved. The default is the math shape -- a row
   * with answers and a name. Writing rows carry no `responses` (their scores
   * live on the assessment, keyed to rubric traits, not on the group), so the
   * writing screen passes its own test here; without it every scored essay
   * would read as ungraded and its pages be kept for the next grading (B2).
   */
  isRowSaved?: (
    g: Pick<ResolvedGroup, "key" | "pageUploadIds" | "responses" | "name" | "studentId">,
  ) => boolean,
): ScanPage[][] {
  if (!groups) return [];
  const saved = isRowSaved ?? ((g) => g.responses.length > 0 && g.name.trim() !== "");
  const covered = new Set(
    groups
      .filter((g) => discarded.has(g.key) || saved(g))
      .flatMap((g) => g.pageUploadIds),
  );
  return piles.map((pile) => pile.filter((p) => !covered.has(p.bodyId))).filter((pile) => pile.length);
}
