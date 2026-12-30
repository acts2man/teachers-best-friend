/**
 * Dependency-free page-edge detection and perspective correction.
 *
 * This is deliberately NOT OpenCV.js: an 8 MB wasm download is too heavy to
 * pull onto a mid-range phone on classroom wifi just to outline a page. It is a
 * few KB of our own code, dynamically imported only when the camera opens, and
 * it works on a small downscaled buffer so it stays smooth in a live loop.
 *
 * It is best-effort by design: `findDocumentQuad` returns null when it isn't
 * confident, and the camera then captures the full frame — detection never
 * blocks the teacher from taking the picture.
 *
 * Everything here operates on plain {data,width,height} (ImageData-shaped), so
 * it is pure and unit-testable without a canvas or a camera.
 */

export type Gray = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
export type Point = { x: number; y: number };
/** Corners in clockwise order from the top-left: [tl, tr, br, bl]. */
export type Quad = [Point, Point, Point, Point];

export type RGBA = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };

/** Luma grayscale of an RGBA buffer. */
export function toGray(img: RGBA): Gray {
  const { data, width, height } = img;
  const out = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++)
    out[p] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
  return { data: out, width, height };
}

/** Order four points as [tl, tr, br, bl] by their x±y extremes. */
export function orderCorners(pts: Point[]): Quad {
  const byId = (fn: (p: Point) => number, min: boolean) =>
    pts.reduce((best, p) => (min ? fn(p) < fn(best) : fn(p) > fn(best)) ? p : best, pts[0]);
  const tl = byId((p) => p.x + p.y, true);
  const br = byId((p) => p.x + p.y, false);
  const tr = byId((p) => p.x - p.y, false);
  const bl = byId((p) => p.x - p.y, true);
  return [tl, tr, br, bl];
}

/** Shoelace area of a quad (absolute). */
export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i];
    const n = q[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** A side of the page as a line. A top/bottom side is y = a + b*x; a left/right
 * side is x = a + b*y, so both stay well defined near their own direction. */
type Line = { a: number; b: number; hits: Int32Array; step: number };
type SideKind = "top" | "bottom" | "left" | "right";

/** Where a step in brightness is measured, in pixels each way: the lightest
 * spot between these distances. Past a page's edge that is desk on one side and
 * paper on the other; past a line of writing it is paper on both, and the step
 * cancels to nothing -- or ruled paper would drown out its own edges. */
const STEP_FROM = 3;
const STEP_REACH = 7;
/** The smallest step (0-255) that can be a page edge. */
const MIN_STEP = 7;
/** Sides may lean this much (tan of the angle) before we stop calling them
 * top/bottom or left/right. 0.6 is about 31 degrees. */
const MAX_LEAN = 0.6;
const LEAN_BINS = 41;
const OFFSET_BIN = 2;
const LINES_PER_SIDE = 12;
/** How much of a side must really be there, at worst and on average. A thumb on
 * the corner or a curled edge may hide some of it. */
const MIN_SIDE_SUPPORT = 0.5;
const MIN_MEAN_SUPPORT = 0.68;
/** A side's step may weaken to this share of its usual size (shade falling
 * across the page) and still be the same edge. */
const SAME_EDGE = 0.3;
/** What opposite sides lose for not being parallel (a tilted phone makes them
 * lean a little; a line cutting across a curled edge leans a lot). */
const LEAN_COST = 0.5;
/** What a quad loses, at most, when one side is far fainter than the others:
 * more likely a board or a grain line beside the page than its own edge. Only a
 * cost, because a page can lie half on a dark folder and half on a white desk. */
const FAINT_COST = 0.3;

/** 3x3 box mean, twice: takes off sensor noise and fine wood grain. */
function smooth(gray: Gray): Float32Array {
  const { width: w, height: h } = gray;
  let src: ArrayLike<number> = gray.data;
  let out = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      // At the border the outermost row or column stands in for the missing one.
      const up = y > 0 ? -w : 0;
      const dn = y < h - 1 ? w : 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const l = x > 0 ? -1 : 0;
        const r = x < w - 1 ? 1 : 0;
        out[i] =
          (src[i + up + l] + src[i + up] + src[i + up + r] +
            src[i + l] + src[i] + src[i + r] +
            src[i + dn + l] + src[i + dn] + src[i + dn + r]) / 9;
      }
    }
    src = out;
  }
  return out;
}

/**
 * The straight edges that could be one side of a page, strongest first.
 * `along` is the axis the side runs along; `sign` is +1 when brightness rises
 * going down (or right) across it. A Hough vote, each edge pixel voting only
 * for lines near its own direction.
 */
function sideLines(
  step: Int16Array,
  slope: Float32Array,
  w: number,
  h: number,
  along: "x" | "y",
  sign: 1 | -1,
): Line[] {
  const len = along === "x" ? w : h; // positions along the side
  const wide = along === "x" ? h : w; // positions across it
  const mid = len / 2;
  const reach = Math.ceil((MAX_LEAN * len) / 2);
  const bins = Math.ceil((wide + 2 * reach) / OFFSET_BIN) + 1;
  const votes = new Float32Array(LEAN_BINS * bins);
  const leanOf = (k: number) => ((k / (LEAN_BINS - 1)) * 2 - 1) * MAX_LEAN;
  const leanStep = (2 * MAX_LEAN) / (LEAN_BINS - 1);
  const spread = Math.ceil(0.2 / leanStep);
  const at = (s: number, c: number) => (along === "x" ? c * w + s : s * w + c);
  for (let c = 0; c < wide; c++)
    for (let s = 0; s < len; s++) {
      const i = at(s, c);
      if (step[i] * sign <= 0) continue;
      const k0 = Math.round((slope[i] + MAX_LEAN) / leanStep);
      for (let k = Math.max(0, k0 - spread); k <= Math.min(LEAN_BINS - 1, k0 + spread); k++) {
        const bin = Math.round((c - leanOf(k) * (s - mid) + reach) / OFFSET_BIN);
        if (bin >= 0 && bin < bins) votes[k * bins + bin]++;
      }
    }
  const lines: Line[] = [];
  const least = len * 0.12;
  while (lines.length < LINES_PER_SIDE) {
    let best = least;
    let at0 = -1;
    for (let i = 0; i < votes.length; i++)
      if (votes[i] > best) {
        best = votes[i];
        at0 = i;
      }
    if (at0 < 0) break;
    const k = Math.floor(at0 / bins);
    const bin = at0 % bins;
    // Clear the neighbourhood so the next peak is a different edge.
    for (let kk = Math.max(0, k - 3); kk <= Math.min(LEAN_BINS - 1, k + 3); kk++)
      for (let bb = Math.max(0, bin - 3); bb <= Math.min(bins - 1, bin + 3); bb++) votes[kk * bins + bb] = 0;
    let b = leanOf(k);
    let a = bin * OFFSET_BIN - reach - b * mid;
    // Two rounds of least squares on the pixels beside it: sub-pixel, so the
    // outline does not twitch from one vote bin to the next.
    for (const near of [3, 2]) {
      let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let s = 0; s < len; s++) {
        const c0 = a + b * s;
        for (let c = Math.max(0, Math.ceil(c0 - near)); c <= Math.min(wide - 1, c0 + near); c++) {
          if (step[at(s, c)] * sign <= 0) continue;
          n++;
          sx += s;
          sy += c;
          sxx += s * s;
          sxy += s * c;
        }
      }
      const den = n * sxx - sx * sx;
      if (n < 8 || den === 0) break;
      b = (n * sxy - sx * sy) / den;
      a = (sy - b * sx) / n;
    }
    // The step found at each position along it.
    const found = new Float32Array(len);
    for (let s = 0; s < len; s++) {
      const c0 = Math.round(a + b * s);
      for (let c = Math.max(0, c0 - 3); c <= Math.min(wide - 1, c0 + 3); c++)
        found[s] = Math.max(found[s], step[at(s, c)] * sign);
    }
    // One edge has much the same step all along. Where it is far weaker than
    // the line's own, the line has left the page and is running along the grain
    // of the desk: not part of the side.
    const seen = found.filter((v) => v > 0).sort();
    const usual = seen[Math.floor(seen.length * 0.75)] ?? 0;
    const weakest = SAME_EDGE * usual;
    // hits[s] = how many of the first s positions along it have the edge.
    const hits = new Int32Array(len + 1);
    for (let s = 0; s < len; s++) hits[s + 1] = hits[s] + (found[s] > 0 && found[s] >= weakest ? 1 : 0);
    lines.push({ a, b, hits, step: usual });
  }
  return lines;
}

/** The share of a side, between two positions along it, where the edge shows. */
function sideSupport(line: Line, from: number, to: number): number {
  const len = line.hits.length - 1;
  const s0 = Math.max(0, Math.min(len, Math.round(Math.min(from, to))));
  const s1 = Math.max(0, Math.min(len, Math.round(Math.max(from, to))));
  // Out of the frame counts as not seen.
  return (line.hits[s1] - line.hits[s0]) / Math.max(1, Math.abs(to - from));
}

/**
 * Best-guess document quadrilateral, or null when there isn't one.
 *
 * Looks for a page's four straight sides and answers only when all four are
 * really there. (It used to take the four most extreme edge pixels in the
 * frame as corners. Anything has those, so a coffee cup got an outline; and one
 * noisy pixel moved a corner, so the outline jumped at odd angles -- Troy, 30
 * Dec 2026.) Writing is ignored: paper on both sides of a line is no step.
 *
 * `near` is the outline already on screen: between two equally good answers
 * (a page on a pile, a page on a folder) it stays with that one.
 */
export function findDocumentQuad(
  img: RGBA,
  opts: { minAreaFraction?: number; near?: Quad | null } = {},
): Quad | null {
  const minAreaFraction = opts.minAreaFraction ?? 0.18;
  const { width: w, height: h } = img;
  if (w < 24 || h < 24) return null;
  const g = smooth(toGray(img));

  // The step across pixel (x, y) along (dx, dy); near the frame's border, as
  // far out as there is picture.
  const stepAt = (x: number, y: number, dx: number, dy: number) => {
    let ahead = 0;
    let behind = 0;
    for (let k = STEP_FROM; k <= STEP_REACH; k++) {
      const a = g[Math.min(h - 1, y + k * dy) * w + Math.min(w - 1, x + k * dx)];
      const b = g[Math.max(0, y - k * dy) * w + Math.max(0, x - k * dx)];
      if (a > ahead) ahead = a;
      if (b > behind) behind = b;
    }
    return ahead - behind;
  };

  // Every pixel's step in brightness, kept only on the crest of an edge.
  const horizontal = new Int16Array(w * h); // for top/bottom sides
  const vertical = new Int16Array(w * h); // for left/right sides
  const lean = new Float32Array(w * h);
  const m = 2;
  for (let y = m; y < h - m; y++)
    for (let x = m; x < w - m; x++) {
      const i = y * w + x;
      const gx = g[i + 1] - g[i - 1];
      const gy = g[i + w] - g[i - w];
      const ax = Math.abs(gx);
      const ay = Math.abs(gy);
      if (ay >= ax) {
        if (ay < 1.5 || ax > ay * (MAX_LEAN + 0.15)) continue;
        if (ay < Math.abs(g[i] - g[i - 2 * w]) || ay < Math.abs(g[i + 2 * w] - g[i])) continue;
        const d = stepAt(x, y, 0, 1);
        if (Math.abs(d) < MIN_STEP || d * gy <= 0) continue;
        horizontal[i] = d;
        lean[i] = -gx / gy;
      } else {
        if (ax < 1.5 || ay > ax * (MAX_LEAN + 0.15)) continue;
        if (ax < Math.abs(g[i] - g[i - 2]) || ax < Math.abs(g[i + 2] - g[i])) continue;
        const d = stepAt(x, y, 1, 0);
        if (Math.abs(d) < MIN_STEP || d * gx <= 0) continue;
        vertical[i] = d;
        lean[i] = -gy / gx;
      }
    }

  const down = sideLines(horizontal, lean, w, h, "x", 1);
  const up = sideLines(horizontal, lean, w, h, "x", -1);
  const right = sideLines(vertical, lean, w, h, "y", 1);
  const left = sideLines(vertical, lean, w, h, "y", -1);

  const cross = (t: Line, s: Line): Point => {
    // y = t.a + t.b*x and x = s.a + s.b*y
    const x = (s.a + s.b * t.a) / (1 - s.b * t.b);
    return { x, y: t.a + t.b * x };
  };
  const minArea = minAreaFraction * w * h;
  const slackX = w * 0.04;
  const slackY = h * 0.04;
  const inside = (p: Point) => p.x > -slackX && p.x < w + slackX && p.y > -slackY && p.y < h + slackY;
  let best: Quad | null = null;
  let bestScore = 0;
  const search = (sides: Record<SideKind, Line[]>, accept: (q: Quad) => boolean) => {
    for (const t of sides.top)
      for (const l of sides.left) {
        if (Math.abs(t.b + l.b) > 0.5) continue; // not near a right angle
        const tl = cross(t, l);
        if (!inside(tl)) continue;
        for (const rt of sides.right) {
          if (Math.abs(t.b + rt.b) > 0.5) continue;
          const tr = cross(t, rt);
          if (!inside(tr) || tr.x - tl.x < w * 0.12) continue;
          const st = sideSupport(t, tl.x, tr.x);
          if (st < MIN_SIDE_SUPPORT) continue;
          for (const b of sides.bottom) {
            const br = cross(b, rt);
            const bl = cross(b, l);
            if (!inside(br) || !inside(bl) || bl.y <= tl.y || br.y <= tr.y || br.x <= bl.x) continue;
            const quad: Quad = [tl, tr, br, bl];
            const area = quadArea(quad);
            if (area < minArea) continue;
            const sb = sideSupport(b, bl.x, br.x);
            const sl = sideSupport(l, tl.y, bl.y);
            const sr = sideSupport(rt, tr.y, br.y);
            if (Math.min(sb, sl, sr) < MIN_SIDE_SUPPORT) continue;
            const mean = (st + sb + sl + sr) / 4;
            if (mean < MIN_MEAN_SUPPORT) continue;
            let score =
              mean + 0.3 * Math.sqrt(area / (w * h)) - (LEAN_COST * (Math.abs(t.b - b.b) + Math.abs(l.b - rt.b))) / 2;
            const strong = Math.max(t.step, b.step, l.step, rt.step);
            const faint = Math.min(t.step, b.step, l.step, rt.step);
            score -= FAINT_COST * Math.max(0, 1 - faint / (SAME_EDGE * strong));
            if (opts.near && quadDrift(quad, opts.near) < w * 0.05) score += 0.15;
            if (score > bestScore && accept(quad)) {
              bestScore = score;
              best = quad;
            }
          }
        }
      }
  };
  // Brightness just inside and just outside the sides, averaged.
  const paperEnough = (q: Quad) => {
    const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
    const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    let inner = 0;
    let outer = 0;
    for (let e = 0; e < 4; e++)
      for (let k = 1; k < 8; k++) {
        const x = q[e].x + ((q[(e + 1) % 4].x - q[e].x) * k) / 8;
        const y = q[e].y + ((q[(e + 1) % 4].y - q[e].y) * k) / 8;
        const d = Math.hypot(x - cx, y - cy) || 1;
        const read = (off: number) => {
          const px = Math.round(x + ((x - cx) / d) * off);
          const py = Math.round(y + ((y - cy) / d) * off);
          return g[Math.max(0, Math.min(h - 1, py)) * w + Math.max(0, Math.min(w - 1, px))];
        };
        inner += read(-6);
        outer += read(6);
      }
    return inner >= outer * 0.6;
  };
  // A page lighter than the desk; then one a little darker than it (coloured
  // paper on a white desk) -- never a black tray or a laptop.
  search({ top: down, bottom: up, left: right, right: left }, () => true);
  search({ top: up, bottom: down, left, right }, paperEnough);
  return best;
}

/** Interior angle at `b` (between b→a and b→c), in degrees. */
function cornerAngle(a: Point, b: Point, c: Point): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const dot = v1.x * v2.x + v1.y * v2.y;
  const m = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (m === 0) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, dot / m))) * 180) / Math.PI;
}

/** Whether the quad is convex (all turns the same way). */
export function isConvex(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross !== 0) {
      const s = Math.sign(cross);
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}

export type ConfidenceOpts = {
  minAreaFraction?: number;
  sideTol?: number;
  angleTolDeg?: number;
  topMargin?: number;
};

/**
 * Whether a detected quad is convincingly a page — the gate for cropping and
 * for auto-snap. A wrong crop is worse than no crop, so we only trust a quad
 * that is large, convex, roughly rectangular (opposite sides similar, corners
 * near 90°), AND whose top edge sits near the top of the frame — so a crop can
 * never slice off the top band where the student writes their name. Anything
 * short of that returns false and the caller keeps the full, uncropped frame.
 */
export function isConfidentQuad(
  q: Quad,
  frameW: number,
  frameH: number,
  opts: ConfidenceOpts = {},
): boolean {
  const minAreaFraction = opts.minAreaFraction ?? 0.45;
  const sideTol = opts.sideTol ?? 0.25;
  const angleTolDeg = opts.angleTolDeg ?? 25;
  const topMargin = opts.topMargin ?? 0.12;
  if (quadArea(q) < minAreaFraction * frameW * frameH) return false;
  if (!isConvex(q)) return false;
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const rel = (a: number, b: number) => (Math.max(a, b) === 0 ? 0 : Math.abs(a - b) / Math.max(a, b));
  const top = d(q[0], q[1]);
  const right = d(q[1], q[2]);
  const bottom = d(q[2], q[3]);
  const left = d(q[3], q[0]);
  if (rel(top, bottom) > sideTol || rel(left, right) > sideTol) return false;
  for (let i = 0; i < 4; i++) {
    const angle = cornerAngle(q[(i + 3) % 4], q[i], q[(i + 1) % 4]);
    if (Math.abs(angle - 90) > angleTolDeg) return false;
  }
  // The top edge (tl, tr) must be near the top of the frame, or a crop would
  // risk cutting into the page above it — where the name is.
  if (Math.min(q[0].y, q[1].y) > topMargin * frameH) return false;
  return true;
}

/** Max corner movement between two quads, in pixels (∞ if either is missing). */
export function quadDrift(a: Quad | null, b: Quad | null): number {
  if (!a || !b) return Infinity;
  let max = 0;
  for (let i = 0; i < 4; i++) max = Math.max(max, Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y));
  return max;
}

/** Scale a quad from one coordinate space to another (e.g. detection→display). */
export function scaleQuad(q: Quad, sx: number, sy: number): Quad {
  return q.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad;
}

/**
 * Solve the 3x3 projective transform H mapping the four `from` points to the
 * four `to` points (h33 = 1), by Gaussian elimination on the 8x8 system.
 * Returns a length-9 row-major matrix, or null if the points are degenerate.
 */
export function solveHomography(from: Point[], to: Point[]): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: X, y: Y } = to[i];
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
    b.push(X);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
    b.push(Y);
  }
  // Gaussian elimination with partial pivoting.
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    if (Math.abs(A[pivot][col]) < 1e-9) return null;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      for (let c = col; c < 8; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  const h = b.map((v, i) => v / A[i][i]);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/** Apply a 3x3 homography to a point. */
export function applyHomography(h: number[], p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return {
    x: (h[0] * p.x + h[1] * p.y + h[2]) / w,
    y: (h[3] * p.x + h[4] * p.y + h[5]) / w,
  };
}

/** Output size for a warped quad: average of opposite edge lengths. */
export function outputSize(q: Quad): { width: number; height: number } {
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const width = Math.round((d(q[0], q[1]) + d(q[3], q[2])) / 2);
  const height = Math.round((d(q[0], q[3]) + d(q[1], q[2])) / 2);
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

/**
 * Crop and straighten the region inside `quad` of `img` into an upright
 * rectangle, by inverse-mapping each output pixel through the homography and
 * sampling the source (nearest-neighbour — fast, and the frame is already
 * high-res). Returns the warped RGBA buffer.
 */
export function warpPerspective(img: RGBA, quad: Quad, out?: { width: number; height: number }): RGBA {
  const size = out ?? outputSize(quad);
  const { width: ow, height: oh } = size;
  const dst = [
    { x: 0, y: 0 },
    { x: ow, y: 0 },
    { x: ow, y: oh },
    { x: 0, y: oh },
  ];
  // Map output-rectangle coords back to source coords.
  const h = solveHomography(dst, quad);
  const outData = new Uint8ClampedArray(ow * oh * 4);
  if (!h) return { data: outData, width: ow, height: oh };
  const { data, width: iw, height: ih } = img;
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const s = applyHomography(h, { x, y });
      const sx = Math.round(s.x);
      const sy = Math.round(s.y);
      const o = (y * ow + x) * 4;
      if (sx >= 0 && sx < iw && sy >= 0 && sy < ih) {
        const si = (sy * iw + sx) * 4;
        outData[o] = data[si];
        outData[o + 1] = data[si + 1];
        outData[o + 2] = data[si + 2];
        outData[o + 3] = 255;
      } else {
        outData[o + 3] = 255;
      }
    }
  }
  return { data: outData, width: ow, height: oh };
}
