import type { GradedGroup, ResolvedGroup, SentJob } from "./teacher-class-scan";
import { canonical, mergeMatching, type Matching } from "./scan-merge";
import { passageForGrading, questionsForGrading } from "./prompt-payload";
import type { Assessment } from "./teacher-types";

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
  /** A page already in that student's pile, or null when it had none. `pile`
   * is a number that means another student once a second device's pages are
   * merged in; this does not. Absent on a page saved before it existed. */
  near?: string | null;
  /** Which student it is, among pages waiting together: until one of them
   * lands, nothing else ties them. */
  student?: string;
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

/** Where a student's next page goes: the pile holding `near`, one of their own
 * pages; with none yet (`near: null`), pile `pile` while it is still empty. */
export type PilePlace = { pile: number; near?: string | null };

/**
 * The pile a page belongs in, by the student's own pages rather than by number:
 * the other device's pages can be merged in while this one is still uploading,
 * and then the same number is another child (SCAN-10). When the pile cannot be
 * told, the page gets one of its own, never someone else's. Pure.
 */
export function pileAt(piles: ScanPage[][], at: PilePlace): { piles: ScanPage[][]; pile: number } {
  if (at.near) {
    const found = piles.findIndex((p) => p.some((x) => x.bodyId === at.near));
    if (found >= 0) return { piles, pile: found };
  } else if (piles[at.pile] && !piles[at.pile].length) return { piles, pile: at.pile };
  return pileForNewStudent(piles);
}

/** `page` added at the end of the student's pile (pileAt). */
export function addToPile(piles: ScanPage[][], at: PilePlace, page: ScanPage): ScanPage[][] {
  const found = pileAt(piles, at);
  return found.piles.map((p, i) => (i === found.pile ? [...p, page] : p));
}

/**
 * Puts a page that uploaded on a retry back where it was: into its student's
 * pile, at its place among that pile's pages. A page from a whole stack is
 * marked as one. A page saved before `near` was recorded goes by its pile's
 * number, or the last pile if that is gone.
 */
export function placeRetriedPage(
  piles: ScanPage[][],
  failed: Pick<FailedPage, "pile" | "index" | "stack" | "near">,
  page: ScanPage,
): ScanPage[][] {
  const found =
    failed.near === undefined
      ? { piles: piles.length ? piles : [[]], pile: Math.min(failed.pile, Math.max(0, piles.length - 1)) }
      : pileAt(piles, failed);
  const next = found.piles.map((pile) => [...pile]);
  const target = next[found.pile];
  const placed = failed.stack ? { ...page, stack: true as const } : page;
  target.splice(Math.min(Math.max(0, failed.index), target.length), 0, placed);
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
  /** Every job sent whose students are not all banked yet (jobsStillOut):
   * batches run three at a time, and `scanId` names only the first. A resume
   * keeps each one's students together and waits on it (planResumedBatches),
   * and the background collector (supabase/migrations/20261222060000) collects
   * only jobs named here or in `scanId`. */
  jobs?: SentJob[];
  /** The questions and answers the run was marked against (keyStamp). */
  key?: string;
};

/** A short fingerprint of what an answer is marked against (questions, answers,
 * reading passage), so a resume can tell the teacher has changed it since. Not
 * the standards, which do not decide what is right, nor the order, which a save
 * and reload can change between questions sharing a number. */
export function keyStamp(a: Assessment): string {
  const marked = questionsForGrading(a)
    .map(({ standard: _s, skill: _k, ...q }) => q)
    .sort((p, q) => (p.id < q.id ? -1 : 1));
  const text = JSON.stringify([marked, passageForGrading(a)]);
  let x = 0x811c9dc5;
  let y = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    x = Math.imul(x ^ text.charCodeAt(i), 0x01000193) >>> 0;
    y = (Math.imul(y, 31) + text.charCodeAt(i)) >>> 0;
  }
  return x.toString(36) + "-" + y.toString(36) + "-" + text.length.toString(36);
}

/** Progress marked against an answer key the teacher has changed since keeps
 * its students and nothing else: the marks in it, and in the jobs it waits on,
 * say what was right under the old key. Those papers are graded again (free:
 * pages are charged once). Progress saved before keys were recorded is used as
 * it always was. */
export function withCurrentKey(progress: ScanProgress, stamp: string): ScanProgress {
  if (!progress.key || progress.key === stamp) return progress;
  return { graded: [], nextBatch: 0, scanId: null, layout: progress.layout, key: stamp };
}

/** The jobs a resume may wait on. Progress saved by a tab running the build
 * before `jobs` existed names one, in `scanId` / `inFlight`. */
export function savedJobs(progress: ScanProgress | null | undefined): SentJob[] {
  if (progress?.jobs) return progress.jobs;
  return progress?.scanId && progress.inFlight?.length ? [{ scanId: progress.scanId, groups: progress.inFlight }] : [];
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
  const jobs = Array.isArray(p.jobs)
    ? p.jobs.filter((j) => typeof j?.scanId === "string" && Array.isArray(j.groups) && j.groups.every((g) => Number.isInteger(g)))
    : undefined;
  return {
    graded: p.graded,
    nextBatch: p.nextBatch as number,
    scanId: typeof p.scanId === "string" ? p.scanId : null,
    ...(layout ? { layout } : {}),
    ...(inFlight ? { inFlight } : {}),
    ...(jobs ? { jobs } : {}),
    ...(typeof p.key === "string" ? { key: p.key } : {}),
  };
}

export type ScanSession = {
  v: 1;
  /** piles[i] is student i's pages in scan order; the last pile is open. */
  piles: ScanPage[][];
  progress: ScanProgress | null;
  /** Graded students waiting for the teacher to confirm whose paper is whose. */
  groups: ResolvedGroup[] | null;
  /** Keys of groups the teacher set aside on the matching screen. */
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

const asStr = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const asStrOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);
const asStrArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const asNum = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);

const OPEN_QUESTIONS = ["repeated", "split", "mixed", "long", "unread", "clash"] as const;

/**
 * One matching row read back from the server, coerced into a safe ResolvedGroup,
 * or null if it points at no pages. A row written by an older app, or half
 * written, must not crash the panel a teacher is standing in front of: the old
 * filter kept a row as long as it had the array fields, so a row with no
 * `detectedName` (or `name`) rode through and threw "Cannot read properties of
 * undefined (reading 'trim')" the moment the matching screen rendered it. Every
 * field the matching screen and splitGroup read is given a safe default here.
 */
function cleanGroup(raw: unknown): ResolvedGroup | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const key = asStr(g.key);
  const pageUploadIds = asStrArr(g.pageUploadIds);
  // A row with no key or no pages can neither be shown nor saved: drop it
  // rather than render an empty, unmatchable row.
  if (!key || !pageUploadIds.length) return null;
  // Every value resolveScannedGroups or a split can set. One missing here comes
  // back from a reload as false, and an open question becomes "a new student".
  const unassigned = OPEN_QUESTIONS.find((q) => q === g.unassigned) ?? false;
  const mixedAt = asNum(g.mixedAt);
  return {
    key,
    pageUploadIds,
    pageIndexes: Array.isArray(g.pageIndexes)
      ? g.pageIndexes.filter((n): n is number => Number.isInteger(n))
      : [],
    detectedName: asStr(g.detectedName),
    confidence: asNum(g.confidence),
    responses: Array.isArray(g.responses) ? (g.responses as ResolvedGroup["responses"]) : [],
    ...(Array.isArray(g.seenFits) ? { seenFits: asStrArr(g.seenFits) } : {}),
    studentId: asStrOrNull(g.studentId),
    name: asStr(g.name),
    candidateIds: asStrArr(g.candidateIds),
    matchConfidence: asNum(g.matchConfidence),
    suggestedId: asStrOrNull(g.suggestedId),
    nameUploadId: asStrOrNull(g.nameUploadId),
    nameBox: g.nameBox && typeof g.nameBox === "object" ? (g.nameBox as ResolvedGroup["nameBox"]) : null,
    unassigned,
    ...(unassigned === "mixed" || unassigned === "long"
      ? {
          ...(Number.isInteger(mixedAt) && mixedAt > 0 && mixedAt < pageUploadIds.length ? { mixedAt } : {}),
          ...(unassigned === "mixed" ? { mixedNames: asStrArr(g.mixedNames) } : {}),
        }
      : {}),
    ...(unassigned === "clash" ? { clashNames: asStrArr(g.clashNames) } : {}),
  };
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
  const groups = Array.isArray(r.groups)
    ? r.groups.map(cleanGroup).filter((g): g is ResolvedGroup => g !== null)
    : null;
  const grading =
    r.grading && typeof r.grading.device === "string" && typeof r.grading.at === "number"
      ? { device: r.grading.device, at: r.grading.at }
      : null;
  const failed = cleanFailed(r.failed);
  const dismissed = failed ? cleanDismissed(r.dismissed, failed) : undefined;
  const session: ScanSession = {
    v: 1,
    ...(failed ? { failed } : {}),
    ...(dismissed ? { dismissed } : {}),
    piles: piles.length ? piles : [[]],
    progress,
    groups: groups && groups.length ? groups : null,
    discarded: Array.isArray(r.discarded)
      ? r.discarded.filter((k): k is string => typeof k === "string")
      : [],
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

/** Whether some OTHER device is grading (or saving) this scan right now. A note
 * dated well ahead comes from a device whose clock is wrong: taken at its word,
 * it would hold the class until this clock caught up. */
export function gradingElsewhere(s: Pick<ScanSession, "grading"> | null, device: string, now: number): boolean {
  if (!s?.grading) return false;
  return s.grading.device !== device && Math.abs(now - s.grading.at) < GRADING_STALE_MS;
}

/**
 * The papers whose match is no longer what it was when a save took them:
 * another student, set aside or taken back, split, or a page undone. `then` is
 * what the save works from, `now` the scan as this device last saw it, `idOf`
 * the student each is being filed under (a new one is given an id meanwhile).
 */
export function changedPapers(
  then: { groups: ResolvedGroup[]; discarded: ReadonlySet<string> },
  now: Pick<ScanSession, "groups" | "discarded"> | null,
  idOf: (g: ResolvedGroup) => string | null = (g) => g.studentId,
): { was: ResolvedGroup; is: ResolvedGroup | null }[] {
  // Nothing to compare with: started over elsewhere, which is not a correction.
  if (!now?.groups) return [];
  const rows = now.groups;
  const out: { was: ResolvedGroup; is: ResolvedGroup | null }[] = [];
  for (const was of then.groups) {
    // By its own key first: the same picture scanned twice keeps one id, so
    // two rows can hold the same pages.
    const alike = rows.filter((g) => g.pageUploadIds.join() === was.pageUploadIds.join());
    const is = alike.find((g) => g.key === was.key) ?? alike[0] ?? null;
    const aside = then.discarded.has(was.key);
    const student =
      !!is &&
      !is.unassigned === !was.unassigned &&
      !is.candidateIds.length === !was.candidateIds.length &&
      is.name.trim() === was.name.trim() &&
      (is.studentId === was.studentId || is.studentId === idOf(was));
    if (!is || now.discarded.includes(is.key) !== aside || (!aside && !student)) out.push({ was, is });
  }
  return out;
}

/** Who is grading or saving, after a merge. Each device speaks for its own note
 * only: another's is what the account says of it, and its own, once taken back
 * here, is not brought back by the account's older copy. Either would hold the
 * class up with nobody working on it. */
function mergeNote(server: ScanSession, local: ScanSession, base: ScanSession | null | undefined, device?: string) {
  if (!device) return server.grading ?? local.grading;
  const own = (s: ScanSession | null | undefined) => (s?.grading?.device === deviceOf(device) ? s.grading : null);
  if (server.grading && !own(server)) return server.grading;
  // Not known here before: another tab of this device wrote it.
  return own(local) ?? (own(base) ? null : server.grading);
}

/**
 * Both devices changed the scan since they last agreed: put them together
 * rather than letting either side's pages vanish. `base` is the version they
 * last agreed on, when this device knows it.
 *
 * Pages: the server's piles are the frame. A page only this device has
 * (photographed while the other device was also adding pages, or offline) is
 * kept: if its pile shares pages with one of the server's piles it joins that
 * student, otherwise it keeps its own pile and goes after them. A page `base`
 * had and one side no longer has was taken out there, and stays out.
 *
 * Grading progress goes to whichever side got further. The matching is merged
 * paper by paper (lib/scan-merge.ts).
 */
export function mergeSessions(
  server: ScanSession,
  local: ScanSession,
  device?: string,
  base?: ScanSession | null,
): ScanSession {
  const idsOf = (s: ScanSession) => new Set(s.piles.flat().map((p) => p.bodyId));
  const [serverIds, localIds] = [idsOf(server), idsOf(local)];
  const gone = new Set(base ? [...idsOf(base)].filter((id) => !serverIds.has(id) || !localIds.has(id)) : []);
  const still = (piles: ScanPage[][]) =>
    piles.map((p) => p.filter((x) => !gone.has(x.bodyId))).filter((p, i) => p.length || !piles[i].length);
  const piles = still(server.piles);
  const localPiles = still(local.piles);
  const openThere = piles[piles.length - 1] ?? [];
  const onServer = new Set(piles.flat().map((p) => p.bodyId));
  for (const pile of localPiles) {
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
  // The open pile is where the next page goes, on both devices. If "Next
  // student" was tapped here, or each device was part-way through a different
  // student, the last pile would be the wrong child for one of them: a new
  // one is opened instead.
  const openHere = localPiles[localPiles.length - 1] ?? [];
  const last = piles[piles.length - 1] ?? [];
  const holds = (pile: ScanPage[], page: ScanPage) => pile.some((p) => p.bodyId === page.bodyId);
  const apart =
    openHere.length > 0 &&
    openThere.length > 0 &&
    !openHere.some((p) => serverIds.has(p.bodyId)) &&
    !openThere.some((p) => localIds.has(p.bodyId));
  if (last.length && (apart || !openHere.length || !holds(last, openHere[openHere.length - 1])) && localPiles.flat().length)
    piles.push([]);

  // "Further" is more students graded. nextBatch counts batches of a plan
  // that differs between runs (planRemainingBatches), so it says nothing
  // across two devices. Either way planResume still checks the pages.
  // Progress `base` had and one side dropped (the class was saved, or is being
  // graded again) is not put back by the side that did not touch it.
  const dropped =
    !!base?.progress &&
    ((!server.progress && !(device && local.grading?.device === deviceOf(device))) ||
      (!local.progress && canonical(server.progress) === canonical(base.progress)));
  const progress = dropped
    ? null
    : !server.progress
      ? local.progress
      : !local.progress
        ? server.progress
        : local.progress.graded.length > server.progress.graded.length ||
            (local.progress.graded.length === server.progress.graded.length &&
              local.progress.nextBatch > server.progress.nextBatch)
          ? local.progress
          : server.progress;
  const side = (s: ScanSession): Matching => ({
    groups: s.groups,
    discarded: s.discarded,
    pageUploadIds: s.pageUploadIds,
  });
  const matching = mergeMatching(base ? side(base) : null, side(server), side(local));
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
    piles: piles.length ? piles : [[]],
    progress: matching.groups ? null : progress,
    ...matching,
    grading: mergeNote(server, local, base, device),
  };
}

/** A page id, short enough to list a whole scan's in a web address. */
export const shortId = (id: string) => id.slice(0, 12);

/**
 * What is left of a scan another device saved or started over: the pages that
 * device had not seen, waiting to be graded, or null when there are none. Its
 * matching goes; it was made with the pages that went. Pure.
 */
export function withoutSeen(state: unknown, seen: Set<string>): ScanSession | null {
  const s = parseSession(state);
  const piles = (s?.piles ?? []).map((p) => p.filter((x) => !seen.has(shortId(x.bodyId)))).filter((p) => p.length);
  if (!s || !piles.length) return null;
  return { ...s, piles, progress: null, groups: null, discarded: [], pageUploadIds: [], grading: null };
}

/** The same scan, whichever device is noted as grading it. */
export function sameScan(a: ScanSession | null, b: ScanSession | null): boolean {
  // Read the way the account's copy is read: a screen always carries its own
  // failed-page list, even empty, and a merge leaves empty ones out.
  const strip = (s: ScanSession | null) => s && { ...(parseSession(s) ?? s), grading: null };
  return canonical(strip(a)) === canonical(strip(b));
}
/** The same pages, students and answers, whatever pages either device could
 * not upload: what grading or saving a class rests on. */
export function sameClass(a: ScanSession | null, b: ScanSession | null): boolean {
  const work = (s: ScanSession | null) => s && { ...s, failed: undefined, dismissed: undefined };
  return sameScan(work(a), work(b));
}

/** Stable text for "has anything changed since we last agreed". */
export function sessionFingerprint(s: ScanSession): string {
  return JSON.stringify(s);
}

/**
 * Whether pages added now must open a pile of their own rather than join the
 * open (last) pile: when a matching is up and every page in that pile is
 * already held by one of its rows -- the pile is a matched student's, and the
 * new pages are another student. If any page in it is outside the matching
 * (a questions-set page waiting for the next grade, the rest of a student
 * whose row an undo removed) the new pages may be more of that same student,
 * a retake say, and join it as before. An empty open pile is simply used.
 */
export function addOpensNewPile(
  piles: Pick<ScanPage, "bodyId">[][],
  groups: Pick<ResolvedGroup, "pageUploadIds">[] | null,
): boolean {
  if (!groups?.length) return false;
  const open = piles[piles.length - 1];
  if (!open?.length) return false;
  const held = new Set(groups.flatMap((g) => g.pageUploadIds));
  return open.every((p) => held.has(p.bodyId));
}

/**
 * Whether a matching row lines up with a run's page list: its pageIndexes and
 * pageUploadIds are the same length, and each index points at that very upload
 * in `runIds`. Every positional operation on a matching (a split, removing an
 * undone page, appending a new student after a reload) is only safe on rows
 * that pass this -- on a row that fails it, an index-based edit moves the
 * wrong page.
 */
export function rowLinesUpWith(
  g: Pick<ResolvedGroup, "pageIndexes" | "pageUploadIds">,
  runIds: readonly string[],
): boolean {
  return (
    g.pageIndexes.length === g.pageUploadIds.length &&
    g.pageIndexes.every((p, i) => runIds[p] === g.pageUploadIds[i])
  );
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
