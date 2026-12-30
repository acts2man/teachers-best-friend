/**
 * Steadies the page outline between detections, kept pure so it can be tested
 * without a camera.
 *
 * The detector looks at each frame on its own, so its answer trembles by a
 * pixel, misses a frame, or once in a while picks something else. Drawn as is,
 * that is an outline that jumps about (Troy, 30 Dec 2026). So:
 *   - an outline appears only once two detections in a row agree;
 *   - a corner that keeps moving the same way is followed closely; one that
 *     only wavers is held still;
 *   - a sudden leap elsewhere is ignored unless the next detection agrees;
 *   - a missed frame or two keeps the outline; a third drops it.
 */
import { quadDrift, type Point, type Quad } from "@/lib/edge-detect";

export type PageTrack = {
  /** The steadied outline to draw, or null. */
  shown: Quad | null;
  /** The latest detection the outline accepted, unsmoothed: what auto-capture
   * judges stillness on, so smoothing never makes a moving page look still.
   * While `misses` is above 0 it is old news, and auto-capture must not count
   * it as a page holding still. */
  latest: Quad | null;
  /** A detection waiting for a second one to agree with it. */
  pending: Quad | null;
  misses: number;
  /** How far each corner's last detection was from the outline shown. */
  pull: Point[] | null;
};

export const initialPageTrack: PageTrack = { shown: null, latest: null, pending: null, misses: 0, pull: null };

/** Detections in a row (about 120 ms apart) that may miss before it goes. */
export const MAX_MISSES = 2;
/** Corner movement, as a share of the frame's width: under it is trembling,
 * smoothed the most; over LEAP is somewhere else, not the page moving. */
const TREMBLE = 0.012;
const LEAP = 0.12;

const WAVER_FOLLOW = 0.25;
const MOVE_FOLLOW = 0.8;

export function trackPage(track: PageTrack, found: Quad | null, frameW: number): PageTrack {
  const leap = LEAP * frameW;
  if (found && track.shown && track.latest && quadDrift(found, track.latest) <= leap) {
    const { shown } = track;
    const pull = found.map((p, i) => ({ x: p.x - shown[i].x, y: p.y - shown[i].y }));
    const corner = (i: number): Point => {
      const last = track.pull?.[i];
      const moving =
        !!last && Math.hypot(pull[i].x, pull[i].y) > TREMBLE * frameW && pull[i].x * last.x + pull[i].y * last.y > 0;
      const k = moving ? MOVE_FOLLOW : WAVER_FOLLOW;
      return { x: shown[i].x + pull[i].x * k, y: shown[i].y + pull[i].y * k };
    };
    return { shown: [corner(0), corner(1), corner(2), corner(3)], latest: found, pending: null, misses: 0, pull };
  }
  // Seen twice in the same place: that is where the page is now.
  if (found && track.pending && quadDrift(found, track.pending) <= leap)
    return { shown: found, latest: found, pending: null, misses: 0, pull: null };
  // Nothing, or a first sighting somewhere new: keep what is shown for a beat.
  const misses = track.misses + 1;
  if (!track.shown || misses > MAX_MISSES) return { ...initialPageTrack, pending: found };
  return { ...track, pending: found, misses };
}
