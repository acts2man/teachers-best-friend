/**
 * Auto-snap decision logic, kept pure so the timing can be tested without a
 * camera.
 *
 * Rule (Ricky's ask): when a page is detected and the phone is held steady for
 * about a second, capture automatically; then wait for the page to change
 * before arming again, so the same page is never snapped twice. Manual shutter
 * is unaffected — the component always allows a tap.
 */
import { quadDrift, type Quad } from "@/lib/edge-detect";

export type AutoSnapState = {
  /** When the current steady period began (ms), or null while moving. */
  steadySince: number | null;
  /** The quad from the previous frame, for drift comparison. */
  lastQuad: Quad | null;
  /** True after a snap: waiting for the page to change before arming again. */
  cooling: boolean;
};

export type AutoSnapConfig = {
  /** How long the page must hold steady before auto-capture (ms). */
  holdMs: number;
  /** Corner movement (detection-space px) that counts as "the page changed". */
  driftTol: number;
};

// holdMs was 900 and was the biggest fixed cost on every page (Ricky was at
// ~6s/2-page student against ~3s on the native camera). A page the detector
// already reports steady is steady; half a second of hold is enough to rule out
// a hand still settling without making the teacher wait. Manual tap is
// unaffected, and a frame that comes out blurry is still caught downstream, so
// a shorter hold never saves a bad page.
export const AUTO_SNAP_DEFAULTS: AutoSnapConfig = { holdMs: 450, driftTol: 14 };

/** A coarse picture of a frame: the average brightness of a 12 x 16 grid. */
export function sceneThumb(gray: ArrayLike<number>, w: number, h: number): Float32Array {
  const out = new Float32Array(12 * 16);
  for (let r = 0; r < 16; r++)
    for (let c = 0; c < 12; c++) {
      const x1 = Math.floor(((c + 1) * w) / 12);
      const y1 = Math.floor(((r + 1) * h) / 16);
      let sum = 0;
      let n = 0;
      for (let y = Math.floor((r * h) / 16); y < y1; y += 2)
        for (let x = Math.floor((c * w) / 12); x < x1; x += 2) {
          sum += gray[y * w + x];
          n++;
        }
      out[r * 12 + c] = n ? sum / n : 0;
    }
  return out;
}

/** Whether a hand or a page is moving through the picture: at least an eighth
 * of it changed brightness a lot since the last look. A trembling phone does
 * not come near this. */
export function sceneChanged(a: Float32Array | null, b: Float32Array): boolean {
  if (!a || a.length !== b.length) return false;
  let n = 0;
  for (let i = 0; i < b.length; i++) if (Math.abs(a[i] - b[i]) > 30) n++;
  return n >= b.length / 8;
}

export const initialAutoSnapState: AutoSnapState = {
  steadySince: null,
  lastQuad: null,
  cooling: false,
};

/**
 * Advance the auto-snap machine by one detection frame.
 * Returns the next state and whether to fire the shutter now.
 */
export function autoSnapStep(
  state: AutoSnapState,
  input: { quad: Quad | null; now: number; changed?: boolean },
  config: AutoSnapConfig = AUTO_SNAP_DEFAULTS,
): { state: AutoSnapState; fire: boolean } {
  const { quad, now } = input;
  const { holdMs, driftTol } = config;

  // No page in view: nothing to hold, and losing the page clears any cooldown
  // so the next page can arm fresh.
  if (!quad) {
    return { state: { steadySince: null, lastQuad: null, cooling: false }, fire: false };
  }

  // A big change in the picture counts as movement even when the outline stays
  // put: lifting the top page off a pile leaves the next one's edges in the
  // same place, and that is a new page.
  const drift = input.changed ? Infinity : quadDrift(quad, state.lastQuad);

  // After a snap, wait until the page meaningfully changes (or leaves) before
  // arming again — this is what stops a double-snap of the same page.
  if (state.cooling) {
    if (drift > driftTol) {
      return { state: { steadySince: now, lastQuad: quad, cooling: false }, fire: false };
    }
    return { state: { ...state, lastQuad: quad }, fire: false };
  }

  // Moving: (re)start the steady window on the next still frame.
  if (drift > driftTol) {
    return { state: { steadySince: null, lastQuad: quad, cooling: false }, fire: false };
  }

  // Steady. Start timing, or fire once the hold has elapsed.
  const since = state.steadySince ?? now;
  if (now - since >= holdMs) {
    return { state: { steadySince: null, lastQuad: quad, cooling: true }, fire: true };
  }
  return { state: { steadySince: since, lastQuad: quad, cooling: false }, fire: false };
}
