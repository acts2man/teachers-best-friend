/**
 * Pure helpers for the in-app camera (components/scan-camera.tsx).
 *
 * The canvas/getUserMedia work lives in the component; everything here is
 * plain logic so it can be unit-tested without a browser: the stream
 * constraints, turning a getUserMedia failure into a sentence a teacher can
 * act on, and grouping captured shots into per-student piles.
 */

export type FacingMode = "environment" | "user";

/**
 * Ask the browser for the rear camera at the highest resolution it will give.
 * `ideal` (not `exact`) so a device that can't hit the numbers still starts;
 * the browser clamps to what the camera actually supports. lib/image-prep's
 * uprightPage caps the long edge afterward, so a large stream costs nothing
 * downstream — we just want the sharpest frame the camera can produce.
 */
export function videoConstraints(
  facingMode: FacingMode = "environment",
): MediaStreamConstraints {
  // Rear camera and a resolution hint only -- no aspectRatio and no
  // portrait/landscape forcing. #96 asked iOS Safari for a portrait frame
  // (width<height, aspectRatio 3:4); Safari ignored it and delivered a
  // landscape frame anyway, which `object-fit: contain` then letterboxed into a
  // thin strip. We no longer care which orientation the camera returns: the
  // preview fills the screen with `object-fit: cover` and each capture is
  // cropped to exactly the visible region (coverCrop), so a landscape or
  // portrait frame both come out right. A square `ideal` keeps the request from
  // biasing the orientation while still asking for plenty of pixels; the camera
  // clamps to its own best mode. continuous autofocus is requested here and
  // again on the live track (many browsers only honour focus through
  // applyConstraints).
  const video: MediaTrackConstraints = {
    facingMode: { ideal: facingMode },
    width: { ideal: 2560 },
    height: { ideal: 2560 },
    // focusMode is not in the TS DOM lib yet, but it is honoured by
    // Chromium-family browsers; cast through unknown so the hint still ships.
    advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
  };
  return { audio: false, video };
}

/**
 * The region of a camera frame that a full-screen `object-fit: cover` preview
 * actually shows, in frame (video) pixels -- so a capture can crop to exactly
 * what the teacher sees. The frame is scaled to cover the viewport and the
 * overflow is trimmed equally on the longer axis, so the visible region has the
 * viewport's aspect ratio, centered.
 *
 * Aspect-based, so `vw`/`vh` may be CSS pixels while `fw`/`fh` are video pixels;
 * only the ratios matter. Works for a landscape frame on a portrait screen
 * (iOS) and a portrait frame on a portrait screen (Android) alike.
 */
export function coverCrop(
  fw: number,
  fh: number,
  vw: number,
  vh: number,
): { x: number; y: number; w: number; h: number } {
  if (fw <= 0 || fh <= 0 || vw <= 0 || vh <= 0)
    return { x: 0, y: 0, w: Math.max(0, fw), h: Math.max(0, fh) };
  const frameAspect = fw / fh;
  const viewAspect = vw / vh;
  let w: number, h: number;
  if (viewAspect > frameAspect) {
    // Viewport is relatively wider: the full width shows, top and bottom trim.
    w = fw;
    h = fw / viewAspect;
  } else {
    // Viewport is relatively taller: the full height shows, sides trim.
    h = fh;
    w = fh * viewAspect;
  }
  return { x: (fw - w) / 2, y: (fh - h) / 2, w, h };
}

/**
 * Where a point in frame (video) pixels lands on a full-screen `object-fit:
 * cover` preview, in viewport pixels. Used to draw the detected-page outline in
 * the same place the page appears on screen. The inverse pairing of coverCrop:
 * the crop's top-left maps to (0,0) and its bottom-right to (vw,vh).
 */
export function coverMapPoint(
  px: number,
  py: number,
  fw: number,
  fh: number,
  vw: number,
  vh: number,
): { x: number; y: number } {
  if (fw <= 0 || fh <= 0) return { x: px, y: py };
  const scale = Math.max(vw / fw, vh / fh);
  const offX = (vw - fw * scale) / 2;
  const offY = (vh - fh * scale) / 2;
  return { x: px * scale + offX, y: py * scale + offY };
}

/**
 * Convert an RGBA pixel buffer (as from canvas getImageData().data) to a
 * single-channel grayscale array, Rec. 601 luma. Pure so the sharpness scoring
 * can be unit-tested without a canvas.
 */
export function rgbaToGray(data: ArrayLike<number>): Uint8Array {
  const n = Math.floor(data.length / 4);
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4];
    const gg = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    g[i] = (r * 0.299 + gg * 0.587 + b * 0.114) | 0;
  }
  return g;
}

/**
 * A focus/sharpness score: the variance of the Laplacian of a grayscale image.
 * A sharp photo has strong edges, so its Laplacian (second derivative) has a
 * high spread; a blurry one is smooth, so the variance is low. This is the
 * standard "is it in focus?" heuristic. Higher = sharper. A flat (single-colour)
 * image scores 0. Interior pixels only (a 4-neighbour Laplacian needs a border).
 *
 * The absolute number depends on the image size and content, so it is only
 * meaningful compared against other frames of the same scene at the same
 * downscale (which is exactly how it is used: pick the sharpest of a burst, and
 * compare against a threshold tuned on a real device).
 */
export function laplacianVariance(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/**
 * The index of the highest score in a list (the sharpest frame of a burst).
 * Returns -1 for an empty list. Ties go to the first — stable and predictable.
 */
export function pickSharpest(scores: ArrayLike<number>): number {
  let best = -Infinity;
  let bestIdx = -1;
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] > best) {
      best = scores[i];
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * How many frames a capture should take, from the live preview's sharpness.
 *
 * Ricky was at ~6s per 2-page student against ~3s on the native camera, and a
 * big slice of ours was the fixed sharpest-of-burst wait on every shot. When the
 * live frame is already sharp (score at/above the blur threshold) there is
 * nothing to improve on, so take it on its own -- one frame, no wait. Only a
 * borderline frame takes the short burst, where keeping the sharpest of a few is
 * worth the few hundred milliseconds. Either way a frame below the threshold is
 * still caught downstream, so this never saves a blurry page.
 */
export function burstFrames(liveScore: number, threshold: number, burst = 3): number {
  return liveScore >= threshold ? 1 : Math.max(1, Math.round(burst));
}

/** Whether this browser/context can open a camera at all (needs HTTPS). */
export function cameraSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

/**
 * The teacher-facing message for a getUserMedia failure, by DOMException name.
 * Every branch points back to Upload, which always works, so a camera problem
 * never dead-ends the scan.
 */
export function describeCameraError(err: unknown): string {
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name: unknown }).name)
      : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "Camera access is blocked. Allow the camera for this site in your browser settings, or use Upload instead.";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "No camera was found on this device. Use Upload instead.";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "The camera is being used by another app. Close it and try again, or use Upload instead.";
    default:
      return "The camera couldn’t be started on this device. Use Upload instead.";
  }
}

/**
 * Split shots into per-student groups by their recorded `group` index,
 * preserving capture order and dropping any student with no pages. This is
 * what carries the in-camera "Next student" boundaries out to the existing
 * declared per-student grouping in Scan the class.
 */
export function partitionByGroup<T extends { group: number }>(
  items: T[],
  groupCount: number,
): T[][] {
  const groups: T[][] = Array.from({ length: Math.max(0, groupCount) }, () => []);
  for (const item of items)
    if (item.group >= 0 && item.group < groups.length) groups[item.group].push(item);
  return groups.filter((g) => g.length > 0);
}

/**
 * The framing guide (Ricky, 26 Oct 2026): says when the page fills the frame.
 * "Move closer" while the detected page takes up less than `minFill` of what
 * the screen shows -- the saved photo is exactly that region (coverCrop), so a
 * small page is a small, hard-to-read page -- and "Hold steady" once it fills
 * enough. "Move back" when part of the page is off the screen, because that
 * part would not be in the photo. Nothing when no page is detected: the edge detector cannot tell
 * "too far" from "not a page", and a wrong instruction is worse than none.
 */
export type FramingGuide = "closer" | "back" | "steady" | null;

/** How much of the screen the page must cover to read "Hold steady". A
 * letter page held to fill a portrait phone screen edge to edge covers about
 * 70-80%; 45% leaves room for a margin around it while still keeping the
 * handwriting large. */
export const FILL_FOR_STEADY = 0.45;

/** Or this much of the screen's width or height. */
export const FULL_ACROSS = 0.9;

/** The area of a polygon (shoelace formula), in square pixels. */
export function polygonArea(points: { x: number; y: number }[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** How far past the screen's edge a corner may be, as a share of the screen's
 * shorter side, before the page counts as cut off: about the width of a page's margin. */
export const OFF_SCREEN_SLACK = 0.06;

/** The guide for a page outline already mapped into on-screen pixels. */
export function framingGuide(
  onScreen: { x: number; y: number }[] | null,
  viewW: number,
  viewH: number,
  minFill = FILL_FOR_STEADY,
  slack = OFF_SCREEN_SLACK,
): FramingGuide {
  if (!onScreen || onScreen.length < 3 || viewW <= 0 || viewH <= 0) return null;
  const past = slack * Math.min(viewW, viewH);
  if (onScreen.some((p) => p.x < -past || p.y < -past || p.x > viewW + past || p.y > viewH + past)) return "back";
  const fill = polygonArea(onScreen) / (viewW * viewH);
  // A page already across the screen one way cannot come closer: a sideways
  // worksheet on an upright phone, or an upright page on a sideways one.
  const span = (at: (p: { x: number; y: number }) => number, size: number) => {
    const all = onScreen.map(at);
    return (Math.max(...all) - Math.min(...all)) / size;
  };
  const across = Math.max(span((p) => p.x, viewW), span((p) => p.y, viewH));
  return fill >= minFill || across >= (FULL_ACROSS * minFill) / FILL_FOR_STEADY ? "steady" : "closer";
}

/**
 * How much sharper a frame is than itself re-blurred (a 1-2-1 binomial at the
 * score size), as a percentage, in its weaker direction -- a no-reference
 * blur measure (after Crete-Roffet et al.). The frame's own content cancels
 * out, so a sparse page and a page full of writing are judged alike, where
 * the Laplacian's absolute value is not: a sharp frame loses a lot when
 * re-blurred (55-65 on the tuning images), a blurry one hardly anything.
 */
export function reblurRatio(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 5 || h < 5) return 0;
  const b = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      b[i] =
        (4 * gray[i] +
          2 * (gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w]) +
          gray[i - w - 1] +
          gray[i - w + 1] +
          gray[i + w - 1] +
          gray[i + w + 1]) /
        16;
    }
  const energy = (img: ArrayLike<number>, step: number) => {
    let q = 0;
    let n = 0;
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        const d = img[i] - img[i - step];
        q += d * d;
        n++;
      }
    return n ? q / n : 0;
  };
  const ratio = (step: number) => {
    const a = energy(gray, step);
    return a > 1e-6 ? (a - energy(b, step)) / a : 0;
  };
  return Math.round(100 * Math.min(ratio(1), ratio(w)));
}

/**
 * When a capture counts as too blurry to add without asking (Ricky, 29 Oct
 * 2026: "catch when the photo is blurry and ask to retake or keep"). BOTH
 * measures must say so (review of #200): either one alone is fooled -- the
 * Laplacian by a page with little on it, the re-blur ratio by a phone's
 * sensor noise, which looks sharp to it -- and a sharp page must never be
 * questioned.
 *
 * Tuned with scripts/tune-blur-realistic.mjs (5 Nov 2026): six kinds of page
 * -- light pencil on white, a grey photocopied worksheet, dense pen, a sparse
 * far page, and the first tuning's two -- out of focus by 0-4 px, with no,
 * good-light and poor-light sensor noise, a little vignetting, saved as JPEG
 * (quality 82) and scored at the camera's 320-px size:
 *
 *   - flagged: 72 of 108 pages out of focus at sigma >= 3 px, and 6 of 54 at
 *     sigma 2 -- the misses are the noisiest photos, where the noise hides
 *     the blur from both measures;
 *   - never flagged: all 162 at sigma <= 1.5, with room to spare (still none
 *     at 15% more Laplacian and 3 points more re-blur).
 *
 * Shake (motion blur) is not caught reliably by either measure. The "i"
 * panel shows both scores, to check it on a real phone.
 */
export const BLUR_LAPLACIAN_MIN = 145;
export const BLUR_REBLUR_MIN = 30;
export function isBlurry(s: { laplacian: number; reblur: number }): boolean {
  return s.laplacian < BLUR_LAPLACIAN_MIN && s.reblur < BLUR_REBLUR_MIN;
}

/**
 * Auto-capture's own cutoff: how sharp the live view must be for the camera
 * to take the picture by itself, on the live frame's Laplacian. Kept apart
 * from the Retake/Keep check (review of #200): it was 55 before that check
 * existed, and it decides when to snap, not whether to question a photo --
 * tying the two together moved auto-capture without anyone choosing to.
 */
export const AUTO_CAPTURE_MIN_SHARPNESS = 55;
