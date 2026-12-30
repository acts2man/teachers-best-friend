"use client";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { Camera, Check, Info, LoaderCircle, RotateCcw, Upload, UserPlus, X, Zap, ZapOff } from "lucide-react";
import {
  burstFrames,
  cameraSupported,
  coverCrop,
  coverMapPoint,
  framingGuide,
  FILL_FOR_STEADY,
  OFF_SCREEN_SLACK,
  type FramingGuide,
  describeCameraError,
  laplacianVariance,
  reblurRatio,
  isBlurry,
  BLUR_LAPLACIAN_MIN,
  AUTO_CAPTURE_MIN_SHARPNESS,
  BLUR_REBLUR_MIN,
  partitionByGroup,
  rgbaToGray,
  videoConstraints,
} from "@/lib/camera";
import { clearShots, deleteShot, loadShots, restorableShots, saveShot, settleHandoff, type HandoffOutcome } from "@/lib/scan-store";
import { logAppEvent } from "@/lib/app-events-client";

/**
 * One captured page. `blob` is the full-size JPEG that is uploaded; `url` is an
 * object URL for a SMALL thumbnail of it, never the full page.
 *
 * Michael's Android slowed down around student 15 of 26. Every thumbnail in the
 * strip used to point at the full ~2000px photo, and a phone decodes an <img>
 * at its source size however small it is drawn: about 12 MB of memory per page,
 * held for every page in the set. By page 60 that is several hundred MB for a
 * strip of 46px squares. A thumbnail blob is a few KB and decodes to almost
 * nothing, so page 60 costs what page 1 did.
 */
type Shot = {
  id: string;
  url: string;
  blob: Blob;
  group: number;
  seq: number;
  /** Handed to onStudent at "Next student": uploading or uploaded, so no
   * longer the camera's to delete or to return from Finished. */
  sent?: boolean;
};

/** Width of the thumbnail kept for the strip at the bottom of the camera. */
export const THUMB_W = 96;

/** Frees a canvas's pixel buffer now rather than whenever the garbage
 * collector gets round to it -- on a phone that can be a long time, and a
 * 2000px canvas is 12 MB. */
function release(canvas: HTMLCanvasElement | null | undefined) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/** A small JPEG thumbnail of something drawable. */
function thumbBlob(source: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  const tw = THUMB_W;
  const th = Math.max(1, Math.round((h * tw) / Math.max(1, w)));
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const ctx = c.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(source, 0, 0, tw, th);
  return new Promise((resolve) =>
    c.toBlob(
      (b) => {
        release(c);
        resolve(b);
      },
      "image/jpeg",
      0.7,
    ),
  );
}

/** A thumbnail URL for a stored page, decoded at thumbnail size where the
 * browser supports it rather than at full resolution. */
async function thumbUrlFor(blob: Blob): Promise<string> {
  try {
    const bitmap = await createImageBitmap(blob, { resizeWidth: THUMB_W, resizeQuality: "low" });
    const small = await thumbBlob(bitmap, bitmap.width, bitmap.height);
    bitmap.close?.();
    if (small) return URL.createObjectURL(small);
  } catch {
    // Fall through: an old browser without resize options still gets a picture.
  }
  return URL.createObjectURL(blob);
}
type EdgeLib = typeof import("@/lib/edge-detect");
type SnapLib = typeof import("@/lib/auto-snap");
type TrackLib = typeof import("@/lib/page-tracker");
type DetectedQuad = { quad: import("@/lib/edge-detect").Quad; w: number; h: number; confident: boolean };

const AUTO_KEY = "tbf.scan.autoSnap";
const DETECT_W = 320; // downscaled working width for live detection
const CAPTURE_CAP = 2000; // long-edge cap; matches uprightPage's downstream cap
/** The smallest page (of the frame) worth outlining: it is told to come closer. */
const FAR_PAGE_MIN_AREA = 0.05;
/** Once "Hold steady" shows, the page may shrink this much (of the screen)
 * before it turns back to "Move closer", so the two do not flicker. */
const STEADY_SLACK = 0.04;
/** And once "Move back" shows, the page must come this much further in. */
const BACK_SLACK = 0.015;
/** No page found for this long: say what Auto is waiting for. */
const NO_PAGE_HINT_MS = 1500;
const DETECT_EVERY_MS = 120; // ~8 detections/sec keeps a mid-range phone smooth
const SETTLE_MS = 700; // let the stream focus/settle before the first capture
// On a borderline capture, grab a short burst and keep the sharpest frame -- the
// first frame after a tap (or an auto-snap) can be mid-refocus. When the live
// frame is already sharp, burstFrames() takes a single frame and skips the wait,
// so a good shot is instant (Ricky's speed ask). The fallback burst is 3 frames.
const BURST_FRAMES = 3;
const BURST_GAP_MS = 60; // ~120ms total across 3 frames, only when borderline
const SCORE_W = 320; // downscale width for the sharpness score (matches DETECT_W)
// Below this Laplacian-variance score a live frame is borderline (a burst is
// taken) and auto-capture waits. It is auto-capture's own cutoff (55, as it
// always was), kept apart from the Retake/Keep check on a finished photo --
// lib/camera.ts isBlurry, both measures required (review of #200).
const BLUR_THRESHOLD = AUTO_CAPTURE_MIN_SHARPNESS;
/** Set once the first-open tip has been shown on this device. */
const CAMERA_TIP_KEY = "tbf.camera.tip-seen";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Ask the live camera track for continuous autofocus. Best-effort: focusMode
 * isn't in the TS DOM lib and many cameras (or iOS Safari) don't support it, so
 * every failure is swallowed -- a fixed-focus camera just stays as it is.
 */
async function applyContinuousFocus(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  try {
    await track.applyConstraints({
      advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
    });
  } catch {
    /* unsupported — continuous focus is a nice-to-have, not required */
  }
}

/**
 * Tap-to-focus where the camera supports it: point the lens at the spot the
 * teacher tapped. Normalised 0..1 point of interest, single-shot focus. Support
 * is thin (mostly Chromium on Android), so this is wrapped and silent — a tap on
 * a camera that can't do it simply does nothing.
 */
async function focusAt(stream: MediaStream | null, xNorm: number, yNorm: number) {
  const track = stream?.getVideoTracks()[0];
  if (!track) return;
  try {
    await track.applyConstraints({
      advanced: [
        {
          focusMode: "single-shot",
          pointsOfInterest: [{ x: xNorm, y: yNorm }],
        } as unknown as MediaTrackConstraintSet,
      ],
    });
  } catch {
    /* unsupported — tap-to-focus is best-effort */
  }
}

function readAuto(): boolean {
  try {
    const v = localStorage.getItem(AUTO_KEY);
    return v === null ? true : v === "1"; // default Auto (Ricky); remembered after
  } catch {
    return true;
  }
}
function writeAuto(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? "1" : "0");
  } catch {
    /* private mode — the choice just won't persist */
  }
}

/**
 * A full-screen, rapid-fire camera for scanning student work.
 *
 * Instant shutter, no review step; "Next student" records a boundary and Done
 * returns the shots grouped per student. Two safety nets: closing with pages in
 * hand asks first, and every page is saved to IndexedDB as it's taken so an
 * interruption can be restored (lib/scan-store) — storage never blocks capture.
 *
 * Page edges are detected live and outlined, to guide framing and to decide
 * when to auto-snap. The capture itself is NOT cropped to the detected page: it
 * is exactly the region the full-screen preview shows (coverCrop), so whatever
 * the teacher sees on screen is what is saved. Auto-snap fires
 * only on a confident page; low confidence shows "Hold steady or tap the
 * shutter." Detection code is dependency-free and loaded only when the camera
 * opens. If the camera can't start, the teacher is sent to Upload.
 */
export function ScanCamera({
  mode,
  title,
  assessmentId,
  budget,
  onComplete,
  onStudent,
  onFinish,
  heldByPanel = [],
  onCancel,
  onFallback,
}: {
  mode: "single" | "class";
  title?: string;
  assessmentId: string;
  /** How many more pages this session may add before the batch cap is reached.
   *  Undefined means no cap (single-assessment scans). */
  budget?: number;
  onComplete: (groups: File[][]) => void;
  /** Class mode: called with a student's pages when the teacher taps "Next
   *  student", so they upload while scanning carries on. Resolves once they
   *  have landed; then they leave this device's restore store. Finished then
   *  returns only the pages not yet handed over. */
  onStudent?: (files: File[], onLanded: (index: number) => void, shotIds: string[]) => Promise<HandoffOutcome[]>;
  /** Class mode: Finished hands the pages not yet handed over to this
   *  instead of onComplete, and hears back per page, as onStudent does -- so
   *  a page the panel refuses stays in the saved copy instead of vanishing. */
  onFinish?: (
    groups: File[][],
    onLanded: (group: number, index: number) => void,
    shotIds: string[][],
  ) => Promise<HandoffOutcome[][]>;
  /** Pages the scan screen's Retry holds right now (their saved-copy ids):
   *  never offered again here, so the two never both add one. */
  heldByPanel?: string[];
  onCancel: () => void;
  onFallback: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const detectCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const shotsRef = useRef<Shot[]>([]);
  const seqRef = useRef(0);
  const groupRef = useRef(0);
  const autoRef = useRef(false);
  const edgeRef = useRef<EdgeLib | null>(null);
  const snapRef = useRef<SnapLib | null>(null);
  const trackLibRef = useRef<TrackLib | null>(null);
  const trackRef = useRef<import("@/lib/page-tracker").PageTrack | null>(null);
  const guideRef = useRef<FramingGuide>(null);
  const lastPageRef = useRef(0);
  const quadRef = useRef<DetectedQuad | null>(null);
  const snapStateRef = useRef<import("@/lib/auto-snap").AutoSnapState | null>(null);
  const lastDetectRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const shootRef = useRef<() => void>(() => {});
  // The stream's first frames on iOS are often blurry while it focuses and
  // settles, so capture waits for this.
  const settledRef = useRef(false);
  // The size of the most recent capture, for the diagnostic panel.
  const lastCaptureRef = useRef<{ w: number; h: number } | null>(null);
  // A burst takes a few frames over ~300ms; this guards against a second tap (or
  // an auto-snap) starting a second burst while one is already running.
  const capturingRef = useRef(false);
  // Sharpness scores for the diagnostic panel: the live preview frame, and the
  // sharpest frame of the last capture burst.
  const liveScoreRef = useRef(0);
  const lastScoreRef = useRef<number | null>(null);
  const lastReblurRef = useRef<number | null>(null);
  // A one-line tip the first time this device opens the camera (Ricky, 29 Oct
  // 2026: sitting makes the photo awkward to line up).
  const [tip, setTip] = useState(() => {
    try {
      return localStorage.getItem(CAMERA_TIP_KEY) !== "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(CAMERA_TIP_KEY, "1");
    } catch {
      /* private mode: the tip may show again next time, which is harmless */
    }
  }, []);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [shots, setShots] = useState<Shot[]>([]);
  const [group, setGroup] = useState(0);
  const [auto, setAuto] = useState(() => readAuto());
  const [lowConfidence, setLowConfidence] = useState(false);
  const [noPage, setNoPage] = useState(false);
  const [askNewPage, setAskNewPage] = useState(false);
  // "Move closer" / "Hold steady" from how much of the screen the page fills.
  const [guide, setGuide] = useState<FramingGuide>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(true);
  const [settled, setSettled] = useState(false);
  const [flash, setFlash] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [restorable, setRestorable] = useState<Shot[] | null>(null);
  // A manual capture that came back too blurry: held so the teacher can keep it
  // anyway or try again. (Auto-snap just skips a blurry frame silently.)
  const [blurryShot, setBlurryShot] = useState<{ canvas: HTMLCanvasElement; score: number; reblur: number } | null>(
    null,
  );
  const [tooBlurry, setTooBlurry] = useState(false);
  // Said out loud instead of swallowed (silent-failure audit, 14 Dec 2026):
  // a shutter press whose photo the browser could not encode (canvas.toBlob
  // answered null -- the flash fired, no page was added), and a phone that
  // would not keep the spare copy in IndexedDB that a reload brings back.
  const [shotLost, setShotLost] = useState(false);
  const shotLostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [noBackup, setNoBackup] = useState(false);
  const backupWarned = useRef(false);
  const noBackupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Hidden diagnostic panel (tap the "i"), and a tick that refreshes its live
  // numbers while it is open.
  const [diag, setDiag] = useState(false);
  const [diagText, setDiagText] = useState("");
  useEffect(() => {
    settledRef.current = settled;
  }, [settled]);

  // Lock page scroll while the camera is open (undone on close), so the page
  // behind the full-screen camera can't be scrolled by a stray drag.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);
  // The batch page cap. `atCap` blocks the shutter and auto-snap and shows a
  // banner, so a teacher is told at the moment they hit the limit instead of
  // scanning on and being turned away when they finish. atCapRef keeps the
  // detection loop (which fires auto-snap) from reading a stale value.
  // Counted against the budget as it was when the camera opened: pages handed
  // over at Next student land in the panel while the camera is still open,
  // and must not be counted twice.
  const [budgetAtOpen] = useState(budget);
  const atCap = budgetAtOpen != null && shots.length >= budgetAtOpen;
  const atCapRef = useRef(atCap);
  useEffect(() => {
    atCapRef.current = atCap;
  }, [atCap]);
  useEffect(() => {
    groupRef.current = group;
  }, [group]);
  useEffect(() => {
    autoRef.current = auto;
  }, [auto]);

  const stop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  // What the scan screen's Retry held when the camera opened.
  const heldAtOpen = useRef(new Set(heldByPanel));
  // Offer to restore pages left behind by an interruption for this assessment.
  useEffect(() => {
    let live = true;
    loadShots(assessmentId)
      .then((all) => {
        // Never a page handed over and landed or still uploading (it is the
        // scan panel's), nor a failed one the panel's Retry holds: offering
        // those put them in twice. (After a reload the scan screen lists the
        // failed ones itself.) A failed one it does not hold is offered, so it
        // is never lost.
        const stored = restorableShots(all, heldAtOpen.current);
        if (!live || !stored.length) return;
        return Promise.all(
          stored.map(async (s) => ({
            id: s.id,
            url: await thumbUrlFor(s.blob),
            blob: s.blob,
            group: s.group,
            seq: s.seq,
          })),
        ).then((shots) => {
          if (live) setRestorable(shots);
          else shots.forEach((x) => URL.revokeObjectURL(x.url));
        });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [assessmentId]);

  // Take a short burst of frames, cropped to exactly what the cover preview
  // shows, and keep the sharpest one -- the first frame after a tap/auto-snap is
  // often mid-refocus and blurriest. Returns the best canvas and its sharpness
  // score, or null if the video isn't ready.
  async function captureBurst(): Promise<{ canvas: HTMLCanvasElement; score: number; reblur: number } | null> {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const fw = video.videoWidth;
    const fh = video.videoHeight;
    // What the teacher actually sees: the preview fills the screen with
    // object-fit: cover, so crop the capture to exactly that visible region,
    // mapped back to frame pixels. Read the live video dimensions (iOS reports
    // them rotated only after playback starts) and the current on-screen size,
    // so a rotated phone or a landscape frame both come out matching the screen.
    const vw = video.clientWidth || window.innerWidth;
    const vh = video.clientHeight || window.innerHeight;
    const crop = coverCrop(fw, fh, vw, vh);
    const scale = Math.min(1, CAPTURE_CAP / Math.max(crop.w, crop.h));
    const outW = Math.max(1, Math.round(crop.w * scale));
    const outH = Math.max(1, Math.round(crop.h * scale));
    // A small grayscale copy to score each frame's sharpness on.
    const sw = Math.max(3, Math.min(SCORE_W, outW));
    const sh = Math.max(3, Math.round((outH * sw) / outW));
    const scorer = document.createElement("canvas");
    scorer.width = sw;
    scorer.height = sh;
    const sctx = scorer.getContext("2d", { willReadFrequently: true });

    // Two full-size canvases for the whole burst, swapped as a sharper frame
    // turns up, instead of a new 12 MB canvas per frame left for the garbage
    // collector -- five of those per page added up over a class set.
    let best: HTMLCanvasElement | null = null;
    let spare: HTMLCanvasElement | null = null;
    let bestScore = -Infinity;
    let bestGray: ArrayLike<number> | null = null;
    // Already-sharp live frame -> a single frame, no burst wait; borderline -> a
    // short burst and keep the sharpest.
    const frames = burstFrames(liveScoreRef.current, BLUR_THRESHOLD, BURST_FRAMES);
    for (let i = 0; i < frames; i++) {
      const cap: HTMLCanvasElement = spare ?? document.createElement("canvas");
      spare = null;
      cap.width = outW;
      cap.height = outH;
      const cctx = cap.getContext("2d");
      if (!cctx) break;
      cctx.drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, outW, outH);
      let score = 0;
      let gray: ArrayLike<number> | null = null;
      if (sctx) {
        sctx.drawImage(cap, 0, 0, sw, sh);
        gray = rgbaToGray(sctx.getImageData(0, 0, sw, sh).data);
        score = laplacianVariance(gray, sw, sh);
      }
      if (score > bestScore) {
        bestScore = score;
        bestGray = gray;
        spare = best;
        best = cap;
      } else {
        spare = cap;
      }
      if (i < frames - 1) await sleep(BURST_GAP_MS);
    }
    release(spare);
    release(scorer);
    // The chosen frame's second score, the one its content cannot fool.
    const reblur = bestGray ? reblurRatio(bestGray, sw, sh) : 100;
    return best ? { canvas: best, score: bestScore, reblur } : null;
  }

  // Buffer a captured canvas as a page (JPEG blob -> state + IndexedDB).
  function addShot(canvas: HTMLCanvasElement) {
    lastCaptureRef.current = { w: canvas.width, h: canvas.height };
    const captureGroup = groupRef.current;
    const seq = seqRef.current++;
    // The thumbnail is cut from the canvas before it is encoded and released,
    // so the strip never has to decode the full page again.
    const thumb = thumbBlob(canvas, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        release(canvas);
        if (!blob) {
          // The flash already fired, so without this the teacher believes the
          // page was taken. Usually the phone running short of memory.
          flashShotLost();
          logAppEvent("client_error", { message: "camera: a captured page could not be encoded (toBlob null)" });
          return;
        }
        const id = crypto.randomUUID();
        void thumb.then((small) => {
          const url = URL.createObjectURL(small ?? blob);
          setShots((s) => [...s, { id, url, blob, group: captureGroup, seq }]);
        });
        void saveShot({ id, assessmentId, group: captureGroup, seq, blob }).then(keptOrWarn);
      },
      "image/jpeg",
      0.92,
    );
    setFlash(true);
    setTimeout(() => setFlash(false), 120);
  }

  function flashShotLost() {
    setShotLost(true);
    if (shotLostTimer.current) clearTimeout(shotLostTimer.current);
    shotLostTimer.current = setTimeout(() => setShotLost(false), 4000);
  }

  /** The spare copy on this phone could not be written. The page itself is
   * still in memory and still uploads; what is lost is the copy a reload or a
   * closed tab would bring back. Said once per camera session. */
  function keptOrWarn(kept: boolean) {
    if (!kept) backupFailed();
  }

  function backupFailed() {
    if (backupWarned.current) return;
    backupWarned.current = true;
    setNoBackup(true);
    if (noBackupTimer.current) clearTimeout(noBackupTimer.current);
    noBackupTimer.current = setTimeout(() => setNoBackup(false), 8000);
    logAppEvent("client_error", {
      message: "camera: spare copy not saved on the device",
    });
  }

  function flashBlurryHint() {
    setTooBlurry(true);
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    blurTimerRef.current = setTimeout(() => setTooBlurry(false), 2200);
  }

  // Capture flow: wait for the stream to settle, take a sharpest-of-burst frame,
  // and only add it if it clears the blur threshold. A blurry manual shot is
  // offered as keep-anyway / try-again; a blurry auto-snap is skipped with a hint
  // (auto-snap keeps trying). `shoot` is a sync wrapper so the shutter onClick and
  // the auto-snap caller stay plain calls.
  async function captureNow(by: "teacher" | "auto" = "teacher") {
    if (!settledRef.current) return;
    if (capturingRef.current) return;
    // At the batch cap, take nothing more -- the banner tells the teacher to
    // finish and grade. Guards both the shutter and auto-snap, which funnel here.
    if (atCapRef.current) return;
    capturingRef.current = true;
    try {
      const res = await captureBurst();
      if (!res) return;
      lastScoreRef.current = res.score;
      lastReblurRef.current = res.reblur;
      // Checked right after the capture, on the phone: no upload, no AI.
      if (isBlurry({ laplacian: res.score, reblur: res.reblur })) {
        lastCaptureRef.current = { w: res.canvas.width, h: res.canvas.height };
        // Auto-snap keeps trying, with a hint. A shutter press is the teacher
        // asking for THIS photo, auto mode or not: it always gets Retake /
        // Keep (review of #200 -- in auto mode it was dropped silently).
        if (by === "auto") {
          flashBlurryHint();
          release(res.canvas);
        } else setBlurryShot(res);
        return;
      }
      addShot(res.canvas);
    } finally {
      capturingRef.current = false;
    }
  }
  function shoot() {
    void captureNow("teacher");
  }
  function autoShoot() {
    void captureNow("auto");
  }
  function keepBlurryShot() {
    if (blurryShot) addShot(blurryShot.canvas);
    setBlurryShot(null);
  }
  function discardBlurryShot() {
    release(blurryShot?.canvas);
    setBlurryShot(null);
  }
  useEffect(() => {
    shootRef.current = autoShoot;
  });

  // Load the (dependency-free) detection code only once the camera is open.
  useEffect(() => {
    let live = true;
    Promise.all([
      import("@/lib/edge-detect"),
      import("@/lib/auto-snap"),
      import("@/lib/page-tracker"),
    ]).then(([edge, snap, tracker]) => {
      if (!live) return;
      edgeRef.current = edge;
      snapRef.current = snap;
      trackLibRef.current = tracker;
      trackRef.current = tracker.initialPageTrack;
      snapStateRef.current = snap.initialAutoSnapState;
    });
    return () => {
      live = false;
    };
  }, []);

  // Live detection + auto-snap loop.
  useEffect(() => {
    function frame(now: number) {
      rafRef.current = requestAnimationFrame(frame);
      const video = videoRef.current;
      const edge = edgeRef.current;
      const dc = detectCanvasRef.current;
      const oc = overlayCanvasRef.current;
      const tracker = trackLibRef.current;
      if (!video || !video.videoWidth || !edge || !tracker || !dc || !oc) return;
      if (now - lastDetectRef.current < DETECT_EVERY_MS) return;
      lastDetectRef.current = now;

      const fw = video.videoWidth;
      const fh = video.videoHeight;
      // Detection runs on a small copy of the whole frame (frame aspect).
      const dw = DETECT_W;
      const dh = Math.max(1, Math.round((DETECT_W * fh) / fw));
      if (dc.width !== dw || dc.height !== dh) {
        dc.width = dw;
        dc.height = dh;
      }
      // The overlay is sized to the on-screen viewport, not the frame, so the
      // outline can be drawn where the page actually appears under cover.
      const vw = Math.max(1, Math.round(video.clientWidth || window.innerWidth));
      const vh = Math.max(1, Math.round(video.clientHeight || window.innerHeight));
      if (oc.width !== vw || oc.height !== vh) {
        oc.width = vw;
        oc.height = vh;
      }
      const dctx = dc.getContext("2d", { willReadFrequently: true });
      const octx = oc.getContext("2d");
      if (!dctx || !octx) return;
      dctx.drawImage(video, 0, 0, dw, dh);
      const imgData = dctx.getImageData(0, 0, dw, dh);
      // Score the live frame's sharpness on the same downscale the capture uses,
      // so the auto-snap gate and the threshold are comparable.
      const gray = rgbaToGray(imgData.data);
      liveScoreRef.current = laplacianVariance(gray, dw, dh);
      const sharp = liveScoreRef.current >= BLUR_THRESHOLD;
      // One look per frame, steadied across frames: the outline appears once
      // two looks agree, follows the page, and never leaps about.
      const before = trackRef.current ?? tracker.initialPageTrack;
      const found = edge.findDocumentQuad(imgData, { minAreaFraction: FAR_PAGE_MIN_AREA, near: before.shown });
      const track = tracker.trackPage(before, found, dw);
      trackRef.current = track;
      const quad = track.shown;

      octx.clearRect(0, 0, vw, vh);
      // Map each corner from the detection frame into the visible cover space,
      // so the outline sits on the page exactly as it appears on screen -- and
      // the framing guide measures the page against what the photo will hold.
      const onScreen = quad ? quad.map((p) => coverMapPoint(p.x, p.y, dw, dh, vw, vh)) : null;
      const nextGuide = framingGuide(
        onScreen,
        vw,
        vh,
        guideRef.current === "steady" ? FILL_FOR_STEADY - STEADY_SLACK : FILL_FOR_STEADY,
        guideRef.current === "back" ? OFF_SCREEN_SLACK - BACK_SLACK : OFF_SCREEN_SLACK,
      );
      guideRef.current = nextGuide;
      setGuide(nextGuide);
      // Big enough and all on the screen is the guide's call, so "Hold steady"
      // and auto-capture agree. The top edge may be anywhere on the screen:
      // nothing is cropped to this outline.
      const confident =
        !!quad &&
        nextGuide === "steady" &&
        edge.isConfidentQuad(quad, dw, dh, { minAreaFraction: 0, topMargin: 1 });
      quadRef.current = quad ? { quad, w: dw, h: dh, confident } : null;
      setLowConfidence(!!quad && !confident);
      if (quad || !lastPageRef.current) lastPageRef.current = now;
      setNoPage(now - lastPageRef.current > NO_PAGE_HINT_MS);
      if (quad && onScreen) {
        const pts = onScreen;
        // Solid green on a confident page; dashed/soft when only a guess.
        octx.lineWidth = confident ? 2.5 : 2;
        octx.strokeStyle = confident ? "rgba(120,230,170,0.95)" : "rgba(245,205,110,0.9)";
        octx.fillStyle = confident ? "rgba(120,230,170,0.14)" : "rgba(245,205,110,0.08)";
        octx.setLineDash(confident ? [] : [6, 5]);
        octx.beginPath();
        octx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) octx.lineTo(pts[i].x, pts[i].y);
        octx.closePath();
        octx.fill();
        octx.stroke();
      }

      // Auto-snap only on a confident AND sharp page, and only once the stream
      // has settled, so it never fires on a blurry or out-of-focus frame; feed
      // null otherwise so the hold timer resets.
      const snap = snapRef.current;
      if (autoRef.current && settledRef.current && snap && snapStateRef.current) {
        const r = snap.autoSnapStep(snapStateRef.current, {
          quad: confident && sharp ? track.latest : null,
          now,
          missed: track.misses > 0,
          page: track.latest ? snap.pageLook(gray, dw, dh, track.latest) : null,
        });
        snapStateRef.current = r.state;
        if (r.fire && !atCapRef.current) shootRef.current();
        setAskNewPage(!!quad && snap.maybeNewPage(r.state, now));
      }
    }
    rafRef.current = requestAnimationFrame(frame);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      if (!cameraSupported()) {
        setError(describeCameraError({ name: "NotSupported" }));
        setStarting(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia(
          videoConstraints("environment"),
        );
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        // Many browsers only apply focus through the live track, not the initial
        // getUserMedia constraints, so ask again here. Best-effort: a camera that
        // doesn't support focusMode throws, and a fixed-focus camera is fine as
        // is -- neither should stop the scan.
        void applyContinuousFocus(stream);
        setStarting(false);
        // Give the stream a moment to focus and settle before allowing a
        // capture -- iOS hands back a sharp frame a beat after playback starts.
        setTimeout(() => {
          if (!cancelled) setSettled(true);
        }, SETTLE_MS);
      } catch (e) {
        if (!cancelled) {
          setError(describeCameraError(e));
          setStarting(false);
        }
      }
    }
    start();
    return () => {
      cancelled = true;
      stop();
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
      if (shotLostTimer.current) clearTimeout(shotLostTimer.current);
      if (noBackupTimer.current) clearTimeout(noBackupTimer.current);
      shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url));
    };
  }, [stop]);

  function tapToFocus(e: MouseEvent<HTMLVideoElement>) {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    void focusAt(streamRef.current, x, y);
  }

  // A plain-text dump Ricky can screenshot if anything is still off: the frame
  // the camera is delivering, the track's own settings, the screen orientation,
  // and the size of the last capture. Read live from the video and track. Called
  // from the interval below (never during render), so reading refs is safe.
  function diagnostics(): string {
    const v = videoRef.current;
    const track = streamRef.current?.getVideoTracks?.()[0];
    const s = (track?.getSettings?.() ?? {}) as Record<string, unknown>;
    const orient =
      (typeof screen !== "undefined" && screen.orientation?.type) ||
      (typeof window !== "undefined" && window.innerHeight >= window.innerWidth
        ? "portrait"
        : "landscape");
    const cap = lastCaptureRef.current;
    const lines = [
      "video frame: " + (v ? v.videoWidth + " x " + v.videoHeight : "—"),
      "screen (css): " +
        (v ? v.clientWidth + " x " + v.clientHeight : "—") +
        "  dpr " + (typeof window !== "undefined" ? window.devicePixelRatio : "—"),
      "orientation: " + orient,
      "track w x h: " + (s.width ?? "—") + " x " + (s.height ?? "—"),
      "track aspectRatio: " + (s.aspectRatio ?? "—"),
      "track facingMode: " + (s.facingMode ?? "—"),
      "track focusMode: " + ((s as { focusMode?: unknown }).focusMode ?? "—"),
      "settled: " + settledRef.current,
      "live sharpness: " + liveScoreRef.current.toFixed(0) + " (auto-capture at " + BLUR_THRESHOLD + "+)",
      "last capture: " + (cap ? cap.w + " x " + cap.h : "—"),
      "last capture score: " +
        (lastScoreRef.current == null ? "—" : lastScoreRef.current.toFixed(0)) +
        " (blurry if < " + BLUR_LAPLACIAN_MIN + " and re-blur < " + BLUR_REBLUR_MIN + "%)",
      "last capture re-blur: " +
        (lastReblurRef.current == null ? "—" : lastReblurRef.current + "%") +
        " (both must agree)",
    ];
    return lines.join("\n");
  }

  // Refresh the diagnostic numbers a few times a second while the panel is open.
  // The refs are read inside the interval callback (not during render), and the
  // text is held in state so the render path never touches a ref.
  useEffect(() => {
    if (!diag) return;
    const id = setInterval(() => setDiagText(diagnostics()), 300);
    return () => clearInterval(id);
  }, [diag]);

  function toggleAuto() {
    setAuto((a) => {
      const next = !a;
      writeAuto(next);
      if (snapRef.current) snapStateRef.current = snapRef.current.initialAutoSnapState;
      return next;
    });
  }

  function removeShot(id: string) {
    if (shotsRef.current.find((x) => x.id === id)?.sent) return;
    setShots((s) => {
      const hit = s.find((x) => x.id === id);
      if (hit) URL.revokeObjectURL(hit.url);
      return s.filter((x) => x.id !== id);
    });
    void deleteShot(id).catch(() => {});
  }

  /** A page's saved copy, with or without the "sent" mark. */
  const stored = (shot: Shot, sent: boolean) =>
    saveShot({ id: shot.id, assessmentId, group: shot.group, seq: shot.seq, blob: shot.blob, sent }).then(keptOrWarn);

  /** Hands pages to the panel and keeps each in exactly one place: its saved
   * copy goes the moment it lands, and settleHandoff says what happens to the
   * rest once the panel answers (failed: kept, flagged by the panel, whose Retry holds it; refused:
   * back to the camera). `start` gets the per-page landing callback. */
  function handOver(pages: Shot[], start: (onLanded: (index: number) => void) => Promise<HandoffOutcome[]>) {
    const ids = pages.map((x) => x.id);
    const sent = new Set(ids);
    setShots((s) => s.map((x) => (sent.has(x.id) ? { ...x, sent: true } : x)));
    // The mark is saved with the page, so a reload never offers it again.
    for (const shot of pages) void stored(shot, true);
    const landed = new Set<string>();
    const apply = (outcome: HandoffOutcome[] | "rejected") => {
      // A failed page keeps its saved copy: the scan screen flags it (it knows
      // the page's student) and holds it with Retry -- after a reload too.
      const { giveBack } = settleHandoff(ids, outcome, landed);
      const back = new Set(giveBack);
      setShots((s) => s.map((x) => (back.has(x.id) ? { ...x, sent: false } : x)));
      for (const shot of pages) if (back.has(shot.id)) void stored(shot, false);
    };
    void start((i) => {
      // Landed in its pile: only now does the saved copy go.
      landed.add(ids[i]);
      void deleteShot(ids[i]).catch(() => {});
    }).then(apply, () => apply("rejected"));
  }

  function nextStudent() {
    const current = shots.filter((x) => x.group === group && !x.sent);
    if (!current.length) return;
    if (onStudent) {
      // This student's pages go now; the teacher keeps scanning the next.
      const files = current.map(
        (shot, pi) => new File([shot.blob], `scan-${group + 1}-${pi + 1}.jpg`, { type: "image/jpeg" }),
      );
      handOver(current, (onLanded) => onStudent(files, onLanded, current.map((x) => x.id)));
    }
    setGroup((g) => g + 1);
  }

  function done() {
    setFinishing(true);
    if (onFinish) {
      // Class mode: the pages not yet handed over go now, per page as at Next
      // student. Nothing is wiped up front: a page leaves the saved copy only
      // when it lands (a failed one stays, flagged, while it waits with
      // Retry), and one the panel refuses stays there for the next time the
      // camera opens.
      const byGroup = partitionByGroup(shots.filter((x) => !x.sent), group + 1);
      const pages = byGroup.flat();
      const files = byGroup.map((g, gi) =>
        g.map((shot, pi) => new File([shot.blob], `scan-${gi + 1}-${pi + 1}.jpg`, { type: "image/jpeg" })),
      );
      // Where page k of the flat list sits in its group.
      const at = byGroup.flatMap((g, gi) => g.map((_, pi) => [gi, pi] as const));
      handOver(pages, (onLanded) =>
        onFinish(
          files,
          (gi, pi) => onLanded(at.findIndex(([g, p]) => g === gi && p === pi)),
          byGroup.map((g) => g.map((x) => x.id)),
        ).then((outs) =>
          at.map(([gi, pi]) => outs[gi]?.[pi] ?? "refused"),
        ),
      );
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      stop();
      return;
    }
    const groups = partitionByGroup(shots.filter((x) => !x.sent), group + 1).map((g, gi) =>
      g.map(
        (shot, pi) =>
          new File([shot.blob], `scan-${gi + 1}-${pi + 1}.jpg`, { type: "image/jpeg" }),
      ),
    );
    void clearShots(assessmentId).catch(() => {});
    shots.forEach((s) => URL.revokeObjectURL(s.url));
    stop();
    onComplete(groups);
  }

  function leave(handler: () => void) {
    shots.forEach((s) => URL.revokeObjectURL(s.url));
    stop();
    handler();
  }

  // Pages handed over at Next student are the panel's now: closing keeps them.
  const unsent = shots.filter((x) => !x.sent).length;
  function requestClose() {
    if (unsent > 0) setConfirmDiscard(true);
    else leave(onCancel);
  }
  function discardAndClose() {
    void clearShots(assessmentId).catch(() => {});
    leave(onCancel);
  }

  function restore() {
    if (!restorable) return;
    // A restored failed page is the camera's again: no longer flagged, so the
    // scan screen stops waiting on it; Finished sends it.
    for (const s of restorable) void stored(s, false);
    setShots(restorable);
    setGroup(restorable.reduce((m, s) => Math.max(m, s.group), 0));
    seqRef.current = restorable.reduce((m, s) => Math.max(m, s.seq + 1), 0);
    setRestorable(null);
  }
  function discardRestorable() {
    restorable?.forEach((s) => URL.revokeObjectURL(s.url));
    void clearShots(assessmentId).catch(() => {});
    setRestorable(null);
  }

  const inCurrent = shots.filter((s) => s.group === group).length;

  if (error) {
    const errorView = (
      <div className="scan-camera" role="dialog" aria-modal="true" aria-label="Camera">
        <div className="scan-camera-error">
          <Camera size={30} />
          <p>{error}</p>
          <div className="scan-camera-side" style={{ justifyContent: "center" }}>
            <button type="button" className="scan-camera-btn primary" onClick={() => leave(onFallback)}>
              <Upload size={16} /> Use Upload
            </button>
            <button type="button" className="scan-camera-btn" onClick={() => leave(onCancel)}>
              Close
            </button>
          </div>
        </div>
      </div>
    );
    return typeof document === "undefined" ? null : createPortal(errorView, document.body);
  }

  const view = (
    <div className="scan-camera" role="dialog" aria-modal="true" aria-label="Scan student work">
      <video
        ref={videoRef}
        className="scan-camera-video"
        muted
        playsInline
        autoPlay
        onClick={tapToFocus}
        aria-label="Camera preview — tap to focus"
      />
      <canvas ref={overlayCanvasRef} className="scan-camera-overlay" aria-hidden="true" />
      <canvas ref={detectCanvasRef} className="sr-only" aria-hidden="true" />
      {flash && <div className="scan-camera-flash" aria-hidden="true" />}
      <div className="scan-camera-top">
        {/* Ricky (26 Oct 2026): bold and prominent, naming the page the next
            photo will be -- "Student 1, Page 1" before the first. */}
        <span className="scan-camera-count" aria-live="polite">
          {title && <small>{title}</small>}
          {mode === "class"
            ? "Student " + (group + 1) + ", Page " + (inCurrent + 1)
            : "Page " + (shots.length + 1)}
        </span>
        <div className="scan-camera-side" style={{ flex: "0 0 auto" }}>
          <button
            type="button"
            className={"scan-camera-btn" + (auto ? " primary" : "")}
            aria-pressed={auto}
            aria-label={auto ? "Auto capture on — switch to manual" : "Auto capture off — switch to auto"}
            onClick={toggleAuto}
          >
            {auto ? <Zap size={15} /> : <ZapOff size={15} />} {auto ? "Auto" : "Manual"}
          </button>
          <button
            type="button"
            className="scan-camera-icon-btn"
            aria-label="Camera diagnostics"
            aria-pressed={diag}
            onClick={() => setDiag((d) => !d)}
          >
            <Info size={18} />
          </button>
          <button
            type="button"
            className="scan-camera-icon-btn"
            aria-label="Close camera"
            onClick={requestClose}
          >
            <X size={20} />
          </button>
        </div>
      </div>
      {diag && (
        <pre className="scan-camera-diag" aria-label="Camera diagnostics">
          {diagText}
        </pre>
      )}
      {starting && (
        <div className="scan-camera-starting" role="status">
          <LoaderCircle className="spin" size={22} /> Starting camera…
        </div>
      )}
      {!starting && !settled && (
        <div className="scan-camera-hint" role="status">
          Focusing…
        </div>
      )}
      {tip && !starting && shots.length === 0 && (
        <div className="scan-camera-tip" role="note">
          <span>Best results: stand and hold the phone over the page.</span>
          <button type="button" aria-label="Dismiss tip" onClick={() => setTip(false)}>
            <X size={16} />
          </button>
        </div>
      )}
      {!starting && shotLost && (
        <div className="scan-camera-hint cap" role="alert">
          That photo didn&rsquo;t save. Please take it again.
        </div>
      )}
      {!starting && !shotLost && !atCap && noBackup && (
        <div className="scan-camera-hint cap" role="alert">
          This phone couldn&rsquo;t keep a spare copy of your photos. Keep this page open until
          they&rsquo;ve uploaded.
        </div>
      )}
      {!starting && settled && !shotLost && !noBackup && tooBlurry && (
        <div className="scan-camera-hint" role="status">
          Too blurry — hold steady, a little farther from the page
        </div>
      )}
      {/* Not beside "Move closer" or "Move back": they would contradict each other. */}
      {!starting && settled && !tooBlurry && auto && lowConfidence && !atCap && guide !== "closer" && guide !== "back" && (
        <div className="scan-camera-hint" role="status">
          Hold steady or tap the shutter
        </div>
      )}
      {!starting && settled && !tooBlurry && !shotLost && !noBackup && auto && noPage && !atCap && (
        <div className="scan-camera-hint" role="status">
          Fit the whole page in view, or tap the shutter
        </div>
      )}
      {!starting && settled && !tooBlurry && !shotLost && !noBackup && auto && askNewPage && !lowConfidence && !atCap && (
        <div className="scan-camera-hint" role="status">
          New page? Tap the shutter
        </div>
      )}
      {!starting && atCap && (
        <div className="scan-camera-hint cap" role="status">
          That&rsquo;s the most pages you can scan in one batch. Tap{" "}
          <strong>{mode === "class" ? "Finished" : "Done"}</strong> to grade these, then scan the
          rest in another batch.
        </div>
      )}
      <div className="scan-camera-bottom">
        {/* In the bottom column's flow, so it always sits above the thumbnails. */}
        {!starting && settled && !atCap && !tooBlurry && guide && (
          <div className={"scan-camera-guide " + guide} role="status">
            {guide === "closer" ? "Move closer" : guide === "back" ? "Move back" : "Hold steady"}
          </div>
        )}
        {shots.length > 0 && (
          // Newest on the left, numbered in the order they were taken
          // (Ricky, 26 Oct 2026), so the page just taken is always in view.
          <div className="scan-camera-thumbs" aria-label="Captured pages, newest first">
            {shots
              .map((s, i) => ({ s, n: i + 1 }))
              .reverse()
              .map(({ s, n }) => (
                <button
                  key={s.id}
                  type="button"
                  className={"scan-camera-thumb" + (s.sent ? " sent" : "")}
                  aria-label={s.sent ? "Page " + n + ", uploading with its student" : "Delete page " + n}
                  disabled={s.sent}
                  onClick={() => removeShot(s.id)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.url} alt={"Captured page " + n} />
                  <span className="scan-camera-thumb-n" aria-hidden="true">
                    {n}
                  </span>
                  {!s.sent && (
                    <span className="scan-camera-thumb-x">
                      <X size={14} />
                    </span>
                  )}
                </button>
              ))}
          </div>
        )}
        {/* Ricky (26 Oct 2026): Next student on the right, under the thumb
            that taps it most; Finished on the left. A single scan has only
            Done, which stays on the right. */}
        <div className="scan-camera-controls">
          <div className="scan-camera-side">
            {mode === "class" && (
              <button
                type="button"
                className="scan-camera-btn primary"
                disabled={finishing}
                onClick={done}
              >
                {finishing ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} Finished
              </button>
            )}
          </div>
          {/* The whole 96px circle takes the photo, on the finger going down:
              a click needed the finger to lift without moving, and a tap that
              slid a little on the glass did nothing. Keyboard Enter/Space
              still arrive as a click with no pointer (detail 0). */}
          <button
            type="button"
            className="scan-camera-shutter"
            aria-label={atCap ? "Page limit reached — tap Finished to grade" : "Take a photo"}
            disabled={starting || finishing || !settled || atCap}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse" && e.button !== 0) return;
              shoot();
            }}
            onClick={(e) => {
              if (e.detail === 0) shoot();
            }}
          >
            <span className="scan-camera-shutter-ring" aria-hidden="true" />
          </button>
          <div className="scan-camera-side">
            {mode === "class" ? (
              <button
                type="button"
                className="scan-camera-btn"
                disabled={inCurrent === 0}
                onClick={nextStudent}
              >
                <UserPlus size={16} /> Next student
              </button>
            ) : (
              <button
                type="button"
                className="scan-camera-btn primary"
                disabled={finishing}
                onClick={done}
              >
                {finishing ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} Done
              </button>
            )}
          </div>
        </div>
      </div>

      {restorable && (
        <div className="scan-camera-sheet" role="dialog" aria-modal="true" aria-label="Restore pages">
          <div className="scan-camera-sheet-card">
            <RotateCcw size={26} />
            <h2>Unsaved pages found</h2>
            <p>
              {restorable.length} page{restorable.length === 1 ? "" : "s"} from before are still
              here. Restore them and keep going?
            </p>
            <div className="scan-camera-sheet-actions">
              <button type="button" className="scan-camera-btn primary" onClick={restore}>
                Restore {restorable.length} page{restorable.length === 1 ? "" : "s"}
              </button>
              <button type="button" className="scan-camera-btn" onClick={discardRestorable}>
                Start fresh
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDiscard && (
        <div className="scan-camera-sheet" role="dialog" aria-modal="true" aria-label="Discard pages">
          <div className="scan-camera-sheet-card">
            <h2>Discard {unsent} page{unsent === 1 ? "" : "s"}?</h2>
            <p>These scanned pages haven’t been saved to the assessment yet.</p>
            <div className="scan-camera-sheet-actions">
              <button
                type="button"
                className="scan-camera-btn primary"
                autoFocus
                onClick={() => setConfirmDiscard(false)}
              >
                Keep scanning
              </button>
              <button type="button" className="scan-camera-btn danger" onClick={discardAndClose}>
                Discard
              </button>
            </div>
          </div>
        </div>
      )}

      {blurryShot && (
        <div className="scan-camera-sheet" role="dialog" aria-modal="true" aria-label="Blurry photo">
          <div className="scan-camera-sheet-card">
            <Camera size={26} />
            <h2>This photo looks blurry</h2>
            <p>
              A blurry page can be graded wrong. Hold the phone steady over the page and retake it,
              or keep this one if you can read it.
            </p>
            <div className="scan-camera-sheet-actions">
              <button type="button" className="scan-camera-btn primary" autoFocus onClick={discardBlurryShot}>
                Retake
              </button>
              <button type="button" className="scan-camera-btn" onClick={keepBlurryShot}>
                Keep
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // Portal straight into document.body: no transformed/clipping ancestor (an
  // animated card, an overflow wrapper) can box in the fixed, full-screen camera.
  // On iOS that was leaving the preview inside the page with the shutter/Done
  // off-screen. (document is always defined here -- the camera only mounts after
  // a tap -- but the guard keeps it safe if it ever renders on the server.)
  return typeof document === "undefined" ? null : createPortal(view, document.body);
}
