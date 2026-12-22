"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  ScanLine,
  LoaderCircle,
  Check,
  X,
  Users,
  Camera,
  Images,
  UserPlus,
  Undo2,
  ZoomIn,
  AlertCircle,
  RotateCw,
  Upload,
} from "lucide-react";
import { analyzeRequest, resumeScan, isRetryableAnalyzeError } from "@/lib/analyze-client";
import { uploadFile, type UploadOptions } from "@/lib/upload-client";
import { dropBody, readJson } from "@/lib/utils";
import { splitForClassScan, uprightPage } from "@/lib/image-prep";
import { isLockedPdf, isPdf, keepPdfMark, pdfPageImages, TooManyPdfPages } from "@/lib/pdf-pages";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limit";
import { PAGES_KEPT, describeFailure, useOnline } from "@/lib/connection";
import { announceScanComplete, isOutOfScans, SEE_PLANS } from "@/lib/quota-client";
import { gradeButtonLabel, stackCost } from "@/lib/scan-cost";
import { useTeacher } from "./teacher-context";
import { ScanCamera } from "./scan-camera";
import { PhotoImport } from "./photo-import";
import { ImageViewer } from "./image-viewer";
import { deviceId, tabId, useScanSession } from "./use-scan-session";
import { withSeenFits } from "@/lib/answer-mixups";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  changedPapers,
  gradingElsewhere as heldElsewhere,
  groupLayout,
  pagesWithoutRow,
  keyStamp,
  savedJobs,
  withCurrentKey,
  dismissFailed,
  failedElsewhere,
  isEmptySession,
  parseProgress,
  planResume,
  pileForNewStudent,
  addToPile,
  placeRetriedPage,
  rowLinesUpWith,
  addOpensNewPile,
  type FailedPage,
  type ScanPage,
  type ScanProgress,
  type ScanSession,
} from "@/lib/scan-session";
import { onScanLockFree, takeScanLock } from "@/lib/scan-lock";
import { alignRows, alignRun } from "@/lib/scan-merge";
import { deleteShot, loadShots, markShotFailed, markShotPlace, pagesToPickUp, type HandoffOutcome } from "@/lib/scan-store";
import { compareByLastName } from "@/lib/teacher-classes";
import { Action, Pick, Pill, SectionTitle, Score } from "./teacher-shared";
import { activeQuestions, confirmedGradesAtRisk, alsoFiledTo, foldWritingStudent, preparationGaps, withCreatedWritingStudents, writingRowSaved } from "@/lib/teacher-workflow";
import { ConfirmRescan } from "./confirm-reread";
import { classroomColors, reconcileEvidence } from "@/lib/teacher-data";
import { isWritingAssessment } from "@/lib/ela";
import {
  applyScannedGroups,
  groupPagesByCapture,
  groupPagesByName,
  sameFirstNameSplit,
  withRetry,
  gradeInBatches,
  keepOtherClassStudents,
  mapLimit,
  rosterMatchCount,
  mergeNameReads,
  NAME_CONCURRENCY,
  GRADE_CONCURRENCY,
  planNameBatches,
  planScanBatches,
  jobsStillOut,
  planResumedBatches,
  groupMixedPiles,
  namePilesFor,
  MAX_PAGES_PER_STUDENT,
  resolveScannedGroups,
  ungradedReservations,
  type GradedGroup,
  type ScanBatch,
  type NameBox,
  type PageName,
  type ResolvedGroup,
} from "@/lib/teacher-class-scan";
import type { Assessment, Student, StudentResponse, Workspace } from "@/lib/teacher-types";
import { logAppEvent } from "@/lib/app-events-client";

// A whole class set in one batch: Ricky's class is 36 students at up to 5 pages
// each, so 80 stopped him short. Grading and the name pass are both batched (12
// at a time), and the in-app camera keeps only each page's JPEG bytes plus a
// 96px thumbnail -- never a decoded full bitmap -- and mirrors them to
// IndexedDB; the draft and scan session store upload ids, not image data. All
// of that scales linearly, so 180 pages cost more batches, not a bigger
// anything. The camera now says when the limit is reached instead of letting a
// teacher overshoot and be turned away at the end.
const MAX_PAGES = 180;

/**
 * Where an in-progress scan is kept so a phone can survive itself.
 *
 * Scanning a class set takes a while, and a phone will happily sleep, reload
 * the tab or be swapped away from halfway through. The photographs themselves
 * are safe the moment they upload -- it is the grouping that only ever lived in
 * this component, and losing that is worse than losing the photos: the pages
 * are still on the server with nobody able to say whose they are. Keyed per
 * assessment so two assessments scanned in the same sitting do not collide.
 */
/** A page that never uploaded, by name: all that is left of it after a reload. */
type LostPage = { key: string; label: string };
const lostKey = (assessmentId: string, tab: string) => "tbf.scan-lost." + assessmentId + "." + tab;
function readLostPages(assessmentId: string, tab: string): LostPage[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(lostKey(assessmentId, tab)) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter((p) => typeof p?.key === "string" && typeof p?.label === "string").map(({ key, label }) => ({ key, label }))
      : [];
  } catch {
    return [];
  }
}
function writeLostPages(assessmentId: string, tab: string, pages: LostPage[]) {
  try {
    if (pages.length) sessionStorage.setItem(lostKey(assessmentId, tab), JSON.stringify(pages));
    else sessionStorage.removeItem(lostKey(assessmentId, tab));
  } catch {
    // Storage refused: the failed page is still listed until a reload.
  }
}

const draftKey = (assessmentId: string) => "tbf.scan-draft." + assessmentId;

/** A scan in progress: the pages grouped so far, and the grading job started
 * from them, if it got that far. Shared with the account copy. */
type Progress = ScanProgress;
type Draft = { piles: Page[][]; progress?: Progress | null; savedAt?: number };

/**
 * How long an abandoned scan is worth offering back.
 *
 * The pages a draft points at are deleted on the retention schedule whether or
 * not anyone came back for them, so a draft outlives its own uploads. Offering
 * a teacher a month-old half-scan whose photographs no longer exist wastes
 * their time and fails confusingly. Comfortably longer than anyone's grading
 * session and comfortably shorter than the retention window.
 */
const DRAFT_LIFETIME = 7 * 24 * 60 * 60 * 1000;

/** localStorage is an external store, so it is read as one: a server snapshot
 * of null, a client snapshot of the raw string, and a subscription so a scan
 * continued in another tab is noticed rather than silently overwritten. Reading
 * it this way keeps the draft derived instead of copied into state through an
 * effect, which is what docs/url-derived-state.md asks for. */
function subscribeToDraft(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function parseDraft(raw: string | null): Draft | null {
  try {
    if (!raw) return null;
    const stored = JSON.parse(raw);
    // Drafts written before grading jobs were remembered are a bare array.
    const parsed = Array.isArray(stored) ? stored : stored?.piles;
    const progress = Array.isArray(stored) ? null : (stored?.progress ?? null);
    const savedAt = Array.isArray(stored) ? null : stored?.savedAt;
    if (!Array.isArray(parsed)) return null;
    // Older than the pages it refers to, so there is nothing useful left in it.
    if (typeof savedAt === "number" && Date.now() - savedAt > DRAFT_LIFETIME)
      return null;
    // Trust nothing that comes back: a half-written or hand-edited draft should
    // be dropped, not crash the panel a teacher is standing in front of.
    const piles = parsed
      .filter(Array.isArray)
      .map((pile) =>
        pile.filter(
          (page: unknown): page is Page =>
            !!page &&
            typeof (page as Page).bodyId === "string" &&
            typeof (page as Page).key === "string",
        )
        // Drafts saved before pages were counted carry no count. A photograph
        // is one page, which is what all of them were.
        .map((page: Page) => ({ ...page, pages: page.pages ?? 1 })),
      );
    if (!piles.some((pile) => pile.length)) return null;
    const usable = parseProgress(progress);
    return { piles, progress: usable };
  } catch {
    return null;
  }
}

const EMPTY: Page[][] = [[]];

/** One uploaded page: the whole upright page for grading, and a smaller copy
 * of its top part for reading the name (`stripId`, named for the band it used
 * to be so older drafts keep working). Shared with the account copy. */
type Page = ScanPage;

/**
 * The handwritten name, cropped out of the name area the name pass read.
 *
 * The box is where the model said the name was; it is padded a little, since
 * a box drawn tight around handwriting tends to clip the tails of letters.
 * Until the picture has loaded -- or when there is no box -- the whole name area
 * is shown, which is still the top of the page and still has the name on it.
 */
function NameCrop({
  src,
  box,
  onOpen,
}: {
  src: string;
  box: NameBox | null;
  onOpen: () => void;
}) {
  // The picture's own width / height, known once it has loaded.
  const [ratio, setRatio] = useState<number | null>(null);
  const pad = 0.04;
  const crop =
    box && ratio
      ? (() => {
          const x = Math.max(0, box.x - pad);
          const y = Math.max(0, box.y - pad);
          return {
            x,
            y,
            w: Math.min(1, box.x + box.width + pad) - x,
            h: Math.min(1, box.y + box.height + pad) - y,
          };
        })()
      : null;
  return (
    <button
      type="button"
      className="name-crop"
      onClick={onOpen}
      aria-label="Enlarge the name as written on the page"
      style={crop && ratio ? { aspectRatio: String((crop.w * ratio) / crop.h) } : undefined}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="The name as written on the page"
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth && img.naturalHeight)
            setRatio(img.naturalWidth / img.naturalHeight);
        }}
        style={
          crop
            ? {
                width: 100 / crop.w + "%",
                maxWidth: "none",
                transform:
                  "translate(" + -crop.x * 100 + "%, " + -crop.y * 100 + "%)",
              }
            : undefined
        }
      />
    </button>
  );
}

/**
 * Scanning a whole class's work for one assessment.
 *
 * Pages are collected into one pile per student, and the teacher decides where
 * a pile ends by tapping "next student". That boundary matters more than it
 * looks: a student's pages have to be graded together, in one request, or each
 * page is marked against the whole answer key on its own and every question
 * that lives on another page comes back blank. That is exactly what happened to
 * a pilot teacher -- a ten-question test across two pages, photographed a page
 * at a time, came back "5 of 10 blank" for every student, with both pages read
 * perfectly.
 *
 * Grouping by the name the AI reads off each page is kept for a stack that
 * arrives all at once (a desktop scanner's output), but a boundary the teacher
 * drew is a fact and a boundary read off a name line is a guess, so the
 * student-by-student flow is the one offered first.
 */
export function ClassScanPanel({
  assessment: a,
  onUseSingle,
  onCameraControl,
}: {
  assessment: Assessment;
  /** A writing test only: switch to the one-student-at-a-time panel, kept as
   * the secondary option. Given, this panel is the writing class set; absent,
   * it is the math/reading class set (unchanged). */
  onUseSingle?: () => void;
  /** The page header's "+ Add student work" opens this panel's camera in one
   * tap WHEN the panel is mounted and ready -- and nothing is ever remembered.
   * The panel hands the parent an opener plus a live readiness `state`; the
   * parent calls the opener only while `state === "ready"`, and otherwise just
   * navigates here. There is no stored request, counter or ack: a tap that
   * cannot be honoured at the instant it happens is dropped in favour of
   * navigating, never queued, deferred or replayed. Three review rounds of
   * camera bugs all traced to replaying a stored tap; this removes the store.
   * The panel re-reports whenever readiness changes, and reports `null` on
   * unmount so a stale opener is never called. */
  onCameraControl?: (
    control: { state: "ready" | "blocked" | "unready" | "loading"; open: () => void } | null,
  ) => void;
}) {
  const { w, classroom, students, save, saveWriting, latestSaved, reload, busy, aiReady } = useTeacher();
  // An ELA writing test scores each student's essay against a rubric, not an
  // answer key. The whole scan-match-session-reserve machinery is identical; a
  // few steps branch (reserve mode, the grading call, the save), marked
  // `writing` below (review of PR #218). Per-student page cap matches the
  // one-student writing panel (the grading request holds one essay).
  const writing = isWritingAssessment(a);
  // Whether a scan row's pages count as already graded -- the test
  // pagesWithoutRow uses to decide which pages to keep for the next grading
  // and which to leave behind. Writing rows carry no `responses` (their scores
  // live on the assessment, keyed to rubric traits), so the math default would
  // read every scored essay as ungraded; writing passes a test against the
  // saved assessment instead (B2).
  const rowSaved = writing
    ? (g: Pick<ResolvedGroup, "key" | "pageUploadIds" | "responses" | "name" | "studentId">) =>
        !!g.studentId && writingRowSaved(a, g.studentId, g.pageUploadIds)
    : undefined;
  const WRITING_PAGES_PER_STUDENT = 12;
  const online = useOnline();
  const [scanning, setScanning] = useState(false);
  const [adding, setAdding] = useState(false);
  // Camera students still queued or uploading in the background. Counted as
  // busy: the Grade button waits for them, and nothing else adds pages
  // meanwhile.
  const [pendingUploads, setPendingUploads] = useState(0);
  // Pages that still failed to upload after uploadFile's own retries. The rest
  // of the batch carries on; each of these waits here with a Retry button,
  // remembering which student's pile it belongs in and where. Not kept in the
  // draft: a photo cannot be saved to the browser's storage. A page from the
  // in-app camera also keeps the camera's saved copy, flagged failed, so a
  // reload brings it back here (#188 review) and grading still waits on it.
  const [failedPages, setFailedPages] = useState<FailedPage[]>([]);
  // Pages from the file picker that had not uploaded when this tab was
  // reloaded. The file itself is gone with the reload (only camera pages keep
  // a saved copy), so the teacher is told which pages are missing and grading
  // waits until they have dealt with it -- the page used to vanish without a
  // word and its student was graded short (22 Dec 2026).
  const [lostPages, setLostPages] = useState<LostPage[]>([]);
  const lostRead = useRef(false);
  // Picked files on their way up. Written down as they start, so a reload in
  // the middle of an upload names them too, not only the ones that had failed.
  const [onTheWay, setOnTheWay] = useState<LostPage[]>([]);
  /** Notes `files` as on their way; the result marks file i as arrived. */
  function noteOnTheWay(files: File[]): (() => void)[] {
    const pages = files.map((f) => ({ key: crypto.randomUUID(), label: f.name || "Page" }));
    setOnTheWay(pages);
    return pages.map((p) => () => setOnTheWay((have) => have.filter((x) => x.key !== p.key)));
  }
  const [status, setStatus] = useState("");
  // piles[i] is student i's pages, in the order they were scanned. There is
  // always an open pile at the end for the student being scanned right now.
  // The saved draft, derived from storage rather than copied into state, plus
  // whatever this sitting has changed on top of it. `edited === null` means
  // nothing has been touched yet, so what is on screen is purely the draft.
  const savedRaw = useSyncExternalStore(
    subscribeToDraft,
    () => localStorage.getItem(draftKey(a.id)),
    () => null,
  );
  const saved = useMemo(() => parseDraft(savedRaw), [savedRaw]);
  const [edited, setEdited] = useState<Page[][] | null>(null);
  const [progressOverride, setProgressOverride] = useState<{ value: Progress | null } | null>(null);
  const piles = edited ?? saved?.piles ?? EMPTY;
  const restored = !!saved && edited === null;
  // How far grading got, and any batch still running. Kept in the draft so an
  // interrupted class set resumes where it stopped instead of being paid for
  // twice.
  const progress = progressOverride ? progressOverride.value : (saved?.progress ?? null);
  const setProgress = (value: Progress | null) => setProgressOverride({ value });
  function setPiles(update: Page[][] | ((prev: Page[][]) => Page[][])) {
    setEdited((prev) => {
      const current = prev ?? saved?.piles ?? EMPTY;
      return typeof update === "function" ? update(current) : update;
    });
  }
  const [pageUploadIds, setPageUploadIds] = useState<string[]>([]);
  const [groups, setGroups] = useState<ResolvedGroup[] | null>(null);
  const [discarded, setDiscarded] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  // Photos the teacher picked to import, waiting on the fix-the-split screen.
  const [importFiles, setImportFiles] = useState<File[] | null>(null);
  // The picture open full screen on the matching screen, if any.
  const [viewing, setViewing] = useState<{ src: string; alt: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const stack = useRef<HTMLInputElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const prep = preparationGaps(a);

  // Grading that was already under way when the teacher left. Picked up from
  // where it stopped: batches already graded are not sent again, and a batch
  // still running on the provider's side is waited on rather than repeated,
  // because that one has already been billed.
  const resumeRef = useRef(false);

  // ---- Keeping the phone and the computer in step -------------------------
  // The scan is saved to the teacher's account as it goes (use-scan-session),
  // so a scan started on one device shows on the other, partway through
  // included. The localStorage draft below stays as this device's backup.
  //
  // `remoteGrading` is another device's "I am grading this" note, kept so this
  // device neither grades the same stack again nor erases the note when it
  // saves. `gradingAt` is this device's own note, refreshed while it grades.
  const [device] = useState(deviceId);
  // This tab's failed-page count is kept under its own key, so two tabs on
  // one device never overwrite each other's (review of #194).
  const [failedKey] = useState(() => device + "/" + tabId());
  const [dismissing, setDismissing] = useState(false);
  // "Start over" throws away every scanned page, the names matched to them, and
  // the copy on the account -- so it clears on the teacher's other devices too.
  // It used to do all of that from a single tap with nothing asked.
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [remoteGrading, setRemoteGrading] = useState<ScanSession["grading"]>(null);
  // Pages that did not upload on the teacher's other devices (review of
  // #188): grading waits on them as on this device's own.
  const [remoteFailed, setRemoteFailed] = useState<Record<string, string[]>>({});
  // Other devices' pages the teacher left out from here, by page.
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [gradingAt, setGradingAt] = useState(0);
  // When this panel last let go of a class it had claimed: a note of this
  // device up to then is its own, a later one another tab's.
  const [letGoAt, setLetGoAt] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  // Scoring a class set of essays takes minutes: noted like grading, so the
  // other device does not score them too.
  const working = scanning || saving;
  useEffect(() => {
    if (!working) return;
    const beat = () => setGradingAt(Date.now());
    const first = setTimeout(beat, 0);
    const t = setInterval(beat, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [working]);
  // This tab's own pages are never another device's (review of #194).
  const ownFailed = useMemo(
    () => [...failedPages.map((f) => f.key), ...lostPages.map((f) => f.key)],
    [failedPages, lostPages],
  );
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => {
      if (!live) return;
      lostRead.current = true;
      const lost = readLostPages(a.id, failedKey);
      if (lost.length) setLostPages(lost);
    });
    return () => {
      live = false;
    };
  }, [a.id, failedKey]);
  useEffect(() => {
    if (!lostRead.current) return;
    writeLostPages(a.id, failedKey, [
      ...lostPages,
      ...onTheWay,
      ...failedPages.filter((f) => !f.shotId).map(({ key, label }) => ({ key, label })),
    ]);
  }, [a.id, failedKey, failedPages, lostPages, onTheWay]);
  const session = useMemo<ScanSession | null>(() => {
    const s: ScanSession = {
      v: 1,
      piles,
      progress,
      groups,
      discarded: [...discarded].sort(),
      pageUploadIds: groups ? pageUploadIds : [],
      grading: null,
      // Every other device's failed pages as last seen, and this tab's own,
      // by page key (the same page is the same page however many tabs say so).
      failed: { ...remoteFailed, [failedKey]: ownFailed },
      dismissed,
    };
    if (isEmptySession(s)) return null;
    return s;
  }, [piles, progress, groups, discarded, pageUploadIds, remoteFailed, dismissed, failedKey, ownFailed]);
  const otherFailed = failedElsewhere({ failed: { ...remoteFailed, [failedKey]: ownFailed }, dismissed }, failedKey);
  /** Shows what the other device saved. `null` means it saved the class or
   * started over, so this device clears too -- without releasing the pages,
   * which the other device already settled. */
  function applyRemote(next: ScanSession | null) {
    setRemoteGrading(next?.grading ?? null);
    setRemoteFailed(Object.fromEntries(Object.entries(next?.failed ?? {}).filter(([d]) => d !== failedKey)));
    setDismissed(next?.dismissed ?? []);
    setEdited(next ? next.piles : EMPTY);
    setProgress(next?.progress ?? null);
    setGroups(next?.groups ?? null);
    setDiscarded(new Set(next?.discarded ?? []));
    setPageUploadIds(next?.pageUploadIds ?? []);
    // Rebuild the run behind a restored matching so adding or undoing a page
    // keeps working after a reload (or a handoff from the other device), not
    // only in the session that first graded it -- the matching must survive
    // those operations even when it came back from the server, not just while
    // it sits in memory. The run's page order is the saved pageUploadIds; the
    // per-page name reads are not persisted (not needed again once matched), so
    // names start empty and the strip ids null -- enough to append a new
    // student's row and to drop an undone page's slot. Only when there is no
    // live run already: a poll that echoes this device's own freshly graded
    // matching must not replace its richer run (which a split still needs).
    //
    // And only when every restored row lines up with that page order: each
    // row's pageIndexes must point, position by position, at its own
    // pageUploadIds in the saved list (the same test belongsToRun applies). A
    // matching that came back misaligned -- an older app's row, a half-written
    // one, a merge from the other device that changed one list and not the
    // other -- gets no run, so add and undo leave it alone (the added page
    // waits outside any row, kept for the next grading) rather than shift
    // indexes that already point at the wrong page.
    const restoredGroups = next?.groups ?? null;
    const restoredIds = next?.pageUploadIds ?? [];
    if (!restoredGroups) {
      shownRunRef.current = null;
      setShownRun(null);
    } else if (
      !shownRunRef.current &&
      restoredIds.length &&
      restoredGroups.every((g) => rowLinesUpWith(g, restoredIds))
    ) {
      const run = { names: [], ids: restoredIds, nameIds: restoredIds.map(() => null) };
      shownRunRef.current = run;
      setShownRun(run);
    } else if (shownRunRef.current && restoredIds.length) {
      const run = alignRun(shownRunRef.current, restoredIds);
      if (run !== shownRunRef.current) {
        shownRunRef.current = run;
        setShownRun(run);
      }
    }
    resumeRef.current = false;
  }
  // Asleep long enough for the other device to take the class over: its note
  // stays, and this device stops at its next check.
  const takenOverNow = saving && now > 0 && heldElsewhere({ grading: remoteGrading }, device, now);
  const sync = useScanSession({
    assessmentId: a.id,
    device,
    failedKey,
    session: useMemo(
      () =>
        session && {
          ...session,
          // This device's own note while it grades; otherwise keep the other
          // device's, so saving here never erases it. A note of its own that
          // came back with a merge is not kept once the work has ended.
          // One this panel did not write is another tab's, or a save still
          // running from before the teacher left this page and came back.
          grading:
            working && gradingAt && !takenOverNow
              ? { device, at: gradingAt }
              : remoteGrading?.device === device && remoteGrading.at <= letGoAt
                ? null
                : remoteGrading,
        },
      [session, working, gradingAt, letGoAt, takenOverNow, remoteGrading, device],
    ),
    apply: applyRemote,
    // Also while the camera is open or a student is still uploading: the piles
    // now change under the camera (background upload), and the other
    // device's copy must not replace them mid-way.
    paused: adding || scanning || saving || cameraOpen || pendingUploads > 0,
    // Its matching was saved there: a page still being added here goes up by
    // itself. Pages being graded here were not in it, and go up whole.
    closing: saving || (!scanning && !!groups),
  });
  // ---- The page header's "+ Add student work" -----------------------------
  // No stored request, counter or ack. This panel hands the parent an opener
  // and a live readiness `state`; the header either opens the camera now (when
  // ready) or navigates here and holds that one tap in a ref for at most 3s,
  // dropped on any other touch or key press (`pendingCameraTap` in
  // teacher-assessments.tsx, Michael 14 Dec 2026). Past that, a tap is dropped
  // in favour of navigating -- never queued or replayed. (Replaying a stored tap caused three rounds of camera bugs: a
  // stranded tap inherited by the wrong test, a tap honoured after the teacher
  // closed the camera, a note that never cleared. Removing the store removes
  // the whole family.)
  //
  // `groups` is trustworthy as "is a matching screen already up?" only once the
  // scan session has reported back; until then readiness is "loading" and the
  // header navigates rather than open the shutter over an unresolved matching
  // screen.
  const sessionReady = sync.loaded || !sync.synced;
  // Any matching, even one emptied to [] by undoing its only page, counts:
  // the scan-step camera button renders only while `groups` is null, so with
  // [] this panel shows no camera button and the header's must stay (review of
  // the one-button change, 15 Dec 2026).
  const matchingUp = !!groups;
  const cameraControlState: "ready" | "blocked" | "unready" | "loading" = !prep.ready
    ? "unready"
    : !sessionReady
      ? "loading"
      : matchingUp
        ? "blocked"
        : "ready";
  // A direct imperative open, stable across renders: the header calls it only
  // while the state it was last handed is "ready", so it never opens blind.
  const openCameraNow = useCallback(() => setCameraOpen(true), []);
  // Report readiness up whenever it changes, and clear it on unmount so a stale
  // opener is never called. This is a prop callback inside an effect (allowed
  // in this error-level file), not setState in this component.
  useEffect(() => {
    onCameraControl?.({ state: cameraControlState, open: openCameraNow });
    return () => onCameraControl?.(null);
  }, [cameraControlState, openCameraNow, onCameraControl]);
  // Another tab of this browser is grading this test (lib/scan-lock.ts).
  const [otherTab, setOtherTab] = useState(false);
  const gradingElsewhere =
    otherTab ||
    (now > 0 && heldElsewhere({ grading: remoteGrading }, device, now));
  // A row changed here now would not be in what is being saved.
  const rowsLocked = saving || gradingElsewhere;
  const elsewhere = otherTab ? "in another tab" : "on your other device";
  // Leaving the screen mid-grade hands the grading note back, so the device the
  // teacher moves to resumes at once rather than waiting out the stale window
  // (Ricky: "leaving the grading screen stops grading"). Read through refs so
  // the unmount-only cleanup always sees the current state and release fn.
  const scanningRef = useRef(scanning);
  const releaseRef = useRef(sync.releaseGrading);
  // The latest gradeCaptured, for the "Grade again" toast, whose action
  // outlives the render that created it.
  const gradeCapturedRef = useRef<(fresh?: boolean) => Promise<void>>(async () => {});
  // Rows already on the matching screen (here or from the other device): the
  // "Grade again" prompt must not re-grade over them.
  const groupsRef = useRef(false);
  // The rows themselves, for appendMatching, which reads them after an await.
  const groupsListRef = useRef<ResolvedGroup[] | null>(null);
  // Whether a save is running, for the add paths, which can run from a queue
  // (camera students) after the render that started them.
  const savingRef = useRef(false);
  useEffect(() => {
    scanningRef.current = scanning;
    releaseRef.current = sync.releaseGrading;
    gradeCapturedRef.current = gradeCaptured;
    groupsRef.current = !!groups;
    groupsListRef.current = groups;
    savingRef.current = saving;
  });
  // This tab's grading lock (lib/scan-lock.ts), let go when the panel closes:
  // coming back to it in this tab is not "another tab".
  const lockRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    // A save runs to its end after the panel closes, and lets go itself: let go
    // here, and a second tap after coming back scored every essay again.
    if (!scanningRef.current) return;
    releaseRef.current();
    lockRef.current?.();
  }, []);
  // What the run in progress has managed so far, so a failure part-way can
  // still put it on screen rather than stranding work already paid for.
  const partial = useRef<{
    pageGroups: number[][];
    names: PageName[];
    ids: string[];
    nameIds: (string | null)[];
    graded: GradedGroup[];
    stackIds: Set<string>;
  } | null>(null);
  // The name reads behind the rows on the matching screen, so a row can be
  // split and re-graded there (#125 follow-up a).
  const [shownRun, setShownRun] = useState<{ names: PageName[]; ids: string[]; nameIds: (string | null)[] } | null>(null);
  // Mirrors shownRun for appendMatching: several camera students can be handed
  // over in one burst (onFinish fans out queueCameraStudent), and each needs to
  // append onto the run the one before it just extended, before React has
  // re-rendered. The ref is updated synchronously as each append lands, and
  // kept in step with the state for every other change to the run.
  const shownRunRef = useRef(shownRun);
  useEffect(() => {
    shownRunRef.current = shownRun;
  }, [shownRun]);
  const [splitting, setSplitting] = useState<string | null>(null);
  // The students whose confirmed grades this save would replace, while the
  // teacher is asked what to do (G5); null when not asking.
  const [askRescan, setAskRescan] = useState<string[] | null>(null);
  useEffect(() => {
    // Not while the other device is grading this same stack: it would read the
    // names and send the pages a second time. Once its note goes stale (the
    // phone slept, the tab closed) this device picks the scan up.
    if (!progress || scanning || groups || resumeRef.current || gradingElsewhere) return;
    resumeRef.current = true;
    void gradeCaptured(false, true);
  }, [progress, scanning, groups, gradingElsewhere]);
  // The other tab finished, or was closed part-way: this one may go on, once
  // what the other tab did has had time to reach the account and this screen.
  useEffect(() => {
    if (!otherTab) return;
    let settle: ReturnType<typeof setTimeout>;
    const stop = onScanLockFree(a.id, () => {
      settle = setTimeout(() => {
        resumeRef.current = false;
        setOtherTab(false);
      }, 5000);
    });
    return () => {
      stop();
      clearTimeout(settle);
    };
  }, [otherTab, a.id]);


  // Keep the draft in step with the piles, including emptying it once the
  // scan has been graded and saved.
  useEffect(() => {
    try {
      if (piles.some((pile) => pile.length))
        localStorage.setItem(
          draftKey(a.id),
          JSON.stringify({ piles, progress, savedAt: Date.now() }),
        );
      else localStorage.removeItem(draftKey(a.id));
    } catch {
      // A browser refusing storage is not a reason to stop a teacher scanning.
    }
  }, [a.id, piles, progress]);

  const captured = piles.flat();
  const busyScanning = scanning || adding || pendingUploads > 0;
  // Body uploads this teacher has already paid for in this session. Pages
  // added after a reservation are priced as new, which is what they are.
  const [paidIds, setPaidIds] = useState<Set<string>>(() => new Set());
  // Counted from what the server said each upload was, so a five-page PDF
  // costs five and says so. paidPages is what this stack has already been
  // charged for, which is everything once a run has been reserved.
  const paidPages = useMemo(
    () =>
      captured.reduce(
        (sum, page) => sum + (paidIds.has(page.bodyId) ? (page.pages ?? 1) : 0),
        0,
      ),
    [captured, paidIds],
  );
  const cost = useMemo(
    () => stackCost(captured.map((page) => page.pages ?? 1), paidPages),
    [captured, paidPages],
  );

  async function upload(file: File, options?: UploadOptions) {
    const d = await uploadFile(file, options);
    return { id: d.id, pages: Number(d.pages) || 1, bytes: Number(d.size) || 0 };
  }

  /**
   * Straighten the page, and upload it whole for grading plus a reduced copy
   * of its top part for the name pass. Nothing is cut off the graded page: the
   * old 18% name band could hold the first question on a phone photo. See
   * docs/student-data-flow.md section 4 for what each request now carries.
   */
  async function preparePage(raw: File, options?: UploadOptions): Promise<Omit<Page, "key" | "label">> {
    // A phone records its rotation in EXIF instead of rotating the pixels, so a
    // page shot in portrait arrives sideways. Straighten first: the name area is
    // the top of an upright page, which is only the top once rotated.
    const page = await uprightPage(raw);
    const split = await splitForClassScan(page);
    if (!split) {
      // A PDF, or a browser that could not do the work. Grade the whole page and
      // read no name from it; the teacher names that pile.
      const whole = await upload(await keepPdfMark(page, raw), options);
      return { bodyId: whole.id, stripId: null, pages: whole.pages, bytes: whole.bytes };
    }
    const body = await upload(await keepPdfMark(split.page, raw), options);
    // The name area is uploaded too, but it is never reserved and never
    // charged: it is the top of a page the teacher is already paying for.
    // Charging per upload rather than per page would bill this class set twice.
    const strip = await upload(await keepPdfMark(split.nameArea, raw), options);
    return { bodyId: body.id, stripId: strip.id, pages: body.pages, bytes: body.bytes };
  }

  /** A page that still failed after uploadFile's retries: it waits with a
   * Retry button, remembering its student's pile and its place in it. */
  function pageFailed(
    file: File,
    pile: number,
    index: number,
    stack: boolean,
    error: unknown,
    shotId?: string,
    /** FailedPage's `near` and `student`. */
    place: { near?: string | null; student?: string } = {},
  ) {
    const label = file.name || "Page";
    if (shotId) void markShotFailed(shotId, { pile, index, label, ...place }).catch(() => {});
    setFailedPages((f) => [
      ...f,
      {
        key: shotId ?? crypto.randomUUID(),
        file,
        label,
        pile,
        index,
        ...place,
        ...(stack ? { stack: true as const } : {}),
        reason: describeFailure(error, "It couldn't be uploaded.", PAGES_KEPT),
        ...(shotId ? { shotId } : {}),
      },
    ]);
  }

  /** A student whose first pages failed has a page up at last: the ones still
   * waiting belong beside it, whatever number their pile has by then. */
  function nowBeside(student: string | undefined, bodyId: string) {
    if (!student) return;
    setFailedPages((all) =>
      all.map((f) => {
        if (f.near !== null || f.student !== student) return f;
        const { pile, index, label } = f;
        if (f.shotId) void markShotFailed(f.shotId, { pile, index, label, near: bodyId, student }).catch(() => {});
        return { ...f, near: bodyId };
      }),
    );
  }

  /** A failed page is done with -- its Retry landed, or the teacher left it
   * out: off the list, and its saved camera copy goes with it. */
  function dropFailed(failed: FailedPage) {
    setFailedPages((f) => f.filter((x) => x.key !== failed.key));
    if (failed.shotId) void deleteShot(failed.shotId).catch(() => {});
  }

  /** Every failed page dropped at once (a fresh batch), saved copies too. */
  function clearFailed() {
    for (const f of failedPages) if (f.shotId) void deleteShot(f.shotId).catch(() => {});
    setFailedPages([]);
    setLostPages([]);
  }

  // After a reload: camera pages handed over and not landed are still in the
  // camera's saved copy. They come back here, in their student's pile, and
  // grading waits on them -- the camera never offers a page held here. One
  // that failed after its retries waits with Retry; one that was still
  // uploading when the tab closed (review of #188) is tried again at once,
  // checking the server first (recoverFirst) and the piles for the same file.
  const retryRef = useRef<(f: FailedPage) => Promise<void>>(async () => {});
  useEffect(() => {
    let live = true;
    void loadShots(a.id)
      .then(async (all) => {
        if (!live) return;
        const held = new Set(failedNow.current.map((f) => f.shotId).filter((id): id is string => !!id));
        const back = pagesToPickUp(all, held).map((shot): FailedPage & { uploading: boolean } => {
          const place = shot.failedAt ?? shot.placeAt;
          const label = place?.label ?? "Page";
          return {
            key: shot.id,
            file: new File([shot.blob], label, { type: "image/jpeg" }),
            label,
            pile: place?.pile ?? -1,
            index: place?.index ?? 0,
            ...(place && place.near !== undefined ? { near: place.near, student: place.student } : {}),
            ...(place ? {} : { cameraGroup: shot.group }),
            reason: shot.failed
              ? "It didn't upload after three tries."
              : "It was still uploading when the page was closed.",
            shotId: shot.id,
            uploading: !shot.failed,
          };
        });
        if (!back.length) return;
        setFailedPages((have) => [...have, ...back.map(({ uploading: _u, ...f }) => (void _u, f))]);
        for (const f of back) {
          if (!f.uploading || !live) continue;
          // Let the last retry's "done" render first: retryPage waits while busy.
          await new Promise((r) => setTimeout(r, 50));
          await retryRef.current(f);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [a.id]);

  // A camera student that had no pile when the tab reloaded, and its first page
  // to land: its other pages join that one student.
  const newStudents = useRef(new Map<number, string>());

  /** Try a failed page again; on success it goes back where it was. */
  async function retryPage(failed: FailedPage) {
    // Not during a save: the save keeps what it read from the piles as it
    // started and then replaces them, so a page retried in meanwhile landed
    // and was wiped (second review of #227). The button is disabled too.
    if (busyScanning || savingRef.current) return;
    setAdding(true);
    setStatus("Uploading " + failed.label + "…");
    try {
      // recoverFirst: an earlier try may have stored it after all.
      const prepared = await preparePage(failed.file, { recoverFirst: true });
      // The same file is in a pile already (it landed just before the tab
      // closed, on this device or the other): placing it again would give
      // that student the page twice. One upload row per identical file
      // (#176), so the same file is the same body id.
      if (pilesNow.current.some((pile) => pile.some((p) => p.bodyId === prepared.bodyId))) {
        dropFailed(failed);
        return;
      }
      const group = failed.pile < 0 && failed.near === undefined ? (failed.cameraGroup ?? -1) : null;
      const place: FailedPage =
        group === null ? failed : { ...failed, near: newStudents.current.get(group) ?? null, index: MAX_PAGES };
      if (group !== null && !place.near) {
        newStudents.current.set(group, prepared.bodyId);
        // The student's other waiting pages now have a place, after a reload too.
        for (const other of failedNow.current)
          if (other.cameraGroup === group && other.key !== failed.key && other.shotId)
            void markShotPlace(other.shotId, { pile: -1, index: MAX_PAGES, label: other.label, near: prepared.bodyId }).catch(() => {});
      }
      const page = { key: failed.key, label: failed.label, ...prepared };
      setPiles((p) => {
        const base = place.near === undefined && place.pile >= p.length ? pileForNewStudent(p).piles : p;
        return placeRetriedPage(base, place, page);
      });
      if (failed.near === null) nowBeside(failed.student, page.bodyId);
      dropFailed(failed);
    } catch (e) {
      toast.error(describeFailure(e, failed.label + " still couldn't be uploaded. Try again in a moment."));
    } finally {
      setAdding(false);
      setStatus("");
    }
  }

  retryRef.current = retryPage;
  const failedNow = useRef(failedPages);
  useEffect(() => {
    failedNow.current = failedPages;
  }, [failedPages]);

  function canAccept(count: number) {
    if (captured.length + count <= MAX_PAGES) return true;
    toast.error("Scan up to " + MAX_PAGES + " pages at a time, then grade and start another batch.");
    return false;
  }

  function ready() {
    if (!prep.ready) {
      toast.error(
        writing
          ? "Set up the writing rubric before scanning student work."
          : "Confirm the standards and answer key before scanning student work.",
      );
      return false;
    }
    if (!aiReady) {
      toast.error("Scanning a whole class needs the AI connection.");
      return false;
    }
    // A save decides what to keep from the piles as it starts and replaces
    // them when it ends, so a page landing in between would be wiped. Refused
    // instead: a file pick is simply not taken, and camera pages stay in the
    // camera's saved copy with the "kept in the camera" message (review of
    // #227).
    if (savingRef.current) {
      toast.error("Wait for the save to finish, then add the page.");
      return false;
    }
    return true;
  }

  /**
   * The picked files with every PDF opened into its pages, so each page's name
   * is read as a photograph's is (lib/pdf-pages.ts). Null when the pick was
   * refused, with the reason said. A PDF that cannot be opened here: in one
   * student's pile it is still that student's, and goes up whole if it is small
   * enough to; in a stack
   * it may hold a whole class, and nothing could split it, so the stack is
   * refused rather than graded as one child.
   */
  async function openPdfs(files: File[], room: number, isStack: boolean): Promise<File[] | null> {
    if (!files.some(isPdf)) return files;
    setStatus("Opening the PDF…");
    const out: File[] = [];
    for (const file of files) {
      if (!isPdf(file)) {
        out.push(file);
        continue;
      }
      try {
        out.push(...(await pdfPageImages(file, room - out.length)));
      } catch (e) {
        if (e instanceof TooManyPdfPages) {
          toast.error("Scan up to " + MAX_PAGES + " pages at a time, then grade and start another batch.");
          return null;
        }
        if (isLockedPdf(e)) {
          toast.error(file.name + " is locked with a password. Nothing was added. Save a copy without the password and add that.");
          return null;
        }
        // Too big to send whole, so a Retry could never land it (SCAN-12).
        if (!isStack && file.size > MAX_UPLOAD_BYTES) {
          toast.error(
            file.name +
              " couldn't be opened here, and it is too big to send whole. Nothing was added. Print it to a new PDF, or photograph the pages.",
          );
          return null;
        }
        if (isStack) {
          toast.error(
            file.name +
              " couldn't be opened, so its pages can't be sorted by student. Nothing was added. Export it again, or add it one student at a time.",
          );
          return null;
        }
        out.push(file);
      }
    }
    if (out.length > room) {
      toast.error("Scan up to " + MAX_PAGES + " pages at a time, then grade and start another batch.");
      return null;
    }
    return out;
  }

  /** Add pages to the student currently being scanned. */
  async function addPages(list: FileList | File[] | null) {
    if (!list?.length || busyScanning) return;
    const picked = Array.from(list);
    if (!ready() || !canAccept(picked.length)) return;
    let files = picked;
    if (picked.some(isPdf)) {
      setAdding(true);
      noteOnTheWay(picked);
      const opened = await openPdfs(picked, MAX_PAGES - captured.length, false).finally(() => {
        setOnTheWay([]);
        setAdding(false);
        setStatus("");
        if (input.current) input.current.value = "";
      });
      if (!opened || !canAccept(opened.length)) return;
      files = opened;
    }
    // Over a finished matching the open pile is usually the LAST MATCHED
    // student's. Pages added there are a new student (a new row, or -- on a
    // questions set -- pages waiting for the next grade), so they go in a pile
    // of their own: left in that student's pile, a later re-grade would read
    // them as one more page of that student's work (review of #227). Unless
    // the open pile has a page outside the matching (the rest of a student
    // whose row an undo removed): then this may be a retake of that student,
    // and it joins the pile as before (addOpensNewPile).
    const intoNewPile = addOpensNewPile(piles, groups);
    const openLen = intoNewPile ? 0 : piles[piles.length - 1].length;
    if (writing && openLen + files.length > WRITING_PAGES_PER_STUDENT) {
      toast.error(
        "Up to " + WRITING_PAGES_PER_STUDENT + " pages for one student's writing. Tap Next student to start another.",
      );
      return;
    }
    // Captured before any await: a finished matching must survive adding a
    // page to it. The pages that land go through the name pass and join the
    // matching as a new student; every student already matched stays matched.
    // Nulling the matching here (the old behaviour) threw away every name she
    // had checked. A no-op when no matching is up -- a plain scan in progress.
    const run = shownRunRef.current;
    setAdding(true);
    const landed: Page[] = [];
    try {
      if (intoNewPile) setPiles((p) => pileForNewStudent(p).piles);
      const pile = intoNewPile ? piles.length : piles.length - 1;
      let added = openLen;
      // The student is known by their pages, not by the pile's number (pileAt).
      const student = crypto.randomUUID();
      let near = intoNewPile ? null : (piles[pile].at(-1)?.bodyId ?? null);
      const arrived = noteOnTheWay(files);
      for (const [i, raw] of files.entries()) {
        setStatus("Adding page " + (captured.length + 1) + "…");
        // One page that will not upload does not stop the rest (20 Oct).
        let prepared;
        try {
          prepared = await preparePage(raw);
        } catch (e) {
          pageFailed(raw, pile, added, false, e, undefined, { near, student });
          arrived[i]();
          continue;
        }
        arrived[i]();
        added++;
        const page: Page = { key: crypto.randomUUID(), label: raw.name || "Page", ...prepared };
        landed.push(page);
        const at = { pile, near };
        setPiles((p) => addToPile(p, at, page));
        if (!near) nowBeside(student, page.bodyId);
        near = page.bodyId;
      }
      // The file picker / this student's camera adds to one pile (a fresh one
      // over a matching), so the landed pages are one student: one new row.
      if (run && landed.length) await appendMatching(landed, [landed.map((_, i) => i)]);
    } finally {
      setAdding(false);
      setStatus("");
      if (input.current) input.current.value = "";
      if (camera.current) camera.current.value = "";
    }
  }

  function nextStudent() {
    if (!piles[piles.length - 1].length) {
      toast.error("Add at least one page for this student first.");
      return;
    }
    setPiles((p) => [...p, []]);
  }

  /**
   * Land the in-app camera's per-student groups into the piles. The camera
   * buffered pages so its shutter stayed instant; this uploads them now,
   * opening a fresh pile at each student boundary. Uses only functional
   * setPiles so it never reads a pile length that a mid-loop await has already
   * changed. The first group continues whatever pile is currently open, so a
   * teacher who scanned a page by file first and then opened the camera keeps
   * one student together.
   */
  async function addCameraGroups(groups: File[][]) {
    const flat = groups.flat();
    if (!flat.length || busyScanning) return;
    if (!ready() || !canAccept(flat.length)) return;
    // Captured before any await: a finished matching survives a photo-roll
    // import onto it (every matched student stays matched). Each imported
    // group is one student, so each becomes one new row.
    const run = shownRunRef.current;
    setAdding(true);
    const landed: Page[] = [];
    const groupsOf: number[][] = [];
    try {
      // The first group continues the open pile; each later one opens the next.
      // Over a finished matching the open pile is the last matched student's,
      // so the first group opens a pile of its own too (review of #227).
      const intoNewPile = addOpensNewPile(piles, groupsListRef.current);
      const first = intoNewPile ? piles.length : piles.length - 1;
      const arrived = noteOnTheWay(flat);
      let nth = 0;
      for (let g = 0; g < groups.length; g++) {
        if (g > 0 || intoNewPile) setPiles((p) => [...p, []]);
        let added = g === 0 && !intoNewPile ? piles[first].length : 0;
        const student = crypto.randomUUID();
        let near = g === 0 && !intoNewPile ? (piles[first].at(-1)?.bodyId ?? null) : null;
        const groupPages: number[] = [];
        for (const raw of groups[g]) {
          const here = arrived[nth++];
          setStatus("Uploading scanned pages…");
          // One photo that still will not upload (after uploadFile's retries)
          // no longer ends the batch: it waits with a Retry button and the
          // rest carry on. A 72-page scan stopped twice on 20 Oct when a
          // single storage write failed.
          let prepared;
          try {
            prepared = await preparePage(raw);
          } catch (e) {
            pageFailed(raw, first + g, added, false, e, undefined, { near, student });
            here();
            continue;
          }
          here();
          added++;
          const page: Page = { key: crypto.randomUUID(), label: raw.name || "Page", ...prepared };
          groupPages.push(landed.length);
          landed.push(page);
          const at = { pile: first + g, near };
          setPiles((p) => addToPile(p, at, page));
          if (!near) nowBeside(student, page.bodyId);
          near = page.bodyId;
        }
        if (groupPages.length) groupsOf.push(groupPages);
      }
      if (run && landed.length) await appendMatching(landed, groupsOf);
    } finally {
      setAdding(false);
      setStatus("");
    }
  }

  // Background upload of camera students (Ricky, 26 Oct 2026). Each student's
  // pages upload as soon as the teacher taps "Next Student", while they keep
  // scanning; "Finished" then waits only for what is left. Not after each
  // photo: until Next Student, the teacher can still delete a mistaken one.
  // Students are queued, so they land in the order they were scanned, and
  // each lands in its own pile: the first continues the pile open when the
  // camera opened (as addCameraGroups does), each later one opens the next.
  // The pile is tracked here rather than read from state, which a queued
  // upload would read before the last student's pages had rendered; nothing
  // else changes the piles meanwhile (the camera covers the panel, and the
  // panel is busy until the queue is empty).
  const uploadQueue = useRef<Promise<void>>(Promise.resolve());
  const cameraPile = useRef<number | null>(null);
  const pilesNow = useRef(piles);
  useEffect(() => {
    pilesNow.current = piles;
  }, [piles]);
  useEffect(() => {
    if (cameraOpen) cameraPile.current = null;
  }, [cameraOpen]);

  /** Queues one camera student's pages for upload. `onLanded(i)` is called
   * the moment page i is in its pile; the result says, per page, whether it
   * landed, failed (it waits with a Retry button, as any page that still
   * fails after uploadFile's retries does) or was refused (setup checks or
   * the page limit) -- the camera keeps its saved copy of all but the landed
   * ones. `shotIds` are those saved copies' ids, so a failed page's copy is
   * flagged and kept. */
  function queueCameraStudent(
    files: File[],
    onLanded?: (index: number) => void,
    shotIds?: string[],
  ): Promise<HandoffOutcome[]> {
    setPendingUploads((n) => n + 1);
    const run = uploadQueue.current
      .then(() => landCameraStudent(files, onLanded, shotIds))
      .finally(() => setPendingUploads((n) => n - 1));
    uploadQueue.current = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  async function landCameraStudent(
    files: File[],
    onLanded?: (index: number) => void,
    shotIds?: string[],
  ): Promise<HandoffOutcome[]> {
    const refused = files.map((): HandoffOutcome => "refused");
    if (!files.length || !ready()) return refused;
    const total = pilesNow.current.flat().length;
    if (total + files.length > MAX_PAGES) {
      toast.error("Scan up to " + MAX_PAGES + " pages at a time, then grade and start another batch.");
      return refused;
    }
    // One writing essay per student, capped like the one-student panel so a
    // single student's grading request stays one essay (review of PR #218). A
    // fresh camera student opens a new pile; otherwise the pages join the last.
    // Over a finished matching the open pile is the last matched student's: a
    // camera student handed over onto it starts a pile of its own, as every
    // later camera student already does (review of #227).
    const lastPile = pilesNow.current[pilesNow.current.length - 1];
    const ontoMatching = cameraPile.current === null && addOpensNewPile(pilesNow.current, groupsListRef.current);
    if (writing) {
      const openLen =
        cameraPile.current === null && !ontoMatching ? (lastPile?.length ?? 0) : 0;
      if (openLen + files.length > WRITING_PAGES_PER_STUDENT) {
        toast.error("Up to " + WRITING_PAGES_PER_STUDENT + " pages for one student's writing. Tap Next student to start another.");
        return refused;
      }
    }
    const outcome: HandoffOutcome[] = [];
    // Captured before any await: a finished matching survives the camera
    // handing over one more student onto it. landCameraStudent runs one
    // student per call and the calls are serialised (queueCameraStudent chains
    // them), so each reads the run the previous one just extended -- several
    // students handed over at once each become their own new row, in order.
    const run = shownRunRef.current;
    setAdding(true);
    const landed: Page[] = [];
    try {
      let pile: number;
      let added: number;
      if (cameraPile.current === null && ontoMatching) {
        pile = pilesNow.current.length;
        added = 0;
        setPiles((p) => [...p, []]);
      } else if (cameraPile.current === null) {
        pile = pilesNow.current.length - 1;
        added = pilesNow.current[pile]?.length ?? 0;
      } else {
        pile = cameraPile.current + 1;
        added = 0;
        setPiles((p) => [...p, []]);
      }
      const openedNew = cameraPile.current !== null || ontoMatching;
      cameraPile.current = pile;
      // The student is known by their pages, not by the pile's number: the
      // computer's pages can be merged in while the camera is open (pileAt).
      const student = crypto.randomUUID();
      let near = openedNew ? null : (pilesNow.current[pile]?.at(-1)?.bodyId ?? null);
      // Where each page is going, saved with its copy as its upload starts:
      // a page still uploading when the tab reloads is retried into it.
      shotIds?.forEach(
        (id, i) => id && void markShotPlace(id, { pile, index: added + i, label: files[i].name || "Page", near, student }).catch(() => {}),
      );
      for (const [i, raw] of files.entries()) {
        setStatus("Uploading scanned pages…");
        let prepared;
        try {
          prepared = await preparePage(raw);
        } catch (e) {
          pageFailed(raw, pile, added, false, e, shotIds?.[i], { near, student });
          outcome[i] = "failed";
          continue;
        }
        added++;
        const page: Page = { key: crypto.randomUUID(), label: raw.name || "Page", ...prepared };
        landed.push(page);
        const at = { pile, near };
        setPiles((p) => addToPile(p, at, page));
        if (!near) {
          nowBeside(student, page.bodyId);
          shotIds?.forEach(
            (id, j) => id && j > i && void markShotPlace(id, { pile, index: added + j - i - 1, label: files[j].name || "Page", near: page.bodyId, student }).catch(() => {}),
          );
        }
        near = page.bodyId;
        outcome[i] = "landed";
        onLanded?.(i);
      }
      // This camera student's pages are one student: one new row.
      if (run && landed.length) await appendMatching(landed, [landed.map((_, i) => i)]);
    } finally {
      setAdding(false);
      setStatus("");
    }
    return outcome;
  }

  /** Remove one page from a finished matching by its upload id, keeping every
   * other page's match. The run arrays are positional, so the page's slot is
   * dropped from the names, the ids and the name-ids and every later index is
   * shifted down by one; the row that held it loses just that page (and is
   * dropped if it was the student's only one). belongsToRun still holds for
   * every surviving row, so a split on them keeps working. A no-op when no
   * matching is up. */
  function removePageFromMatching(bodyId: string) {
    const run = shownRunRef.current;
    const k = run ? run.ids.indexOf(bodyId) : -1;
    if (!run || k < 0) {
      // No run to shift, or the page is not in it: a restored matching whose
      // rows did not line up (no run was rebuilt), or rows the other device
      // wrote. The positions cannot be trusted, but the page is still going,
      // so it must not stay on a row and be saved to that student (review of
      // #227). Any row that holds it leaves the matching whole -- its other
      // pages wait outside, kept for the next grading -- and nothing else
      // changes.
      setPageUploadIds((prev) => prev.filter((id) => id !== bodyId));
      setGroups((prev) => (prev ? prev.filter((g) => !g.pageUploadIds.includes(bodyId)) : prev));
      return;
    }
    // A questions set grades a row from ALL of its pages at once, so the
    // row's answers include whatever was read off the page being undone. Keep
    // the row with that page gone and its answers would be saved against the
    // student without the page they came from -- and a page is usually undone
    // because it was the wrong one (another child's, a bad photo). So there
    // the row that held the page leaves the matching entirely: its other
    // pages wait outside any row, kept for the next grading like any ungraded
    // page, and every OTHER student keeps its match. A writing row has no
    // answers until it is scored on save, so it just loses the page.
    const dropWholeRow = !writing;
    const ids = run.ids.filter((_, i) => i !== k);
    const nameIds = run.nameIds.filter((_, i) => i !== k);
    const names = run.names
      .filter((n) => n.page !== k)
      .map((n) => (n.page > k ? { ...n, page: n.page - 1 } : n));
    const nextRun = { names, ids, nameIds };
    shownRunRef.current = nextRun;
    setShownRun(nextRun);
    setPageUploadIds((prev) => prev.filter((id) => id !== bodyId));
    setGroups((prev) => {
      if (!prev) return prev;
      const next: ResolvedGroup[] = [];
      for (const g of prev) {
        // The two lists are filtered each by its own key -- the slot by its
        // run index, the upload by its id -- never one list by a position
        // found in the other, so a row whose lists are not aligned cannot
        // lose the wrong page here.
        const holds = g.pageIndexes.includes(k) || g.pageUploadIds.includes(bodyId);
        // A row that holds the page but does not line up with the run (the
        // other device wrote it) cannot be edited by position: it goes whole.
        if (holds && (dropWholeRow || !rowLinesUpWith(g, run.ids))) continue;
        const pageIndexes = g.pageIndexes
          .filter((pi) => pi !== k)
          // Every page after the removed slot moves down one.
          .map((pi) => (pi > k ? pi - 1 : pi));
        const pageUploadIds = g.pageUploadIds.filter((id) => id !== bodyId);
        // The student's only page was the one undone: the row goes too.
        if (!pageIndexes.length || !pageUploadIds.length) continue;
        // Where a pile with two names splits moves with the page, or goes.
        const at = (g.mixedAt ?? 0) - (g.pageIndexes.indexOf(k) < (g.mixedAt ?? 0) && holds ? 1 : 0);
        // Still longer than the other papers: still the same question.
        if (holds && g.unassigned === "long" && g.mixedAt && pageIndexes.length > g.mixedAt) {
          next.push({ ...g, pageIndexes, pageUploadIds });
          continue;
        }
        // Two names on it, and one page gone: it may be one student's after
        // all. Only while the question is open: once the teacher has said whose
        // it is, that stands.
        if (holds && (g.unassigned === "mixed" || g.unassigned === "long") && names.length) {
          const others = prev
            .filter((x) => x.key !== g.key)
            .map((x) => x.pageIndexes.filter((pi) => pi !== k).map((pi) => (pi > k ? pi - 1 : pi)));
          const [again] = resolveScannedGroups([pageIndexes], names, [], ids, students, nameIds, { others });
          next.push({ ...again, key: g.key });
          continue;
        }
        next.push({
          ...g,
          pageIndexes,
          pageUploadIds,
          ...(g.mixedAt ? { mixedAt: at > 0 && at < pageIndexes.length ? at : undefined } : {}),
        });
      }
      return next;
    });
  }

  /** Undo the last page, or close an empty pile that was opened by mistake. */
  function undoLast() {
    // Not during a save: the save has already taken the rows it is scoring,
    // so a page undone now would leave the screen and still be scored to its
    // student (second review of #227). The button is disabled too.
    if (savingRef.current) return;
    // Which page is going: the open pile's last page, unless this tap is only
    // closing an empty pile opened by mistake (then no page leaves).
    const last = piles[piles.length - 1];
    const removed = last.length ? last[last.length - 1] : null;
    // The only page: nothing is left to save, so the account is told instead,
    // or the page would come back from it.
    if (removed && captured.length === 1) void sync.clear();
    setPiles((p) => {
      const next = p.map((pile) => [...pile]);
      if (!next[next.length - 1].length && next.length > 1) next.pop();
      else next[next.length - 1].pop();
      return next;
    });
    // Removing a page removes that page, nothing else. The old behaviour threw
    // the whole matching away -- undoing one bad photo cost every name she had
    // matched. Now only the undone page leaves the matching; every other page
    // keeps its match. A no-op when no matching is up (a scan in progress).
    if (removed) removePageFromMatching(removed.bodyId);
  }

  /** After a save: the class is saved, but these pages were never graded.
   * They stay on screen as the next scan to grade; nothing else carries over. */
  function keepForNextGrading(left: Page[][], taken: string[], opts?: { silent?: boolean }) {
    const count = left.flat().length;
    const keptIds = new Set(left.flat().map((p) => p.bodyId));
    // The saved scan is finished, exactly as reset() finishes it: give back
    // what the run reserved and never graded (except the kept pages), and
    // clear the account copy so neither device can merge the saved rows back
    // in (#144 review, round 2). The kept pages are then saved as a NEW scan
    // by the next session save.
    void releaseStack(pageUploadIds.filter((id) => !keptIds.has(id)));
    void sync.clear(taken);
    setRemoteGrading(null);
    // Pages already paid for stay marked so: the cost shown for grading the
    // rest must not price them again.
    setPaidIds((paid) => new Set([...paid].filter((id) => keptIds.has(id))));
    setProgress(null);
    setEdited([...left, []]);
    setPageUploadIds([]);
    // The matching is cleared, not preserved, and that is right here (unlike
    // the add/undo paths): this runs AFTER the matched students were saved, so
    // the matching has been consumed. The pages kept (`left`) are the ones no
    // SAVED row covers. That is not only pages with no row: it is also a row
    // the save skipped -- a questions-set row with no answers or no name, or
    // a writing row whose score did not save. Any student picked on such a
    // row is NOT carried over; its pages start the next scan fresh and the
    // name pass reads them again on the next grade. Carrying the pick would
    // need a row to carry it on, and the next grade builds its own rows.
    setGroups(null);
    setShownRun(null);
    setDiscarded(new Set());
    // The out-of-credits path shows one combined message instead (SF5), so it
    // keeps the pages silently to avoid two toasts that seem to disagree.
    if (opts?.silent) return;
    toast.warning(
      count +
        (count === 1 ? " page was" : " pages were") +
        " scanned but not graded yet, so " +
        (count === 1 ? "it is" : "they are") +
        " kept here. Tap the “Grade” button to grade " +
        (count === 1 ? "it." : "them."),
      { duration: 12000 },
    );
  }

  /** `taken`: after a save, the pages it was made from (see `sync.clear`). */
  function reset(taken?: string[]) {
    clearFailed();
    // Starting over clears the other devices' counts too (review of #194).
    setRemoteFailed({});
    setDismissed([]);
    // Give back anything reserved but never graded. Confirmed pages stay
    // charged, so this cannot be used to undo work already delivered.
    void releaseStack(pageUploadIds);
    // And clear it from the account, so the other device clears too.
    void sync.clear(taken);
    setRemoteGrading(null);
    setPaidIds(new Set());
    setProgress(null);
    setEdited(EMPTY);
    setPageUploadIds([]);
    setGroups(null);
    setShownRun(null);
    setDiscarded(new Set());
  }

  /**
   * Read the name strip on each page and map the reads back to page order.
   * Batched so one request never holds a whole class set (and so a name can
   * never be read onto another child's pages): one request per pile the
   * teacher declared, a few at a time. Subset-capable -- the strips and the
   * grouping may be any subset of a scan -- so the name pass runs on just the
   * pages added to a finished matching, not only on a whole fresh scan
   * (keep-the-matching fix). Shared by gradePages and appendMatching.
   */
  async function readNamesFor(
    strips: (string | null)[],
    grouping: number[][] | null,
  ): Promise<PageName[]> {
    const slices = planNameBatches(strips, grouping);
    const reads = await mapLimit<(typeof slices)[number], { pages?: PageName[]; failed?: boolean }>(
      slices,
      NAME_CONCURRENCY,
      async (slice) => {
        // Tried again, with backoff, before a page is left for the teacher:
        // name reads are free to the teacher, a missed one costs them a tap
        // (#125 follow-up c).
        const read = await withRetry(
          () =>
            analyzeRequest({
              mode: "name_strip",
              uploadIds: slice.map((s) => s.id),
              grade: a.grade,
              subject: a.subject,
              framework: a.framework,
              assessmentId: a.id,
            }),
          {
            // Only a passing fault: never a refusal, a spending cap or the
            // poll deadline (isRetryableAnalyzeError).
            retryable: isRetryableAnalyzeError,
            // Every retried failure is logged, so the per-page failure rate
            // can be measured even when the retry recovers it.
            onRetry: (error, attempt) =>
              logAppEvent("ai_failure", {
                message: "name read failed; retrying: " + ((error as Error)?.message ?? ""),
                assessmentId: a.id,
                detail: { mode: "name_strip", kind: "error", attempt, retried: true },
              }),
          },
        );
        return read.result as { pages?: PageName[] };
      },
      (error) => {
        // One pile's name read failing leaves that pile unnamed -- the teacher
        // picks the student on the matching screen -- rather than stopping the
        // whole class. All of them failing still stops a grade (gradePages
        // handles that), but never an append onto a finished matching: there
        // the added pages just land unmatched for the teacher to pick.
        logAppEvent("ai_failure", { message: "name read failed: " + ((error as Error)?.message ?? ""), assessmentId: a.id, detail: { mode: "name_strip", kind: "error" } });
        // Marked failed, not read as "no name": a page with no name joins the
        // student before it, and a failed read must never do that.
        return { failed: true };
      },
    );
    // Each request numbered its answers within the strips it was shown; map
    // them back to the page each strip was cut from.
    return mergeNameReads(strips.length, slices, reads);
  }

  /**
   * Preserve the completed matching when pages are added to it. Reads the
   * names on ONLY the new pages, builds a row per added student group, and
   * appends them to the run: every already-matched student stays matched, and
   * only the new pages are unmatched and go through the name pass
   * (keep-the-matching fix). A no-op when no matching is up (a fresh scan),
   * so the add paths can call it unconditionally. `groupsOf` gives the
   * student boundaries within `landed` as local indexes, so the caller's own
   * piles decide which added pages are one student -- the name read is for the
   * row's name and suggestion, not for the grouping.
   */
  async function appendMatching(landed: Page[], groupsOf: number[][]) {
    const run = shownRunRef.current;
    if (!run || !landed.length) return;
    // A questions set: the added pages get no row. A row there means graded
    // answers, and a name pass does not grade; an answerless row would make
    // the teacher pick a student for it and then be skipped on save
    // (applyScannedGroups drops a row with no answers), throwing her pick
    // away. Left outside any row, the pages are what the "not in a row that
    // will be saved" notice already describes: kept after the save, ready to
    // grade. Every matched student still stays matched. No name read either --
    // it would be spent on a row that is never shown.
    if (!writing) return;
    // The new pages sit after the run's existing pages, so every index they
    // use -- in the names, in the rows -- is offset past what is already there.
    const base = run.ids.length;
    const local = await readNamesFor(
      landed.map((p) => p.stripId),
      groupsOf,
    );
    const names: PageName[] = [...run.names, ...local.map((n) => ({ ...n, page: base + n.page }))];
    const ids = [...run.ids, ...landed.map((p) => p.bodyId)];
    const nameIds = [...run.nameIds, ...landed.map((p) => p.stripId)];
    // Built against the extended run, so belongsToRun holds for the new rows
    // and a split works on them too. Graded empty: a name-pass append never
    // grades (a writing set scores each matched student on save; a questions
    // set keeps an ungraded added page for the next grade, as any ungraded
    // page is). Keys are made unique -- resolveScannedGroups numbers rows from
    // "group-0", which would collide with the rows already on screen.
    const newRows = resolveScannedGroups(
      groupsOf.map((grp) => grp.map((i) => base + i)),
      names,
      [],
      ids,
      students,
      nameIds,
      { others: (groupsListRef.current ?? []).map((g) => g.pageIndexes) },
    ).map((row) => ({ ...row, key: "added-" + crypto.randomUUID() }));
    // resolveScannedGroups only sees the added rows, so its "a student matched
    // elsewhere is unlikely to be this one" narrowing cannot see the students
    // already matched on screen. Redo the best guess with them counted: never
    // suggest a student the matching already holds when another candidate is
    // free. (A strong match onto an already-matched student still pre-fills;
    // the save's two-papers-one-student check stops that, out loud.)
    const taken = new Set(
      (groupsListRef.current ?? []).map((g) => g.studentId).filter((id): id is string => !!id),
    );
    for (const row of newRows) {
      if (!row.candidateIds.length || !row.suggestedId || !taken.has(row.suggestedId)) continue;
      const free = row.candidateIds.filter((id) => !taken.has(id));
      if (free.length) row.suggestedId = free[0];
    }
    // The read is awaited, and the screen may have moved on meanwhile: Start
    // over, a save, a fresh grade all replace or clear the run. Then the added
    // pages are NOT written into whatever replaced it -- that would put them
    // in another run's page list -- and stay outside any row instead, kept
    // for the next grading. (A burst of camera students is serialised, and
    // each one's append replaces the run with its own, so the next starts
    // from that.)
    if (shownRunRef.current !== run) return;
    const nextRun = { names, ids, nameIds };
    // Synchronously, so the next student in a camera handoff burst appends
    // onto this one rather than onto the pre-burst run.
    shownRunRef.current = nextRun;
    setShownRun(nextRun);
    setPageUploadIds((prev) => [...prev, ...landed.map((p) => p.bodyId)]);
    // Only onto a matching that is still up: if it was cleared mid-read (Start
    // over, a save), the added pages are not resurrected into it.
    setGroups((prev) => (prev ? [...prev, ...newRows] : prev));
  }

  /** This test as last loaded or saved, which can be newer than this render's. */
  const savedTest = () => latestSaved().workspace.assessments.find((x) => x.id === a.id) ?? a;

  /**
   * Read the names, then grade. `explicit` carries the teacher's own pile
   * boundaries; without it the stack is split by whichever pages carried a
   * legible name.
   */
  async function gradePages(
    pages: Page[],
    explicit: number[] | null,
    resume?: Progress | null,
    /** On a resume, the grouping the saved progress was graded against
     * (planResume). Used as is: never re-derived from the piles or the names,
     * so the banked answers stay on the groups they were read from (G3). */
    resumeGroups?: number[][] | null,
    /** Which piles came from a whole-stack upload: split by names, while
     * the declared piles beside them stay one student each. */
    stackPiles?: boolean[],
  ) {
    toast.dismiss("scan-regrade-" + a.id);
    // Mirrors what has been banked, so the in-flight job id can be recorded
    // against the right point without waiting for a re-render.
    let banked: GradedGroup[] = resume?.graded ?? [];
    const ids = pages.map((p) => p.bodyId);
    const nameIds = pages.map((p) => p.stripId);
    const stackIds = new Set(pages.filter((p) => p.stack).map((p) => p.bodyId));
    setPageUploadIds(ids);
    // The pages this run has grouped, set once the name pass yields groups. Left
    // null until then so a failure in the name pass releases the whole reserved
    // stack (nothing has grouped or graded yet) rather than nothing.
    let runGroups: number[][] | null = null;

    // Pay for the whole stack before any of it is sent, and before the privacy
    // pass -- which is free, but still a model call, and a teacher who cannot
    // afford the class set should not have us reading names off it first. The
    // BODY ids only: a strip is the top of a page already in this list, and
    // reserving it too would charge every page twice.
    setStatus("Checking your credits…");
    const reserved = await reserveStack(ids, writing ? "writing" : "class_scan");
    // Say what it actually cost. A re-grade charges nothing, and a teacher
    // watching their meter deserves to be told that rather than left to infer
    // it from a number that did not move.
    if (reserved.charged === 0 && reserved.alreadyPaid > 0)
      toast.success("These pages are already paid for — this re-grade uses no credits.");
    const started = Date.now();
    let namesDoneAt = 0;
    // Grading no longer waits for the names when it does not need them: with
    // the teacher's own piles (or a resume's saved grouping) every student's
    // pages are known before a single name is read, and the grading request is
    // never shown a name. Only a whole-stack upload is split BY the names, so
    // only there does grading still wait for them.
    const mixed = !!explicit && !!stackPiles?.some(Boolean);
    const known = resumeGroups ?? (explicit && !mixed ? groupPagesByCapture(explicit) : null);
    let namesPending = true;
    let total = 0;
    let gradedCount = resume?.graded.length ?? 0;
    const showStatus = () =>
      setStatus(
        namesPending && total
          ? "Reading names and grading " + total + " student" + (total === 1 ? "" : "s") + "\u2026"
          : namesPending
            ? "Reading the name on each page\u2026"
            : "Grading " + total + " student" + (total === 1 ? "" : "s") + "\u2026" +
              (gradedCount ? " " + gradedCount + " of " + total + " done" : ""),
      );
    showStatus();
    try {
      // Batched for the same reason grading is: one request holding every strip
      // in a class set is a request whose size nobody chose. The batching and
      // the mapping back to pages are lib functions the regression replay runs
      // too, so what it measures is what this does.
      // One request per student pile the teacher declared (per page when they
      // declared none), a few at a time, so a name can never be read onto
      // another child's pages.
      const readNames = (): Promise<PageName[]> =>
        readNamesFor(
          pages.map((p) => p.stripId),
          resumeGroups ?? (explicit ? (mixed ? namePilesFor(explicit, stackPiles!) : groupPagesByCapture(explicit)) : null),
        );

      /**
       * Grades the students in `pageGroups`, GRADE_CONCURRENCY requests at a
       * time. One request per handful of students rather than one for the
       * whole class: a class set asked for more output than the model would
       * return in a single answer and came back incomplete. The photographs
       * are the expensive part and there are exactly as many of them either
       * way. Resumes where an interrupted run stopped rather than grading, and
       * paying, from the top again: only the students not yet graded are
       * planned, numbered in the whole scan, and only ever with the saved
       * layout (gradeCaptured checks it with planResume).
       */
      const gradeGroups = async (pageGroups: number[][]): Promise<GradedGroup[]> => {
        // What every banked group number below refers to. Saved with the
        // progress so a resume can check it is looking at the same pages.
        const layout = groupLayout(pageGroups, ids);
        total = pageGroups.length;
        showStatus();
        const resuming = resume && resumeGroups ? resume : null;
        // The answer key every mark below is made against.
        // (Marks saved before keys were recorded stay unlabelled: calling
        // them current would hide a change made since.)
        const key = resuming?.graded.length && !resuming.key ? undefined : keyStamp(savedTest());
        // Jobs an interrupted run already sent keep the students they were
        // sent for and are waited on; only the rest is planned and sent.
        const { batches, waitOn } = planResumedBatches(
          pageGroups,
          ids,
          activeQuestions(a).length,
          resuming?.graded ?? [],
          savedJobs(resuming),
          pages.map((p) => p.bytes),
        );
        // The request each batch was sent as, once it has been.
        const jobs = new Map(waitOn.flatMap((id, i) => (id ? [[i, id] as const] : [])));
        let resumeAt = 0;
        const record = () => {
          const id = (batches[resumeAt] && jobs.get(resumeAt)) || null;
          // The students that job was sent for, so a resume can check it.
          const sentFor = id ? batches[resumeAt].groupIndexes : undefined;
          // The first batch not yet back, plus every other one still out, so a
          // resume -- or the background collector, once no browser is open --
          // picks all of them up. A batch already banked needs no job.
          const stillOut = jobsStillOut(batches, jobs, banked);
          setProgress({ graded: banked, nextBatch: resumeAt, scanId: id, layout, inFlight: sentFor, jobs: stillOut, key });
        };
        return gradeInBatches(
          batches,
          async (batch: ScanBatch, index: number) => {
            // A batch already sent and still running is waited on, not repeated.
            const id = batch === batches[index] ? waitOn[index] : null;
            if (id) {
              waitOn[index] = null;
              try {
                return withSeenFits((await resumeScan(id)).result, students);
              } catch {
                // Gone or never finished; fall through and send it again.
              }
            }
            const d = await analyzeRequest(
              {
                mode: "class_scan",
                uploadIds: batch.uploadIds,
                pageGroups: batch.groups,
                // Set only when re-asking short multi-part answers.
                onlyQuestionIds: batch.onlyQuestionIds ?? [],
                // One teacher action, however many requests it takes.
                batchIndex: index,
                grade: a.grade,
                subject: a.subject,
                framework: a.framework,
                assessmentId: a.id,
              },
              // Record the job before waiting on it, so a phone that sleeps
              // mid-grade picks this exact one up instead of paying for another.
              // Only for the batch itself: a retry or multi-part re-ask is
              // numbered against its own smaller request, and resuming it as the
              // whole batch would put one student's answers on another.
              batch === batches[index]
                ? {
                    onScanId: (id) => {
                      jobs.set(index, id);
                      record();
                    },
                  }
                : undefined,
            );
            // The names read on the piles become, at once, which students they
            // could be; the names themselves are never kept (review of #203).
            return withSeenFits(d.result, students);
          },
          // Banked after each batch, so an interruption never re-grades one.
          (soFar, nextBatch) => {
            banked = soFar;
            gradedCount = soFar.length;
            // Kept on the ref as well as in state: a failure is handled in the
            // same tick, where the state from this run has not landed yet.
            if (partial.current) partial.current.graded = soFar;
            resumeAt = nextBatch;
            record();
            showStatus();
          },
          0,
          resuming?.graded ?? [],
          // A full set of answers per student; a batch that returns fewer is
          // re-asked for the missing students rather than banked with blanks.
          activeQuestions(a).length,
          undefined,
          (info) => {
            // Logged either way: a retry, or a group still short after retries so
            // a few answers may save blank. This is the one failure that otherwise
            // leaves no trace (Ricky's "it skipped some" with nothing on screen).
            // Short output from the model is an AI failure worth a record even
            // when the retry recovers it: how often it happens is the number.
            logAppEvent("ai_failure", {
              message: info.retried ? "class_scan batch came back short; re-asking" : "class_scan batch still short after retries",
              assessmentId: a.id,
              detail: { mode: "class_scan", kind: "short", batch: info.batch, missing: info.missing.length, attempt: info.attempt, retried: info.retried },
            });
            console.warn(
              info.retried
                ? `class_scan batch ${info.batch}: students ${info.missing.join(", ")} came back short; re-asking (attempt ${info.attempt})`
                : `class_scan batch ${info.batch}: students ${info.missing.join(", ")} still short after ${info.attempt} retr${info.attempt === 1 ? "y" : "ies"}; some answers may save blank`,
            );
          },
          a,
          (info) =>
            logAppEvent("ai_failure", {
              message: "multi-part answers came back short; re-asked once",
              assessmentId: a.id,
              detail: { mode: "class_scan", kind: "short_parts", batch: info.batch, reasked: info.reasked, unsure: info.unsure },
            }),
          GRADE_CONCURRENCY,
        );
      };

      // Started now when the groups are already known, so the grading
      // requests run while the names are still being read. A writing class set
      // never grades here: the match is made from the name and the page, not
      // from answers, so there is nothing to grade until the teacher has said
      // whose paper is whose. Grading waits for the match screen and then runs
      // per student in saveAll (one rubric call each) -- review of PR #218.
      let grading: Promise<GradedGroup[]> | null = null;
      if (known && !writing) {
        // The pages are grouped now, so a failure from here on releases only
        // the groups that never graded rather than the whole reserved stack.
        runGroups = known;
        grading = gradeGroups(known);
        // Waited on below; this only stops a failure while the names are
        // still being read from surfacing as an unhandled rejection.
        grading.catch(() => {});
      }
      let names: PageName[];
      try {
        names = await readNames();
      } catch (e) {
        if (!grading) throw e;
        // Every name read failed while the students were already being graded
        // from the teacher's piles. Those grades are paid for and are on the
        // right piles, so they are kept: every pile is left for the teacher to
        // pick the student, as one pile's failed read already is.
        names = mergeNameReads(ids.length, [], []);
      }
      namesPending = false;
      namesDoneAt = Date.now();

      // Pass two: the work, with the name bands gone, grouped either by what the
      // teacher declared or by what pass one found. Shown no name at all.
      const rosterMatches = (name: string) => rosterMatchCount(name, students);
      const pageGroups = known
        ? known
        : explicit
          ? groupMixedPiles(explicit, stackPiles!, names, rosterMatches)
          : groupPagesByName(names, rosterMatches);
      const long = known || writing ? undefined : pageGroups.find((g) => g.length > MAX_PAGES_PER_STUDENT);
      if (long)
        throw new Error(
          `Pages ${long[0] + 1} to ${long[long.length - 1] + 1} came out as one student, because no other name could be read on them. ` +
            "Scan those students one at a time, tapping Next student between them.",
        );
      // Pages whose name read failed or was skipped (a page with no name area
      // to read -- a PDF page -- is unread too, but nothing failed there).
      const failedReads = names.filter((n) => n.failed && pages[n.page]?.stripId).length;
      if (failedReads)
        toast.warning(
          failedReads +
            (failedReads === 1 ? " page's name" : " pages' names") +
            " could not be read. Those pages are left unmatched — pick the student for each on the next screen.",
        );
      runGroups = pageGroups;
      total = pageGroups.length;
      showStatus();
      partial.current = { pageGroups, names, ids, nameIds, graded: banked, stackIds };
      // Writing stops here: no answers are graded, so the matching screen shows
      // every pile (not only graded ones) for the teacher to check, and the
      // per-student rubric scoring happens on save (review of PR #218).
      const graded = writing ? [] : await (grading ?? gradeGroups(pageGroups));
      if (!writing)
        // How long the teacher waited, for comparing runs (the same numbers are
        // in the scans table: see docs/system-map.md, "Grading speed").
        console.info(
          `class scan: ${pageGroups.length} students, ${ids.length} pages graded in ${Math.round((Date.now() - started) / 1000)} s ` +
            `(names done at ${Math.round((namesDoneAt - started) / 1000)} s; grading ${known ? "started with the names" : "waited for the names"}, ${GRADE_CONCURRENCY} at a time)`,
        );
      setProgress(null);
      showGraded(pageGroups, names, graded, ids, nameIds, writing, stackIds);
    } catch (e) {
      // A run that stops partway leaves the pages it reserved up front but never
      // graded still reserved. Hand exactly those back now instead of leaving a
      // teacher to watch scans they did not spend sit on the meter for the ~2h
      // expiry — Ricky's Sept 25 name-pass failure stranded 28+ that whole time.
      // release_pages only returns unconfirmed reservations, so pages that did
      // grade stay charged. Each grading batch already releases its own pages on
      // failure; this covers the up-front reservation when the name pass dies,
      // and every batch that was never reached.
      void releaseStack(
        ungradedReservations(
          runGroups,
          banked.map((g) => g.group),
          ids,
        ),
      );
      throw e;
    }
  }

  /** Puts whatever has been graded on screen. Called on the way out of a
   * successful run and on the way out of a failed one, because a class set that
   * stopped at student 18 has eighteen students' grades sitting in it that the
   * teacher has already paid for. Leaving those unreachable and telling them to
   * start again charges twice for the same work. */
  function showGraded(
    pageGroups: number[][],
    names: PageName[],
    graded: GradedGroup[],
    ids: string[],
    nameIds: (string | null)[],
    /** Writing: show EVERY pile for matching, not only the graded ones --
     * nothing is graded before the teacher matches (review of PR #218). */
    showAll = false,
    /** Pages from a whole-stack upload: their groups were made from the names. */
    stackIds: Set<string> = new Set(),
  ) {
    const done = new Set(graded.map((g) => g.group));
    const resolved = resolveScannedGroups(
      pageGroups,
      names,
      graded,
      ids,
      students,
      nameIds,
      { byName: (i) => stackIds.has(ids[pageGroups[i][0]]) },
    ).filter((_, i) => showAll || done.has(i));
    if (!resolved.length) {
      // Nothing usable came back (the model answered, but for no student we
      // sent). An empty list here used to hide the scan screen AND show no
      // matching screen, so the panel went blank until a reload while the
      // toast said the pages were saved (failure injection, 15 Dec 2026).
      // Stay on the scan screen with the pages, so Grade can be pressed again.
      setGroups(null);
      toast.error(
        "No student work could be identified on these pages. The pages are still here — tap Grade to try again, or re-scan them more clearly.",
      );
      return 0;
    }
    setPageUploadIds(ids);
    setShownRun({ names, ids, nameIds });
    setGroups(resolved);
    return resolved.length;
  }

  /**
   * Reserves the stack, or stops the whole thing.
   *
   * A 402 here means nothing has been charged and nothing has run: the teacher
   * is told the size of the stack and what they have left, and no page reaches
   * the model. That is the point of doing it first -- the alternative is
   * grading eighteen students, stopping, and leaving them to work out what
   * they were billed for.
   */
  async function reserveStack(ids: string[], mode: "class_scan" | "writing" = "class_scan") {
    const r = await fetch("/api/scans/reserve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ uploadIds: ids, mode }),
    });
    const d = await readJson(r).catch(() => ({}) as { error?: string });
    if (!r.ok) throw new Error(d.error || "Couldn't check your remaining credits.");
    // The meter moves the moment the pages are reserved, not when grading
    // finishes, so what it shows matches what has actually been committed.
    announceScanComplete();
    setPaidIds((prev) => new Set([...prev, ...ids]));
    return d as { charged: number; alreadyPaid: number; remaining: number };
  }

  /** Hand a reserved stack back when the teacher abandons it. */
  async function releaseStack(ids: string[]) {
    if (!ids.length) return;
    try {
      dropBody(await fetch("/api/scans/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uploadIds: ids }),
      }));
      setPaidIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      announceScanComplete();
    } catch {
      // An unconfirmed reservation stops counting after two hours by itself,
      // so a failure here costs the teacher nothing and is not worth a toast.
    }
  }

  /** Saved grading progress that no longer matches the pages (planResume
   * said "changed"): say so, and offer to grade the stack again from the top.
   * Pages already paid for are not charged again. */
  function askToRegrade() {
    toast.error(
      "Grading stopped part-way, and the pages are not exactly the ones it was reading (or it was started before an update), so the answers read so far can’t be matched to the right students. Grade the stack again — pages already paid for cost nothing.",
      {
        // One prompt per assessment, replaced rather than stacked: every Done
        // press and every change from the other device asks again.
        id: "scan-regrade-" + a.id,
        duration: Infinity,
        action: {
          label: "Grade again",
          onClick: () => {
            // The latest panel state, not the render that showed the toast:
            // pages added since are graded too, and a run already going (here
            // or on the other device) is not started twice.
            if (scanningRef.current || groupsRef.current) return;
            setProgress(null);
            void gradeCapturedRef.current(true);
          },
        },
      },
    );
  }

  /** `fresh`: ignore saved progress and grade from the start (the teacher
   * chose "Grade again" after askToRegrade). `resuming`: nobody tapped
   * anything, so there is nothing to answer when it does not start. */
  async function gradeCaptured(fresh = false, resuming = false) {
    if (scanningRef.current) return;
    if (busyScanning || !captured.length) return;
    if (!ready()) return;
    if (gradingElsewhere) {
      toast.error("This class is being graded " + elsewhere + ". It will show here when it's done.");
      return;
    }
    if (failedPages.length) {
      toast.error(
        (failedPages.length === 1 ? "1 page didn't" : failedPages.length + " pages didn't") +
          " upload. Retry or leave out each one before grading.",
      );
      return;
    }
    if (lostPages.length) {
      toast.error(
        (lostPages.length === 1 ? "1 page was" : lostPages.length + " pages were") +
          " not uploaded before this page was reloaded. Add " +
          (lostPages.length === 1 ? "it" : "them") +
          " again, or leave " +
          (lostPages.length === 1 ? "it" : "them") +
          " out, before grading.",
      );
      return;
    }
    // ...and on the teacher's other device: a page that failed on the phone
    // is a student's work the computer would grade without (review of #188).
    if (otherFailed) {
      toast.error(
        (otherFailed === 1 ? "1 page didn't" : otherFailed + " pages didn't") +
          " upload on your other device. Retry or leave out each one there before grading.",
      );
      return;
    }
    // A stack uploaded whole is one pile on screen, but that pile is not a
    // student: the names split it. Grading it as declared piles put every
    // page under one student (G3).
    const explicit = piles.map((pile) => pile.length);
    const stackPiles = piles.map((pile) => pile.some((p) => p.stack));
    // More pages than one request can grade is nearly always a class set put
    // under one student. Said before anything is reserved; it used to come
    // back from the server as a refusal that named no reason a teacher could use.
    const long = writing ? -1 : piles.findIndex((pile, i) => !stackPiles[i] && pile.length > MAX_PAGES_PER_STUDENT);
    if (long >= 0) {
      toast.error(
        `Student ${long + 1} has ${piles[long].length} pages, and up to ${MAX_PAGES_PER_STUDENT} can be graded for one student. ` +
          "If this is several students' work, tap Start over and use Upload a whole stack, or tap Next student between them.",
      );
      return;
    }
    const plan = fresh ? null : planResume(progress, captured.map((p) => p.bodyId));
    if (plan?.kind === "changed") {
      // The pages are not the ones the saved answers were read from. Putting
      // those answers back by position is how one child's work lands on
      // another, so the app does not try: the teacher grades again.
      askToRegrade();
      return;
    }
    setScanning(true);
    // Only one tab, and one device, sends the class (SCAN-11).
    const letGo = await takeScanLock(a.id);
    lockRef.current = letGo;
    const mine = letGo ? await sync.claim() : "tab";
    if (mine !== "ok") {
      letGo?.();
      setScanning(false);
      if (mine === "tab") setOtherTab(true);
      else if (mine === "changed" && !resuming)
        toast.info("Your other device just changed this scan. Check it, then tap Grade again.");
      return;
    }
    try {
      let resumed = plan?.kind === "resume" ? progress : null;
      if (resumed?.key) {
        // Compared with the test as saved now, never this tab's copy of it: the
        // key may have been corrected on the other device.
        await reload();
        resumed = withCurrentKey(resumed, keyStamp(savedTest()));
        if (resumed !== progress)
          toast.info(
            "The test has changed since this class was sent for grading, so it is being graded again. Pages already graded are not charged again.",
          );
      }
      await gradePages(
        captured,
        explicit,
        resumed,
        plan?.kind === "resume" ? plan.pageGroups : null,
        stackPiles,
      );
    } catch (e) {
      // Show whatever got through before saying what went wrong. A class set
      // that stopped at student 18 has eighteen students already graded and
      // already billed; those go on screen to be confirmed and saved, and the
      // rest can be picked up by pressing Done again.
      const shown = partial.current?.graded.length
        ? showGraded(
            partial.current.pageGroups,
            partial.current.names,
            partial.current.graded,
            partial.current.ids,
            partial.current.nameIds,
            false,
            partial.current.stackIds,
          )
        : 0;
      const message =
        describeFailure(e, "The pages couldn't be read.", PAGES_KEPT) +
        (shown
          ? " " +
            shown +
            (shown === 1 ? " student was" : " students were") +
            " graded before it stopped — confirm those, then tap the Grade button for the rest."
          : " The pages are uploaded — you can try grading again.");
      // Out of scans is the one failure a teacher can actually do something
      // about, so it comes with somewhere to go rather than just bad news.
      if (isOutOfScans(message))
        toast.error(describeFailure(e, "The pages couldn't be read.", PAGES_KEPT), {
          action: {
            label: SEE_PLANS.label,
            onClick: () => window.location.assign(SEE_PLANS.href),
          },
        });
      else toast.error(message);
    } finally {
      letGo?.();
      setLetGoAt(Date.now());
      partial.current = null;
      setScanning(false);
      setStatus("");
    }
  }

  /** The desktop path: a whole stack at once, split by the name on each page. */
  async function startStackScan(list: FileList | null) {
    if (!list?.length || busyScanning) return;
    const picked = Array.from(list);
    if (!ready()) return;
    if (picked.length > MAX_PAGES) {
      toast.error("Scan up to " + MAX_PAGES + " pages at a time.");
      return;
    }
    if (gradingElsewhere) {
      toast.error("This class is being graded " + elsewhere + ". It will show here when it's done.");
      if (stack.current) stack.current.value = "";
      return;
    }
    setScanning(true);
    const letGo = await takeScanLock(a.id);
    if (!letGo) {
      setScanning(false);
      setOtherTab(true);
      if (stack.current) stack.current.value = "";
      return;
    }
    lockRef.current = letGo;
    noteOnTheWay(picked);
    const files = await openPdfs(picked, MAX_PAGES, true);
    if (!files) {
      letGo();
      setOnTheWay([]);
      setScanning(false);
      setStatus("");
      if (stack.current) stack.current.value = "";
      return;
    }
    // A new stack starts from nothing: progress from an earlier scan is not
    // this stack's, and would only trigger a "pages changed" prompt.
    setProgress(null);
    toast.dismiss("scan-regrade-" + a.id);
    setGroups(null);
    setDiscarded(new Set());
    setStatus("Uploading " + files.length + " page" + (files.length === 1 ? "" : "s") + "…");
    try {
      const pages: Page[] = [];
      clearFailed();
      // None is in a pile until all of them are up, so all wait together.
      const arrived = noteOnTheWay(files);
      let failures = 0;
      for (const [i, raw] of files.entries()) {
        let prepared;
        try {
          prepared = await preparePage(raw);
        } catch (e) {
          // Keep going; this one waits with a Retry button.
          pageFailed(raw, 0, pages.length, true, e);
          arrived[i]();
          failures++;
          continue;
        }
        pages.push({
          key: crypto.randomUUID(),
          label: raw.name || "Page",
          ...prepared,
          stack: true,
        });
      }
      setPiles([pages]);
      setOnTheWay([]);
      // Not graded with a page missing: the teacher retries it (or leaves it
      // out) first, then grades.
      if (!failures) await gradePages(pages, null);
    } catch (e) {
      toast.error(
        describeFailure(e, "The pages couldn't be read.", PAGES_KEPT) +
          " The pages are uploaded — you can try scanning again.",
      );
    } finally {
      letGo();
      setLetGoAt(Date.now());
      setOnTheWay([]);
      setScanning(false);
      setStatus("");
      if (stack.current) stack.current.value = "";
    }
  }

  function updateGroup(key: string, patch: Partial<ResolvedGroup>) {
    setGroups((g) => g && g.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function toggleDiscard(key: string) {
    setDiscarded((d) => {
      const next = new Set(d);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /**
   * Score a writing class set: one rubric call per matched student, holding all
   * that student's pages (one essay) -- the same request and cost as the
   * one-student panel. The pages were reserved up front in gradePages, so each
   * call finds them already paid and charges nothing again (the ledger charges a
   * page once, by its content hash). Each student is SAVED as it finishes, so a
   * reload or a locked phone loses no completed student, and a student already
   * scored is skipped on a resume -- nobody is scored or charged twice (PR #218).
   */
  async function gradeWritingAndSave(kept: ResolvedGroup[], replaceConfirmed: boolean) {
    setSaving(true);
    setStatus("Scoring each student’s writing against your rubric…");
    // Give every kept row a real student id: an existing match, or a student
    // created here for a row the teacher marked "new".
    const created: Student[] = [];
    const rows = kept.map((g) => {
      let studentId = g.studentId;
      if (!studentId) {
        const s: Student = {
          id: crypto.randomUUID(),
          classId: classroom.id,
          name: g.name.trim() || "Unnamed student",
          color: classroomColors[(students.length + created.length) % classroomColors.length],
          evidence: [],
          notes: "",
        };
        created.push(s);
        studentId = s.id;
      }
      return { key: g.key, studentId, pageUploadIds: g.pageUploadIds };
    });
    // Fold one student onto the LATEST workspace. The real fold lives in
    // lib/teacher-workflow.ts (foldWritingStudent) so the component and its
    // test run the SAME code: it keeps every student already in `ws` (a rename,
    // note, confirmed-grade evidence or deletion made elsewhere mid-run), adds
    // only this run's new students, and never touches the rubric (B1/B2,
    // round-4 review).
    const foldStudent = (
      ws: Workspace,
      row: { studentId: string; pageUploadIds: string[] },
      responses: StudentResponse[],
    ): Workspace => foldWritingStudent(ws, a.id, row, responses, created, reconcileEvidence, replaceConfirmed);

    // One save, rebased onto the latest server state and chained on the
    // revision the previous save returned. If a teacher save holds the lock it
    // waits and retries (SF3); on a conflict (another tab moved the server) it
    // reloads the latest and re-folds onto it, so an edit made elsewhere
    // survives (B2). Returns false only on a genuine, reported failure.
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const saveChained = async (build: (ws: Workspace) => Workspace, message?: string): Promise<boolean> => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const latest = latestSaved();
        const res = await saveWriting(build(latest.workspace), latest.revision, message);
        if (res.ok) return true;
        if (res.reason === "locked") {
          await sleep(300);
          continue;
        }
        if (res.reason === "conflict") {
          await reload();
          continue;
        }
        return false; // error: saveWriting already surfaced a message
      }
      toast.error("Your classroom kept changing while we saved. The students scored so far are saved; try the rest again.");
      return false;
    };

    let done = 0;
    let graded = 0;
    // Students already scored and saved before this run (a reload mid-scoring,
    // then Save again): skipped here, but they ARE scored, so they count toward
    // the total and must not be reported as "couldn't be scored" (G5).
    let alreadyScored = 0;
    let outOfScans = false;
    let saveFailed = false;
    let takenOver = false;
    // The other device saved the whole class while this one was asleep. A
    // check made while an essay was being scored can have found it out first.
    const finished = () => !sync.current()?.groups;
    // An account that does not answer costs ten seconds each time, so it is
    // asked again after a minute, not for every essay.
    let askFrom = 0;
    const ask = async () => {
      const asked = Date.now();
      const mine = await sync.claim();
      takenOver = mine === "elsewhere";
      if (mine === "ok" && Date.now() - asked > 8000) askFrom = Date.now() + 60_000;
    };

    // New students exist only in the browser until a save writes them, and the
    // scoring call checks its studentId against the SAVED workspace, so a new
    // student in the first row would 400 before any save (B3). Persist every
    // new student first.
    if (
      created.length &&
      !(await saveChained((ws) => withCreatedWritingStudents(ws, a.id, created, reconcileEvidence)))
    ) {
      setSaving(false);
      setStatus("");
      return;
    }
    // Write the created ids back onto the matching-screen rows: a row the
    // teacher marked "new" stays studentId: null in `groups` otherwise, so the
    // scan session, the leftover-pages count and a resume all read it as
    // unmatched -- which left the session un-cleared after scoring (B1b). Only
    // now that they are saved: a row holding an id nobody has could not be
    // scored again.
    if (created.length)
      setGroups((prev) =>
        prev
          ? prev.map((g) => {
              const r = rows.find((x) => x.key === g.key);
              return r && !g.studentId && g.name.trim() === kept.find((k) => k.key === g.key)?.name.trim()
                ? { ...g, studentId: r.studentId }
                : g;
            })
          : prev,
      );
    const changed = () =>
      changedPapers({ groups: groups ?? [], discarded }, sync.current(), (g) => rows.find((r) => r.key === g.key)?.studentId ?? null);
    const isChanged = (row: { key: string }) => changed().some((c) => c.was.key === row.key);

    try {
      for (const row of rows) {
        if (finished()) break;
        // Matched to someone else on the other device since the tap: left for
        // the teacher, below.
        if (isChanged(row)) continue;
        // Resume-safe, judged from the workspace the loop itself just saved
        // (plus anything saved in between) -- NOT the render's `a`, which never
        // advances inside this loop (B1a). A student already scored with these
        // exact pages is not scored or charged again.
        const current = latestSaved().workspace.assessments.find((x) => x.id === a.id) ?? a;
        if (!replaceConfirmed && writingRowSaved(current, row.studentId, row.pageUploadIds)) {
          done++;
          alreadyScored++;
          continue;
        }
        let responses: StudentResponse[] = [];
        try {
          const d = await withRetry(
            () =>
              analyzeRequest({
                mode: "writing",
                text: "",
                uploadIds: row.pageUploadIds,
                grade: a.grade,
                subject: a.subject,
                framework: a.framework,
                assessmentId: a.id,
                // An opaque id, never a name: the server checks the student is in
                // this assessment's class and does NOT put it in the prompt
                // (docs/student-data-flow.md section 4).
                studentId: row.studentId,
              }),
            {
              // One retry on a dropped call, then this student is left for the
              // teacher to score by hand; the rest of the class carries on.
              delays: [1500],
              retryable: isRetryableAnalyzeError,
              onRetry: (error) =>
                logAppEvent("ai_failure", {
                  message: "writing scoring failed; retrying: " + ((error as Error)?.message ?? ""),
                  assessmentId: a.id,
                  detail: { mode: "writing", kind: "error", retried: true },
                }),
            },
          );
          responses = d.result.responses as StudentResponse[];
        } catch (e) {
          if (isOutOfScans(describeFailure(e, ""))) {
            outOfScans = true;
            break;
          }
          logAppEvent("ai_failure", {
            message: "writing scoring failed: " + ((e as Error)?.message ?? ""),
            assessmentId: a.id,
            detail: { mode: "writing", kind: "error" },
          });
        }
        // Asked again before anything is filed: an essay takes long enough to
        // score for the other device to have changed whose it is.
        if (Date.now() >= askFrom) await ask();
        // The other device has the class now, and scores all of it, or has.
        if (takenOver || finished()) break;
        if (isChanged(row)) continue;
        const willGrade = responses.length > 0;
        setStatus("Scored " + (done + 1) + " of " + rows.length + "…");
        const ok = await saveChained(
          (ws) => foldStudent(ws, row, responses),
          graded + alreadyScored + (willGrade ? 1 : 0) + " of " + rows.length + " essays scored — confirm or change each trait",
        );
        if (!ok) {
          saveFailed = true;
          break;
        }
        if (willGrade) graded++;
        done++;
      }
      // However slow the account: what comes next clears the scan.
      if (!takenOver && !finished()) await ask();
    } catch (e) {
      toast.error(describeFailure(e, "The class set couldn’t be scored. The pages are saved.", PAGES_KEPT));
    } finally {
      setSaving(false);
      setStatus("");
    }
    // A save that genuinely failed leaves the scan as it is -- the workspace
    // was not persisted, so clearing or releasing now would strand it.
    if (saveFailed) return;
    if (finished()) return sayFinished(rows);

    // Which pages are done, judged from the workspace the loop just saved and
    // the rows' real student ids (new students included) -- NOT the stale
    // `groups`/`rowSaved`, which was the bug: every scored row read as unscored,
    // the session was never cleared, and "One student at a time" stayed hidden.
    // A discarded pile is covered too.
    const savedAssessment = latestSaved().workspace.assessments.find((x) => x.id === a.id) ?? a;
    const rowGroups = rows.map((r) => ({ key: r.key, pageUploadIds: r.pageUploadIds, name: "x", responses: [] as ResolvedGroup["responses"], studentId: r.studentId }));
    const discardedGroups = (groups ?? [])
      .filter((g) => discarded.has(g.key))
      .map((g) => ({ key: g.key, pageUploadIds: g.pageUploadIds, name: g.name, responses: [] as ResolvedGroup["responses"], studentId: g.studentId }));
    const left = pagesWithoutRow(
      piles,
      [...rowGroups, ...discardedGroups],
      discarded,
      (g) => !!g.studentId && writingRowSaved(savedAssessment, g.studentId, g.pageUploadIds),
    );

    const taken = piles.flat().map((p) => p.bodyId);
    const moved = changed();
    const old = moved.filter((m) => rows.some((r) => r.key === m.was.key && writingRowSaved(savedAssessment, r.studentId, r.pageUploadIds)));
    if (takenOver) {
      toast.info("Your other device is scoring this class now, so this one stopped. The students scored so far are saved.");
      sayCheck(old);
      return;
    }
    if (moved.length) {
      sayChanged(moved, old, "Score");
      return;
    }
    sayFiledTwice(savedAssessment, rows);
    const scored = graded + alreadyScored;
    const failed = rows.length - scored;
    if (outOfScans) {
      // One accurate message (SF5): no "Press Done" and "pages are saved" at
      // once. Already-scored students' pages are covered above, so they are
      // not kept as ungraded. keepForNextGrading stays silent here.
      if (left.length) keepForNextGrading(left, taken, { silent: true });
      else reset(taken);
      toast.error(
        scored +
          " of " +
          rows.length +
          " students were scored before your scan credits ran out. " +
          (left.length ? "The rest are kept here — add credits, then tap the “Grade” button to score them." : "Add credits to score the rest."),
        { action: { label: SEE_PLANS.label, onClick: () => window.location.assign(SEE_PLANS.href) } },
      );
      return;
    }
    if (left.length) keepForNextGrading(left, taken);
    else reset(taken);
    toast.success(
      scored +
        " student" +
        (scored === 1 ? "" : "s") +
        " scored from the scanned class set" +
        (created.length ? " (" + created.length + " new)" : "") +
        " — tap “One student at a time” to confirm or change each trait",
    );
    if (failed > 0)
      toast.warning(
        failed +
          (failed === 1 ? " student's writing" : " students' writing") +
          " couldn’t be scored. The pages are saved — score those on the one-student view.",
      );
  }

  /** Asks the account, just before a class is saved, whether the other device
   * has changed the scan: a correction made there seconds ago was saved over,
   * and pages added there were cleared unseen. If so, it is on screen now.
   * One tab and one device at a time, as for grading. Then runs `go`. */
  async function whenSavable(go: () => Promise<void>) {
    setSaving(true);
    const letGo = await takeScanLock(a.id);
    lockRef.current = letGo;
    try {
      let mine = letGo ? await sync.claim() : "tab";
      // Also what changed before the claim began: the save is made from the
      // rows as they were at the tap.
      if (mine === "ok" && (!sync.current()?.groups || changedPapers({ groups: groups ?? [], discarded }, sync.current()).length)) mine = "changed";
      if (mine === "ok") {
        toast.dismiss("scan-changed-" + a.id);
        return await go();
      }
      setSaving(false);
      toast.info(
        mine === "changed"
          ? "Your other device just changed this class. Nothing is saved yet: check it, then save again."
          : "This class is being graded or saved " + (mine === "tab" ? "in another tab" : "on your other device") + ". Nothing was saved here.",
      );
    } finally {
      letGo?.();
      if (letGo) setLetGoAt(Date.now());
      lockRef.current = null;
    }
  }

  /** `replaceConfirmed`: the teacher's answer to the re-scan question (G5);
   * undefined until asked. */
  async function saveAll(replaceConfirmed?: boolean) {
    // Not while pages are still landing (an add, a photo import, a camera
    // student uploading in the background): the save decides what to keep
    // from the piles as it starts, and then replaces them, so a page that
    // landed mid-save vanished with no message (review of #227).
    if (!groups || saving || splitting || busyScanning) return;
    // A page that did not upload waits with Retry / Leave it out. The save
    // ends by starting the next scan fresh, which clears that list -- and the
    // camera's saved copy of the photo with it -- so saving now lost the page
    // with no message (second review of #227). The teacher decides first.
    if (failedPages.length) {
      toast.error(
        failedPages.length +
          (failedPages.length === 1 ? " page has" : " pages have") +
          " not uploaded yet. Tap Retry, or Leave it out, before saving.",
      );
      return;
    }
    // The save starts the next scan clean, and the notice about a page that
    // never uploaded would go with it.
    if (lostPages.length) {
      toast.error(
        "Not saved yet: " +
          lostPages.map((p) => p.label).join(", ") +
          " did not upload before this page was reloaded. Answer the notice about it first.",
      );
      return;
    }
    const kept = groups.filter((g) => !discarded.has(g.key) && g.name.trim());
    if (!kept.length) {
      toast.error("Nothing to save — every group was discarded.");
      return;
    }
    // The button is disabled for this, but the check lives here too: a saved
    // ambiguity is a child's grades on another child, and that is not
    // something to leave resting on one piece of UI state.
    const open = kept.filter((g) => g.candidateIds.length > 0 || g.unassigned);
    if (open.length) {
      toast.error(
        open.length === 1
          ? "One paper still needs you to say whose it is. Choose a student, or discard it."
          : open.length +
              " papers still need you to say whose they are. Choose a student for each, or discard them.",
      );
      return;
    }
    // Writing branches here: each matched student's essay is scored on its own
    // against the rubric (review of PR #218). The ambiguity check above already
    // covers a name the roster could not narrow; this also hard-blocks two
    // piles confidently matched to ONE student -- in a rubric scoring that would
    // overwrite one student's scores with the other's. (Math only warns, since
    // a child can hand in two math sheets; a second essay for one student is the
    // shape of a misread name and must be resolved first.)
    if (writing) {
      const seen = new Set<string>();
      let duplicate = false;
      for (const g of kept)
        if (g.studentId) {
          if (seen.has(g.studentId)) duplicate = true;
          else seen.add(g.studentId);
        }
      if (duplicate) {
        toast.error(
          "Two papers are matched to the same student. Give each paper its own student — or discard one — before scoring.",
        );
        return;
      }
      if (replaceConfirmed === undefined) {
        const onRoster = new Set(students.map((s) => s.id));
        const scannedIds = kept
          .filter((g) => g.pageUploadIds.length)
          .map((g) => g.studentId)
          .filter((id): id is string => !!id && onRoster.has(id));
        if (confirmedGradesAtRisk(a, scannedIds).answers > 0) {
          setAskRescan(scannedIds);
          return;
        }
      }
      await whenSavable(() => gradeWritingAndSave(kept, replaceConfirmed === true));
      return;
    }
    // Students this scan would re-grade who already have grades the teacher
    // confirmed: ask before replacing any of them (G5).
    if (replaceConfirmed === undefined) {
      const onRoster = new Set(students.map((s) => s.id));
      // Only rows the save will actually apply (applyScannedGroups skips a row
      // with no pages or no answers).
      const scannedIds = kept
        .filter((g) => g.pageUploadIds.length && g.responses.length)
        .map((g) => g.studentId)
        .filter((id): id is string => !!id && onRoster.has(id));
      if (confirmedGradesAtRisk(a, scannedIds).answers > 0) {
        setAskRescan(scannedIds);
        return;
      }
    }
    await whenSavable(() => saveMatched(kept, replaceConfirmed === true));
  }

  /** Papers changed on the other device while the class was being saved. The
   * scan stays up and the teacher checks it. `filed`: those of them that had
   * been saved already, to the student they were matched to before. */
  function sayChanged(moved: { was: ResolvedGroup }[], filed: { was: ResolvedGroup }[], button: string) {
    toast.warning(
      (moved.length === 1 ? "1 paper was" : moved.length + " papers were") +
        " changed on your other device while this class was being saved. " +
        "Check the matches here, then tap " +
        button +
        " again.",
      { id: "scan-changed-" + a.id, duration: Infinity },
    );
    sayCheck(filed);
  }

  /** On its own: it still holds once the class is saved again. */
  function sayCheck(filed: { was: ResolvedGroup }[]) {
    if (!filed.length) return;
    const names = filed.map((m) => m.was.name.trim()).join(", ");
    toast.warning("Check the scores of " + names + ": they were saved before your other device changed the match.", {
      duration: Infinity,
    });
  }

  /** The other device saved the class and closed the scan while this one was
   * still at it (a phone asleep part-way). Its matches are not on the account
   * any more, so what was saved here is compared with what it saved. */
  async function sayFinished(rows: { studentId: string | null; pageUploadIds: string[] }[]) {
    await reload();
    const { workspace } = latestSaved();
    const saved = workspace.assessments.find((x) => x.id === a.id) ?? a;
    toast.info("Your other device saved or cleared this class, so this one stopped. The students saved so far are kept.");
    sayFiledTwice(saved, rows);
  }

  /** A match corrected after its first save (a reload part-way, or the other
   * device) leaves the work with both students, and only the teacher knows
   * whose scores are to go. So does a "new" row saved a second time: it may be
   * the child added before, or another of the same name, so it is not guessed. */
  function sayFiledTwice(saved: Assessment, rows: { studentId: string | null; pageUploadIds: string[] }[]) {
    const names = new Map(latestSaved().workspace.students.map((s) => [s.id, s.name]));
    const pairs = rows.flatMap((r) => {
      if (!r.studentId) return [];
      // One picture the teacher gave to two students here is no mistake.
      const meant = new Set(rows.filter((x) => x.pageUploadIds.some((id) => r.pageUploadIds.includes(id))).map((x) => x.studentId));
      const others = alsoFiledTo(saved, r.studentId, r.pageUploadIds).filter((id) => !meant.has(id) && names.has(id));
      return others.length ? [[...others, r.studentId].map((id) => names.get(id) ?? "Unnamed student").join(" and ")] : [];
    });
    if (pairs.length)
      toast.warning("The same pages are saved to two students: " + pairs.join("; ") + ". Check whose they are, and their scores.", {
        duration: Infinity,
      });
  }

  async function saveMatched(kept: ResolvedGroup[], replaceConfirmed: boolean) {
    if (!groups) return;
    setSaving(true);
    const result = applyScannedGroups(
      a,
      students,
      classroom.id,
      kept.map((g) => ({
        studentId: g.studentId,
        name: g.name,
        pageUploadIds: g.pageUploadIds,
        responses: g.responses,
        detectedName: g.detectedName,
        seenFits: g.seenFits,
      })),
      { replaceConfirmed },
    );
    const ok = await save(
      {
        ...w,
        // `students` is the active class only. Saving result.students alone
        // deleted every student in the teacher's other classes, with their
        // grades (12 Oct 2026); merge it back into the whole roster.
        students: reconcileEvidence(
          keepOtherClassStudents(w.students, students, result.students),
          result.assessment,
        ),
        assessments: w.assessments.map((x) => (x.id === a.id ? result.assessment : x)),
      },
      result.studentCount +
        " student" +
        (result.studentCount === 1 ? "" : "s") +
        " graded from the scanned stack" +
        (result.newStudents.length ? " (" + result.newStudents.length + " new)" : ""),
    );
    // The other device can have changed a match in the seconds this took.
    if (ok) await sync.claim();
    setSaving(false);
    if (ok && !sync.current()?.groups)
      return sayFinished(kept.map((g, i) => ({ studentId: result.createdFor.get(i)?.id ?? g.studentId, pageUploadIds: g.pageUploadIds })));
    const moved = ok ? changedPapers({ groups, discarded }, sync.current()) : [];
    if (moved.length) {
      // The new students are on the roster now: left "new", the next save
      // would add each of them a second time.
      setGroups((prev) =>
        prev
          ? prev.map((g) => {
              const at = kept.findIndex((k) => k.key === g.key && k.pageUploadIds.join() === g.pageUploadIds.join());
              const made = result.createdFor.get(at);
              return made && g.studentId === kept[at].studentId && g.name === kept[at].name ? { ...g, studentId: made.id, name: made.name } : g;
            })
          : prev,
      );
      sayChanged(moved, moved.filter((m) => kept.includes(m.was)), "Confirm & save");
      return;
    }
    if (ok) {
      sayFiledTwice(
        result.assessment,
        kept.map((g, i) => ({ studentId: result.createdFor.get(i)?.id ?? g.studentId, pageUploadIds: g.pageUploadIds })),
      );
      // Pages no row covers -- the rest of a run that stopped part-way, or
      // pages the other device added mid-grade -- are kept for the next
      // grading instead of cleared with the rest (G1).
      const left = pagesWithoutRow(piles, groups, discarded, rowSaved);
      const taken = piles.flat().map((p) => p.bodyId);
      if (left.length) keepForNextGrading(left, taken);
      else reset(taken);
      // Straight into grading by question, not the one-student-at-a-time list
      // further down: after confirming names Michael ended up working student
      // by student, which is the slow way through a class set.
      requestAnimationFrame(() =>
        document
          .getElementById("grade-by-question")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    }
  }

  /**
   * "These are 2 different students" (#125 follow-up a): a row whose pages
   * read the same first name one after the other was graded as one student.
   * Split it at the second reading and grade the two halves again, each as its
   * own student. The pages are already paid for, so this costs the teacher
   * nothing (the page ledger charges a page once); it is one more request on
   * our side. The first half keeps the row's match; the second is the
   * teacher's to match before saving.
   */
  async function splitGroup(g: ResolvedGroup, at: number) {
    const run = shownRun;
    if (!run || splitting || busyScanning || !belongsToRun(g, run)) return;
    const first = g.pageIndexes.slice(0, at);
    const second = g.pageIndexes.slice(at);
    if (!first.length || !second.length) return;
    // Writing never re-grades here. Each student's essay is scored on its own
    // against the rubric at save time (gradeWritingAndSave), not read off a
    // class_scan answer key -- so a split is a pure reshaping of the pages into
    // two rows, no AI call. The class_scan request below would always come back
    // empty on a rubric test and still spend a scan credit; the whole point of
    // the split is to let the teacher name the second student, which costs
    // nothing. The first half keeps the row's match; the second is unassigned.
    if (writing) {
      const firstIds = g.pageUploadIds.slice(0, at);
      const secondIds = g.pageUploadIds.slice(at);
      const rows: ResolvedGroup[] = ownNames(g)
        ? splitMixed(g, resolveScannedGroups([first, second], run.names, [], run.ids, students, run.nameIds, { others: otherPiles(g) }))
        : [
        { ...g, key: g.key + "-1", pageIndexes: first, pageUploadIds: firstIds, responses: [] },
        {
          ...g,
          key: g.key + "-2",
          pageIndexes: second,
          pageUploadIds: secondIds,
          responses: [],
          studentId: null,
          candidateIds: [],
          suggestedId: null,
          matchConfidence: 0,
          unassigned: "split",
          name: "",
          detectedName: "",
        },
      ];
      const same = (x: ResolvedGroup) => x.key === g.key && x.pageUploadIds.join() === g.pageUploadIds.join();
      // Positions as they are now: the other device's pages may have come in
      // while this was graded.
      const placed = alignRows(rows, shownRunRef.current?.ids ?? run.ids);
      setGroups((prev) => (prev ? prev.flatMap((x) => (same(x) ? placed : [x])) : prev));
      setDiscarded((d) => {
        if (!d.has(g.key)) return d;
        const next = new Set(d);
        next.add(g.key + "-1").add(g.key + "-2");
        return next;
      });
      toast.success(
        ownNames(g)
          ? "Split into two students. Check who each one is, then score."
          : "Split into two students. Choose who the second one is, then score.",
      );
      return;
    }
    setSplitting(g.key);
    try {
      const batches = planScanBatches([first, second], run.ids, activeQuestions(a).length);
      const graded = await gradeInBatches(
        batches,
        async (batch, index) =>
          withSeenFits(
            (
              await analyzeRequest({
                mode: "class_scan",
                uploadIds: batch.uploadIds,
                pageGroups: batch.groups,
                onlyQuestionIds: batch.onlyQuestionIds ?? [],
                batchIndex: index,
                grade: a.grade,
                subject: a.subject,
                framework: a.framework,
                assessmentId: a.id,
              })
            ).result,
            students,
          ),
        () => {},
        0,
        [],
        activeQuestions(a).length,
        undefined,
        undefined,
        a,
      );
      const [one, two] = resolveScannedGroups([first, second], run.names, graded, run.ids, students, run.nameIds, { others: otherPiles(g) });
      // A half that came back with no answers would be dropped on save, and that
      // student's paper with it: keep the row as it was instead (review).
      if (!one?.responses.length || !two?.responses.length)
        throw new Error("One of the two papers came back with no answers.");
      const rows: ResolvedGroup[] = ownNames(g)
        ? splitMixed(g, [one, two])
        : [
        { ...one, key: g.key + "-1", studentId: g.studentId, name: g.name, candidateIds: g.candidateIds, suggestedId: g.suggestedId, matchConfidence: g.matchConfidence, unassigned: g.unassigned },
        { ...two, key: g.key + "-2", studentId: null, candidateIds: [], suggestedId: null, matchConfidence: 0, unassigned: "split", name: two.detectedName || "" },
      ];
      // Only onto the same row: if the screen moved on while this graded (a new
      // scan, another device), nothing is replaced.
      const same = (x: ResolvedGroup) => x.key === g.key && x.pageUploadIds.join() === g.pageUploadIds.join();
      // Positions as they are now: the other device's pages may have come in
      // while this was graded.
      const placed = alignRows(rows, shownRunRef.current?.ids ?? run.ids);
      setGroups((prev) => (prev ? prev.flatMap((x) => (same(x) ? placed : [x])) : prev));
      setDiscarded((d) => {
        if (!d.has(g.key)) return d;
        const next = new Set(d);
        next.add(g.key + "-1").add(g.key + "-2");
        return next;
      });
      toast.success(
        ownNames(g)
          ? "Split into two students and graded again. Check who each one is."
          : "Split into two students and graded again. Choose who the second one is.",
      );
    } catch (e) {
      toast.error(describeFailure(e, "Couldn't grade the two papers separately. Nothing was changed — try again."));
    } finally {
      setSplitting(null);
    }
  }

  /** The row's pages, looked up in the run behind the screen, are exactly the
   * row's own uploads -- so a split never reads another run's names or grades
   * another run's pages (review: a stale run after a save or another device's
   * scan). */
  function belongsToRun(g: ResolvedGroup, run: NonNullable<typeof shownRun>) {
    return rowLinesUpWith(g, run.ids);
  }
  const splitAt = (g: ResolvedGroup) =>
    shownRun && belongsToRun(g, shownRun)
      ? (g.mixedAt ?? sameFirstNameSplit(g.pageIndexes, shownRun.names))
      : -1;
  /** Rows whose halves are each matched by their own pages. */
  const ownNames = (g: ResolvedGroup) => g.unassigned === "mixed" || g.unassigned === "long";
  const otherPiles = (g: ResolvedGroup) =>
    (groups ?? []).filter((x) => x.key !== g.key).map((x) => x.pageIndexes);
  /** The halves of a pile that carried two names (or ran long). Each has its own name, so
   * each is matched on its own -- and asked about again if it still holds two.
   * After a reload the name reads are gone: then both are the teacher's to
   * match. */
  function splitMixed(g: ResolvedGroup, halves: ResolvedGroup[]): ResolvedGroup[] {
    return halves.map((half, i) => ({
      ...half,
      key: g.key + "-" + (i + 1),
      ...(half.detectedName ? {} : { unassigned: "split" as const, name: "" }),
    }));
  }

  const openPile = piles[piles.length - 1];
  // Where the teacher is on the guided path: scanning, matching names, or
  // (once the class is saved) grading by question further down the page.
  const step = groups && groups.length ? 2 : captured.length || scanning ? 1 : a.responses.length ? 3 : 1;
  const finishedPiles = piles.filter((pile) => pile.length).length;

  const live = (groups ?? []).filter((g) => !discarded.has(g.key));
  // Papers the roster could not narrow to one student. The teacher answers
  // these; nothing is chosen for them, and nothing is saved until they have.
  // Pages on screen that no row covers: kept for the next grading on save.
  const notGraded = pagesWithoutRow(piles, groups, discarded, rowSaved).flat().length;
  const undecided = live.filter((g) => g.candidateIds.length > 0 || g.unassigned);
  // Two papers on one student. Not blocked -- a child really can hand in two
  // sheets -- but it is the shape a misread name makes, so it is said plainly
  // on both rows rather than left for the teacher to spot in the results.
  const perStudent = new Map<string, number>();
  for (const g of live)
    if (g.studentId) perStudent.set(g.studentId, (perStudent.get(g.studentId) ?? 0) + 1);
  const sharedWith = (g: ResolvedGroup) =>
    g.studentId ? (perStudent.get(g.studentId) ?? 0) : 0;
  // Writing hard-blocks two piles on one student (a rubric score would
  // overwrite the other's), unlike math which only warns (review of PR #218).
  const writingDuplicate = writing && [...perStudent.values()].some((n) => n > 1);
  const nameOfStudent = (id: string) => students.find((s) => s.id === id)?.name ?? "this student";
  const matchedIds = new Set(live.map((g) => g.studentId).filter((id): id is string => !!id));
  /** The teacher's answer for one row: a roster student, or "new". */
  function chooseStudent(g: ResolvedGroup, v: string) {
    const id = v === "new" ? null : v.replace("existing:", "");
    updateGroup(g.key, {
      studentId: id,
      name: id ? students.find((s) => s.id === id)?.name || g.name : g.detectedName || g.name,
      // Answered. The row stops being a question, including when the answer
      // is "add as a new student".
      candidateIds: [],
      unassigned: false,
      // The teacher chose; how sure the app was no longer matters.
      matchConfidence: 100,
      suggestedId: null,
    });
  }
  const firstNameRead = (g: ResolvedGroup) =>
    g.detectedName.trim().split(/\s+/)[0] || "";

  return (
    <div className="panel class-scan-panel">
      <SectionTitle
        title="Student work"
        description={
          writing
            ? "Photograph the whole class, tapping Next student between students (an essay usually runs several pages). The app reads each name and matches the pages; you check the matches, then each essay is scored against your rubric."
            : "Scan the class, match each paper to a student, then grade by question. Every page you put under one student is graded together, so a test that runs onto a second page still comes back whole."
        }
      />
      {/* One guided path (Ricky and Michael): scan, match names, grade.
          Everything else is still here, under More options. */}
      <ol className="guided-steps" aria-label="Steps" data-tour="work-steps">
        <li className={step === 1 ? "is-current" : step > 1 ? "is-done" : ""}>
          <span>1</span> Scan student work
        </li>
        <li className={step === 2 ? "is-current" : step > 2 ? "is-done" : ""}>
          <span>2</span> Match names
        </li>
        <li className={step === 3 ? "is-current" : ""}>
          <span>3</span> {writing ? "Score each essay" : "Grade by question"}
        </li>
      </ol>
      <input
        ref={stack}
        type="file"
        className="sr-only"
        multiple
        accept="application/pdf,image/jpeg,image/png,image/webp"
        aria-label="Upload a whole stack of scanned student pages at once"
        onChange={(e) => startStackScan(e.target.files)}
      />
      {!prep.ready && (
        <p className="cell-meta">
          {writing
            ? "Set up the writing rubric first, then scanning is enabled."
            : "Confirm the intended standards and the answer key first, then scanning is enabled."}
        </p>
      )}
      {prep.ready && (
        <div className="class-scan-capture">
          <input
            ref={camera}
            type="file"
            className="sr-only"
            accept="image/*"
            capture="environment"
            aria-label="Photograph a page of this student's work"
            onChange={(e) => addPages(e.target.files)}
          />
          <input
            ref={input}
            type="file"
            className="sr-only"
            multiple
            accept="application/pdf,image/jpeg,image/png,image/webp"
            aria-label="Choose pages of this student's work"
            onChange={(e) => addPages(e.target.files)}
          />
          <input
            ref={photos}
            type="file"
            className="sr-only"
            multiple
            accept="image/*"
            aria-label="Import a roll of photos of the whole class"
            onChange={(e) => {
              const picked = e.target.files ? Array.from(e.target.files) : [];
              // ready()/canAccept run again when the groups land, but checking
              // here means a teacher never orders a whole roll only to be told
              // the scan is not set up yet.
              if (picked.length && ready() && canAccept(picked.length)) setImportFiles(picked);
              if (photos.current) photos.current.value = "";
            }}
          />
          {cameraOpen && (
            <ScanCamera
              mode="class"
              assessmentId={a.id}
              budget={Math.max(0, MAX_PAGES - captured.length)}
              // Each student uploads when the teacher taps Next Student...
              onStudent={queueCameraStudent}
              // Failed pages waiting here with Retry: the camera never offers
              // them too.
              heldByPanel={failedPages.flatMap((f) => (f.shotId ? [f.shotId] : []))}
              // ...so Finished hands over only the student still open, and
              // hears back per page: one the panel refuses (setup not ready,
              // page limit) stays in the camera's saved copy, and the
              // teacher is told how many.
              onFinish={async (groups, onLanded, shotIds) => {
                setCameraOpen(false);
                const outcome = await Promise.all(
                  groups.map((g, gi) => queueCameraStudent(g, (i) => onLanded(gi, i), shotIds[gi])),
                );
                const kept = outcome.flat().filter((o) => o === "refused").length;
                if (kept)
                  toast.warning(
                    kept +
                      (kept === 1 ? " page wasn't" : " pages weren't") +
                      " added, so " +
                      (kept === 1 ? "it is" : "they are") +
                      " kept in the camera. Open the camera and tap Restore to add " +
                      (kept === 1 ? "it." : "them."),
                    { duration: 12000 },
                  );
                return outcome;
              }}
              onComplete={() => setCameraOpen(false)}
              onCancel={() => setCameraOpen(false)}
              onFallback={() => {
                setCameraOpen(false);
                camera.current?.click();
              }}
            />
          )}
          {importFiles && (
            <PhotoImport
              files={importFiles}
              onComplete={(groups) => {
                setImportFiles(null);
                if (groups.length) addCameraGroups(groups);
              }}
              onCancel={() => setImportFiles(null)}
            />
          )}
          {restored && captured.length > 0 && (
            <p className="cell-meta">
              Picked up where you left off — {captured.length} page
              {captured.length === 1 ? "" : "s"} across {piles.filter((p) => p.length).length}{" "}
              student{piles.filter((p) => p.length).length === 1 ? "" : "s"} were still
              waiting. Carry on, or start over.
            </p>
          )}
          {!groups && (
            <>
              <Action
                className="guided-primary"
                variant={captured.length ? "secondary" : ""}
                disabled={busyScanning || busy || saving}
                onClick={() => setCameraOpen(true)}
              >
                {adding ? <LoaderCircle className="spin" size={20} /> : <Camera size={20} />}
                {captured.length ? "Scan more student work" : "Scan student work"}
              </Action>
              <p className="cell-meta guided-hint">
                Take a photo of each page. Tap <strong>Next student</strong> between students,
                and <strong>Finished</strong> when the class is done.
                {writing && " Scoring costs one credit per page; all of one student's pages are read together in a single call."}
              </p>
              <p className="cell-meta">
                {captured.length === 0
                  ? "No pages scanned yet."
                  : finishedPiles +
                    " student" +
                    (finishedPiles === 1 ? "" : "s") +
                    " · " +
                    captured.length +
                    " page" +
                    (captured.length === 1 ? "" : "s") +
                    " scanned (up to " +
                    MAX_PAGES +
                    ")"}
              </p>
              {restored && captured.length > 0 && (
                <Action
                  variant="secondary small"
                  disabled={busyScanning || busy || saving}
                  onClick={() => setConfirmingReset(true)}
                >
                  <X size={15} />
                  Start over
                </Action>
              )}
            </>
          )}
          {failedPages.length > 0 && (
            <div className="review-notice failed-pages" data-tone="warn" role="status">
              <AlertCircle size={18} />
              <div>
                <p>
                  {failedPages.length === 1 ? "1 page didn't" : failedPages.length + " pages didn't"}{" "}
                  upload. Every other page is saved. Retry{" "}
                  {failedPages.length === 1 ? "it" : "each one"}, or leave it out, before grading.
                </p>
                <ul>
                  {failedPages.map((f) => (
                    <li key={f.key}>
                      <span>
                        {f.label}
                        {!f.stack && (f.pile < 0 ? <> · a new student</> : <> · student {f.pile + 1}</>)}
                        {/* Why, in the server's words: a refused file (too large, not an
                            image) is never fixed by Retry, and a teacher who is not told so
                            keeps tapping it (failure injection, 15 Dec 2026). */}
                        {f.reason && <span className="failed-page-reason"> — {f.reason}</span>}
                      </span>
                      <Action
                        variant="secondary small"
                        disabled={busyScanning || busy || saving}
                        onClick={() => void retryPage(f)}
                      >
                        <RotateCw size={15} />
                        Retry
                      </Action>
                      <button
                        className="text-link"
                        disabled={busyScanning || busy || saving}
                        onClick={() => dropFailed(f)}
                      >
                        Leave it out
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {lostPages.length > 0 && (
            <div className="review-notice failed-pages lost-pages" data-tone="warn" role="status">
              <AlertCircle size={18} />
              <div>
                <p>
                  {lostPages.length === 1 ? "1 page was" : lostPages.length + " pages were"} not uploaded
                  when this page was last closed or left: {lostPages.map((p) => p.label).join(", ")}. Add{" "}
                  {lostPages.length === 1 ? "it" : "them"} again if you still need{" "}
                  {lostPages.length === 1 ? "it" : "them"}, before grading.
                </p>
                <button
                  className="text-link"
                  disabled={busyScanning || busy || saving}
                  onClick={() => setLostPages([])}
                >
                  I’ve added {lostPages.length === 1 ? "it" : "them"}, or don’t need{" "}
                  {lostPages.length === 1 ? "it" : "them"}
                </button>
              </div>
            </div>
          )}
          {otherFailed > 0 && (
            <div className="review-notice failed-pages-elsewhere" data-tone="warn" role="status">
              <AlertCircle size={18} />
              <div>
                <p>
                  {(otherFailed === 1
                    ? "1 page didn't upload on your other device. Retry it there, or leave it out there,"
                    : otherFailed + " pages didn't upload on your other device. Retry each one there, or leave it out there,") +
                    " before grading."}
                </p>
                {/* A device never opened again must not block grading for
                    ever (review of #194): leave its pages out from here. */}
                <button className="text-link" disabled={busyScanning || busy || saving} onClick={() => setDismissing(true)}>
                  Leave {otherFailed === 1 ? "it" : "them"} out
                </button>
              </div>
            </div>
          )}
          <AlertDialog open={dismissing} onOpenChange={setDismissing}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {otherFailed === 1 ? "1 page" : otherFailed + " pages"} failed on another device — leave{" "}
                  {otherFailed === 1 ? "it" : "them"} out?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Grading here goes ahead without {otherFailed === 1 ? "it" : "them"}. The photo
                  {otherFailed === 1 ? " stays" : "s stay"} on that device; if it sends{" "}
                  {otherFailed === 1 ? "it" : "them"} again, you&apos;ll be asked again.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep waiting</AlertDialogCancel>
                <AlertDialogAction onClick={() => setDismissed(dismissFailed({ failed: { ...remoteFailed, [failedKey]: ownFailed }, dismissed }, failedKey))}>Leave {otherFailed === 1 ? "it" : "them"} out</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog open={confirmingReset} onOpenChange={setConfirmingReset}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Start over and clear{" "}
                  {captured.length === 1 ? "1 page" : "all " + captured.length + " pages"}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  This removes{" "}
                  {captured.length === 1 ? "the page you have scanned" : "all " + captured.length + " pages you have scanned"}
                  {groups ? ", along with the names you have matched," : ""} and cannot be undone. If
                  you are signed in on another phone or computer, it clears there too. Nothing you
                  have already graded and saved is affected.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep my pages</AlertDialogCancel>
                <AlertDialogAction onClick={() => reset()}>Start over</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {captured.length > 0 && !groups && (
            <Action
              className="guided-primary"
              disabled={busyScanning || busy || gradingElsewhere}
              onClick={() => void gradeCaptured()}
            >
              {scanning ? <LoaderCircle className="spin" size={20} /> : <Check size={20} />}
              {/* What this will cost, before they commit to it. A stack
                  already paid for -- a re-grade -- reads "uses 0 credits",
                  which is the question a teacher actually has at that
                  moment. */}
              {gradeButtonLabel(cost)}
            </Action>
          )}
          <details className="more-options">
            <summary>More options</summary>
            <p className="cell-meta">
              {captured.length === 0
                ? "Student 1 — add the first page."
                : "Student " +
                  piles.length +
                  " — " +
                  openPile.length +
                  " page" +
                  (openPile.length === 1 ? "" : "s") +
                  " so far · " +
                  captured.length +
                  " of " +
                  MAX_PAGES +
                  " scanned"}
            </p>
            <div className="review-heading-actions">
              <Action
                variant="secondary small"
                disabled={busyScanning || busy || saving}
                onClick={() => setCameraOpen(true)}
              >
                <Camera size={15} />
                Scan a page
              </Action>
              <Action
                variant="secondary small"
                disabled={busyScanning || busy || saving}
                onClick={() => input.current?.click()}
              >
                <ScanLine size={15} />
                Choose files
              </Action>
              <Action
                variant="secondary small"
                disabled={busyScanning || busy || saving}
                onClick={() => photos.current?.click()}
              >
                <Images size={15} />
                Import from Photos
              </Action>
              <Action
                variant="secondary small"
                disabled={busyScanning || busy || !openPile.length}
                onClick={nextStudent}
              >
                <UserPlus size={15} />
                Next student
              </Action>
              {captured.length > 0 && (
                <Action
                  variant="secondary small"
                  disabled={busyScanning || busy || saving}
                  onClick={undoLast}
                >
                  <Undo2 size={15} />
                  Undo last
                </Action>
              )}
              {captured.length > 0 && (
                <Action
                  variant="secondary small"
                  disabled={busyScanning || busy || saving}
                  onClick={() => setConfirmingReset(true)}
                >
                  <X size={15} />
                  Start over
                </Action>
              )}
              <Action
                variant="secondary small"
                disabled={busyScanning || busy || captured.length > 0}
                onClick={() => stack.current?.click()}
              >
                <ScanLine size={15} />
                Upload a whole stack instead
              </Action>
              {/* The class-set camera is the one primary way in (Michael, 2 Dec
                  2026: two camera buttons confused him). Scoring essays one
                  student at a time stays here, under More options, as the
                  backup -- before any page is scanned, same as before. */}
              {writing && onUseSingle && !captured.length && (
                // Full height, not "small": this is the only route into the
                // one-student writing flow, so it stays a comfortable tap
                // target (review of #222 -- "small" had dropped it to 37px).
                <Action variant="secondary" className="use-single" disabled={busyScanning || busy || saving} onClick={onUseSingle}>
                  <Upload size={15} />
                  One student at a time
                </Action>
              )}
            </div>
          </details>
        </div>
      )}
      {!online && (
        <p className="cell-meta" role="status">
          You&rsquo;re offline. Pages you have already scanned are safe — adding more
          needs the connection back.
        </p>
      )}
      {gradingElsewhere && !scanning && (
        <div className="read-document-status" role="status">
          <LoaderCircle className="spin" size={18} />
          <p>
            {groups
              ? `This class is being graded or saved ${elsewhere}.`
              : `This class is being graded ${elsewhere}. The students will appear here when it’s done.`}
          </p>
        </div>
      )}
      {sync.saveProblem && (
        // A save to the account that did not land (lib/scan-sync-notice.ts):
        // the other device cannot see this scan until it does.
        <div className="error-banner" role="alert">
          <span>{sync.saveProblem}</span>
        </div>
      )}
      {sync.notice && !gradingElsewhere && (
        <p className="cell-meta" role="status">
          {sync.notice}
        </p>
      )}
      {status && (
        <div className="read-document-status" role="status">
          <LoaderCircle className="spin" size={18} />
          <p>{status}</p>
        </div>
      )}
      {groups && groups.length > 0 && (
        <div className="class-scan-groups">
          <p className="cell-meta">
            Students are listed in the order you scanned them. Check each name against the
            paper — tap a picture to see it full size.
          </p>
          {groups.map((g) => {
            const firstPage = g.pageUploadIds[0];
            const suggested = g.suggestedId
              ? students.find((s) => s.id === g.suggestedId)
              : undefined;
            const chosen = g.studentId ?? "";
            return (
            <div
              className={
                "class-scan-row name-match-row" + (discarded.has(g.key) ? " discarded" : "")
              }
              key={g.key}
              // Which pages this row holds and whose they are, so a browser
              // check can pin every page to its student rather than search the
              // screen for names (three students could swap pages and a name
              // search would still pass).
              data-upload-ids={g.pageUploadIds.join(" ")}
              data-student-id={g.studentId ?? ""}
            >
              <div className="name-match-work">
                {firstPage && (
                  <button
                    type="button"
                    className="name-match-thumb"
                    onClick={() =>
                      setViewing({
                        src: "/api/uploads/" + firstPage,
                        alt: "First page of this student's work",
                      })
                    }
                    aria-label="Enlarge the first page of this student's work"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={"/api/uploads/" + firstPage} alt="First page of this student's work" />
                    <span className="work-sample-hint">
                      <ZoomIn size={12} /> Enlarge
                    </span>
                  </button>
                )}
                {g.nameUploadId && (
                  <NameCrop
                    src={"/api/uploads/" + g.nameUploadId}
                    box={g.nameBox}
                    onOpen={() =>
                      setViewing({
                        src: "/api/uploads/" + g.nameUploadId,
                        alt: "The top of the page, where the name is written",
                      })
                    }
                  />
                )}
              </div>
              <div className="class-scan-row-main name-match-main">
                <span className="cell-meta">
                  {g.pageUploadIds.length} page{g.pageUploadIds.length === 1 ? "" : "s"}
                  {g.detectedName ? " · read as “" + g.detectedName + "”" : " · no name read"}
                </span>
                <Pick
                  disabled={rowsLocked}
                  label={
                    g.candidateIds.length
                      ? "Which " + (firstNameRead(g) || "student") + "?"
                      : g.unassigned
                        ? "Whose paper is this?"
                        : "Match to a student"
                  }
                  // Nothing preselected while the question is open. An empty
                  // value cannot be saved, so a teacher who scrolls past this
                  // row is stopped rather than silently agreeing to a guess.
                  value={
                    g.candidateIds.length || g.unassigned
                      ? ""
                      : g.studentId
                        ? "existing:" + g.studentId
                        : "new"
                  }
                  onChange={(v) => {
                    if (!v) return;
                    chooseStudent(g, v);
                  }}
                  options={[
                    ...(g.unassigned && !g.candidateIds.length ? [{ value: "", label: "Choose a student…" }] : []),
                    ...(g.candidateIds.length
                      ? [
                          { value: "", label: "Choose a student…" },
                          ...g.candidateIds.map((id) => ({
                            value: "existing:" + id,
                            label: nameOfStudent(id) + (id === g.suggestedId ? " (best guess)" : ""),
                          })),
                        ]
                      : []),
                    { value: "new", label: "Add as a new student" },
                    ...[...students]
                      .filter((s) => !g.candidateIds.includes(s.id))
                      .sort((x, y) => compareByLastName(x.name, y.name))
                      .map((s) => ({
                        value: "existing:" + s.id,
                        label:
                          s.name +
                          // Blind matching goes faster when the names already
                          // used are marked: the paper in hand is most likely
                          // one of the students not yet matched.
                          (s.id !== chosen && matchedIds.has(s.id) ? " · already matched" : ""),
                      })),
                  ]}
                />
                {!g.studentId && !g.candidateIds.length && !g.unassigned && (
                  <input
                    className="class-scan-name-input"
                    aria-label="New student name"
                    disabled={rowsLocked}
                    value={g.name}
                    onChange={(e) => updateGroup(g.key, { name: e.target.value })}
                    placeholder="Student name"
                  />
                )}
                <div className="name-match-guess">
                  <span className="cell-meta">Match confidence</span>
                  <Score value={g.studentId || suggested ? g.matchConfidence : 0} />
                </div>
                {g.candidateIds.length > 0 && suggested && (
                  <div className="name-match-guess">
                    <span className="cell-meta">Best guess: {suggested.name}</span>
                    <Action
                      variant="secondary small"
                      disabled={rowsLocked}
                      onClick={() => chooseStudent(g, "existing:" + suggested.id)}
                    >
                      <Check size={14} /> Use {suggested.name}
                    </Action>
                  </div>
                )}
                {g.candidateIds.length > 0 && !g.unassigned && (
                  <p className="key-notice" role="status">
                    “{g.detectedName}” fits {g.candidateIds.length} students in this
                    class. Choose whose paper this is before saving.
                  </p>
                )}
                {g.unassigned && (
                  <p className="key-notice" role="status">
                    {g.unassigned === "split"
                      ? "You split this paper from another one. "
                      : g.unassigned === "mixed"
                      ? "More than one name was read in this pile: " +
                        (g.mixedNames ?? []).map((n) => "“" + n + "”").join(" and ") +
                        ". If this is two students’ work, split it so each is graded alone. "
                      : g.unassigned === "long"
                      ? "This paper has " + g.pageUploadIds.length + " pages, more than the others, and the extra ones have no name. They may be another student’s: if so, split them off. "
                      : g.unassigned === "clash"
                      ? "This paper was matched differently on your two devices" +
                        (g.clashNames?.length ? ": " + g.clashNames.map((n) => "“" + n + "”").join(" and ") : "") +
                        ". "
                      : g.unassigned === "unread"
                      ? "The name on this paper couldn’t be read clearly. "
                      : "“" + g.detectedName + "” was read on several papers, each after a different student. It may be printed on the sheet, or a student who isn’t on your roster. "}
                    Choose whose paper this is before saving.
                  </p>
                )}
                {splitAt(g) > 0 && !discarded.has(g.key) && (
                  <Action
                    variant="secondary small"
                    className="name-match-split"
                    disabled={busy || busyScanning || rowsLocked || !!splitting}
                    onClick={() => splitGroup(g, splitAt(g))}
                  >
                    {splitting === g.key ? <LoaderCircle className="spin" size={14} /> : <Users size={14} />}{" "}
                    These are 2 different students
                  </Action>
                )}
                {sharedWith(g) > 1 && (
                  <p className="key-notice" role="status">
                    {sharedWith(g) === 2 ? "Two" : sharedWith(g)} papers matched to{" "}
                    {nameOfStudent(g.studentId as string)}. Check which is whose.
                  </p>
                )}
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label={discarded.has(g.key) ? "Keep this group" : "Discard this group"}
                disabled={rowsLocked || !!splitting}
                onClick={() => toggleDiscard(g.key)}
              >
                {discarded.has(g.key) ? <Check size={16} /> : <X size={16} />}
              </button>
            </div>
            );
          })}
          <ConfirmRescan
            risk={confirmedGradesAtRisk(a, askRescan ?? [])}
            open={!!askRescan}
            onCancel={() => setAskRescan(null)}
            onKeep={() => {
              setAskRescan(null);
              void saveAll(false);
            }}
            onReplace={() => {
              setAskRescan(null);
              void saveAll(true);
            }}
          />
          {undecided.length > 0 && (
            <p className="key-notice" role="status">
              {undecided.length} paper{undecided.length === 1 ? " needs" : "s need"} you to say
              whose {undecided.length === 1 ? "it is" : "they are"}. Choose a student for{" "}
              {undecided.length === 1 ? "it" : "each"}, or discard {undecided.length === 1 ? "it" : "them"}, and then save.
            </p>
          )}
          {notGraded > 0 && (
            <p className="key-notice" role="status">
              {notGraded} scanned page{notGraded === 1 ? " is" : "s are"} not in a row that will be saved
              ({notGraded === 1 ? "it was" : "they were"} added after grading, here or on your other
              device, grading stopped part-way, or a row has no answers or no name).{" "}
              {notGraded === 1 ? "It stays" : "They stay"} here after you save, ready to grade.
            </p>
          )}
          {writingDuplicate && (
            <p className="key-notice" role="status">
              Two papers are matched to the same student. Give each paper its own student — or
              discard one — before scoring.
            </p>
          )}
          <div className="review-heading-actions">
            <Action
              disabled={saving || busy || busyScanning || gradingElsewhere || !!splitting || undecided.length > 0 || writingDuplicate}
              onClick={() => void saveAll()}
            >
              {saving ? <LoaderCircle className="spin" size={16} /> : <Users size={16} />}
              {writing ? "Score " : "Confirm & save "}
              {groups.length - discarded.size} student
              {groups.length - discarded.size === 1 ? "" : "s"}
            </Action>
            <Pill>{pageUploadIds.length} pages scanned</Pill>
          </div>
        </div>
      )}
      {viewing && (
        <ImageViewer src={viewing.src} alt={viewing.alt} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}
