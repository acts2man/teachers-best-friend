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
  /** The page as last seen, and as it was when photographed (pageLook). */
  lastPage?: PageLook | null;
  shotPage?: PageLook | null;
  /** While cooling: when something last moved across the page, or hid it, since
   * the photo. */
  disturbed?: number;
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

/** What is on the page, in small squares laid over its outline. `ink` is each
 * square's average brightness; `paper`, at half that detail, the lightest spot,
 * which writing hardly touches and a hand over the page does. */
export type PageLook = { ink: Float32Array; paper: Float32Array };

const INK_W = 48;
const INK_H = 64;
const PAPER_W = INK_W / 2;

/**
 * Laid over the outline, a trembling phone leaves it nearly alone; scaled to the
 * page's own typical brightness, a dimmer room does too.
 */
export function pageLook(gray: ArrayLike<number>, w: number, h: number, q: Quad): PageLook {
  const ink = new Float32Array(INK_W * INK_H);
  const paper = new Float32Array(ink.length / 4);
  const inset = 0.04; // stay off the edges, where a pixel of tremble shows
  const S = 3;
  for (let r = 0; r < INK_H; r++)
    for (let c = 0; c < INK_W; c++) {
      let sum = 0;
      const half = (r >> 1) * PAPER_W + (c >> 1);
      for (let k = 0; k < S * S; k++) {
        const u = inset + ((c + ((k % S) + 0.5) / S) / INK_W) * (1 - 2 * inset);
        const v = inset + ((r + (Math.floor(k / S) + 0.5) / S) / INK_H) * (1 - 2 * inset);
        const x = (1 - v) * ((1 - u) * q[0].x + u * q[1].x) + v * ((1 - u) * q[3].x + u * q[2].x);
        const y = (1 - v) * ((1 - u) * q[0].y + u * q[1].y) + v * ((1 - u) * q[3].y + u * q[2].y);
        // Between four pixels, or a pen line one pixel wide slips through.
        const px = Math.max(0, Math.min(w - 2, Math.floor(x)));
        const py = Math.max(0, Math.min(h - 2, Math.floor(y)));
        const fx = Math.max(0, Math.min(1, x - px));
        const fy = Math.max(0, Math.min(1, y - py));
        const i = py * w + px;
        const g =
          (1 - fy) * ((1 - fx) * gray[i] + fx * gray[i + 1]) + fy * ((1 - fx) * gray[i + w] + fx * gray[i + w + 1]);
        sum += g;
        if (g > paper[half]) paper[half] = g;
      }
      ink[r * INK_W + c] = sum / (S * S);
    }
  const scale = 200 / (Float32Array.from(paper).sort()[paper.length >> 1] || 1);
  // Softened, so a pen line reads the same wherever it falls between squares.
  const soften = (d: number) => {
    const src = ink.slice();
    for (let i = 2 * d; i < ink.length - 2 * d; i++)
      ink[i] = (src[i - 2 * d] + src[i + 2 * d] + 4 * (src[i - d] + src[i + d]) + 6 * src[i]) / 16;
  };
  soften(1);
  soften(INK_W);
  for (let i = 0; i < ink.length; i++) ink[i] *= scale;
  for (let i = 0; i < paper.length; i++) paper[i] *= scale;
  return { ink, paper };
}

/** A hand or a sheet is moving across the page, between one look and the next. */
export function pageMoving(a: PageLook | null, b: PageLook | null): boolean {
  if (!a || !b) return false;
  let n = 0;
  for (let i = 0; i < a.paper.length; i++) if (Math.abs(a.paper[i] - b.paper[i]) > MOVING_STEP) n++;
  return n >= MOVING_SQUARES;
}
const MOVING_STEP = 25;
const MOVING_SQUARES = 6;

/**
 * Whether this is a different page from the one photographed: writing where
 * there was none, or none where there was. A square is compared with the other
 * page's square and its neighbours, so writing that has shifted a little under
 * a trembling phone is still the same writing.
 */
export function otherPage(a: PageLook | null, b: PageLook | null): boolean {
  if (!a || !b) return false;
  return strayInk(a.ink, b.ink) + strayInk(b.ink, a.ink) >= OTHER_SQUARES;
}
const OTHER_STEP = 6;
/** Measured on made-up footage of worksheets and essays with a trembling hand
 * (30 Dec 2026): the same page again scores 0-6, another student's copy of the
 * same worksheet 87-163, other work over 900. */
const OTHER_SQUARES = 40;
function strayInk(a: Float32Array, b: Float32Array): number {
  let n = 0;
  for (let r = 2; r < INK_H - 2; r++)
    for (let c = 2; c < INK_W - 2; c++) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let y = r - 1; y <= r + 1; y++)
        for (let x = c - 1; x <= c + 1; x++) {
          const v = b[y * INK_W + x];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      const v = a[r * INK_W + c];
      if (v < lo - OTHER_STEP || v > hi + OTHER_STEP) n++;
    }
  return n;
}

export const initialAutoSnapState: AutoSnapState = {
  steadySince: null,
  lastQuad: null,
  cooling: false,
};

/** How long after something crossed a photographed page to ask about it. */
const ASK_AFTER_MS = 1000;

/**
 * Whether Auto is holding back on what may be a new page: something crossed the
 * page after its photo, and what lies there now looks the same. Two students'
 * short answers in pencil can, at this size, so the teacher is asked.
 */
export function maybeNewPage(state: AutoSnapState, now: number): boolean {
  return (
    state.cooling && state.steadySince === null && state.disturbed !== undefined && now - state.disturbed >= ASK_AFTER_MS
  );
}

/**
 * Advance the auto-snap machine by one detection frame.
 * Returns the next state and whether to fire the shutter now.
 */
export function autoSnapStep(
  state: AutoSnapState,
  input: {
    quad: Quad | null;
    now: number;
    /** This look did not find the page where the outline is (a miss the
     * tracker is riding out): nothing is known to be still. */
    missed?: boolean;
    /** What is on the page (pageLook), to tell a new one in the same place. */
    page?: PageLook | null;
  },
  config: AutoSnapConfig = AUTO_SNAP_DEFAULTS,
): { state: AutoSnapState; fire: boolean } {
  const { quad, now } = input;
  const { holdMs, driftTol } = config;

  // No page in view: nothing to hold, and losing the page clears any cooldown
  // so the next page can arm fresh.
  if (!quad) {
    return { state: { steadySince: null, lastQuad: null, cooling: false }, fire: false };
  }

  // Not seen this time: never the look to fire on, and the hold starts again.
  // A cooldown goes on, or one missed look would photograph the page twice.
  // Whatever hid the page may have swapped it, though.
  if (input.missed)
    return {
      state: { ...state, steadySince: null, disturbed: state.cooling ? now : undefined },
      fire: false,
    };

  const page = input.page ?? null;
  const moving = pageMoving(state.lastPage ?? null, page);
  const drift = quadDrift(quad, state.lastQuad);

  // After a snap, wait until the page meaningfully changes (or leaves) before
  // arming again — this is what stops a double-snap of the same page. Lifting
  // the top page off a pile leaves the next one's edges in the same place, so
  // once something has moved across it, what is on the page is compared too.
  if (state.cooling) {
    const disturbed = moving ? now : state.disturbed;
    if (drift > driftTol) {
      return { state: { steadySince: now, lastQuad: quad, cooling: false, lastPage: page }, fire: false };
    }
    // Something else has to lie there for the whole hold, so a hand that pauses
    // on the page and goes leaves the page still the one already taken.
    const other = disturbed !== undefined && !moving && otherPage(state.shotPage ?? null, page);
    const since = other ? (state.steadySince ?? now) : null;
    if (since !== null && now - since >= holdMs) {
      return { state: { steadySince: null, lastQuad: quad, cooling: true, lastPage: page, shotPage: page }, fire: true };
    }
    return { state: { ...state, steadySince: since, lastQuad: quad, lastPage: page, disturbed }, fire: false };
  }

  // Moving: (re)start the steady window on the next still frame.
  if (drift > driftTol || moving) {
    return { state: { steadySince: null, lastQuad: quad, cooling: false, lastPage: page }, fire: false };
  }

  // Steady. Start timing, or fire once the hold has elapsed.
  const since = state.steadySince ?? now;
  if (now - since >= holdMs) {
    return { state: { steadySince: null, lastQuad: quad, cooling: true, lastPage: page, shotPage: page }, fire: true };
  }
  return { state: { steadySince: since, lastQuad: quad, cooling: false, lastPage: page }, fire: false };
}
