// The camera's page outline (Troy, 30 Dec 2026: over a coffee cup, the dotted
// line jumped back and forth at odd angles, and Auto photographed the cup).
// Made-up scenes with sensor noise and a trembling hand, through the detector
// and the tracker as the camera runs them.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(m, m.exports);
  return m.exports;
}
const { findDocumentQuad, isConfidentQuad, quadDrift } = bundle("lib/edge-detect.ts");
const { trackPage, initialPageTrack, MAX_MISSES } = bundle("lib/page-tracker.ts");

const W = 320, H = 427;
function random(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
/** An RGBA frame from a brightness function, with noise. */
function frame(at, rnd, noise = 8) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = at(x, y) + (rnd() + rnd() - 1) * noise;
      data[i + 3] = 255;
    }
  return { data, width: W, height: H };
}
const inEllipse = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
/** A cup on a saucer, a tin and a dark card, on a grained table. */
const cup = (dx, dy) => (X, Y) => {
  const x = X - dx, y = Y - dy;
  if (inEllipse(x, y, 160, 150, 80, 28)) return 90;
  if (inEllipse(x, y, 160, 165, 95, 60)) return 205;
  if (inEllipse(x, y, 160, 215, 130, 75)) return 185;
  if (inEllipse(x, y, 30, 40, 45, 95)) return 120;
  if (x > 240 && y < 90 + (x - 240) * 0.4) return 40;
  return 105 + 10 * Math.sin(y * 0.21 + x * 0.02);
};
/** A page with ruled writing, turned by `t`, on a desk with other things. */
function page({ bow = 0, grain = 0, cx = 160, cy = 215, pw = 220, ph = 285, t = 0, desk = 110, paper = 225, clutter = false }) {
  const cos = Math.cos(t), sin = Math.sin(t);
  const at = (x, y) => {
    const u = (x - cx) * cos + (y - cy) * sin + pw / 2;
    const v = -(x - cx) * sin + (y - cy) * cos + ph / 2 + bow * (Math.sin((Math.PI * u) / pw) - 0.5);
    if (u >= 0 && v >= 0 && u < pw && v < ph) {
      const row = Math.floor(v / 14);
      return row > 1 && v < ph - 16 && v % 14 < 2 && u > 18 && u < pw * (0.6 + (row % 4) * 0.09) ? 60 : paper;
    }
    if (clutter && (x < 40 && y > 260 && y < 330 || x > 250 && y < 45 || inEllipse(x, y, 40, 30, 30, 30))) return 30;
    return desk + grain * Math.sin(y * 0.2);
  };
  const corner = (u, v) => ({ x: cx + u * cos - v * sin, y: cy + u * sin + v * cos });
  const truth = [corner(-pw / 2, -ph / 2), corner(pw / 2, -ph / 2), corner(pw / 2, ph / 2), corner(-pw / 2, ph / 2)];
  return { at, truth };
}

test("a coffee cup is not a page: no outline, nothing for Auto to photograph", () => {
  const rnd = random(1);
  for (let i = 0; i < 12; i++) {
    const q = findDocumentQuad(frame(cup(rnd() * 4, rnd() * 4), rnd), { minAreaFraction: 0.05 });
    assert.equal(q, null, "frame " + i);
  }
});

test("a page's own corners are found: turned, dim, on a white desk, beside clutter", () => {
  const cases = {
    plain: {},
    turned: { t: 0.2, pw: 190, ph: 246 },
    "white desk": { desk: 208 },
    "darker paper on a white desk": { desk: 230, paper: 190 },
    dim: { desk: 45, paper: 95 },
    clutter: { clutter: true },
    "nearly touching the frame": { cx: 160, pw: 308, ph: 398, cy: 213 },
    far: { pw: 100, ph: 130 },
  };
  for (const [name, o] of Object.entries(cases)) {
    const { at, truth } = page(o);
    const q = findDocumentQuad(frame(at, random(7)), { minAreaFraction: 0.05 });
    assert.ok(q, name + ": found");
    assert.ok(quadDrift(q, truth) < 4, `${name}: corners within 4 px (${quadDrift(q, truth).toFixed(1)})`);
  }
});

test("a curled page on a grained desk: no side runs off along the grain", () => {
  for (const bow of [6, 9])
    for (const grain of [3, 6]) {
      const { at, truth } = page({ bow, grain, pw: 240, ph: 311 });
      const q = findDocumentQuad(frame(at, random(5)));
      assert.ok(q && quadDrift(q, truth) < bow + 4, `bow ${bow}, grain ${grain}: ${q && quadDrift(q, truth).toFixed(1)}`);
    }
});

test("a page with a side out of the frame gets no outline", () => {
  assert.equal(findDocumentQuad(frame(page({ cx: 40 }).at, random(3)), { minAreaFraction: 0.05 }), null);
});

test("a black tray on a light desk is not taken for darker paper", () => {
  assert.equal(findDocumentQuad(frame(page({ desk: 220, paper: 45 }).at, random(3))), null);
});

test("held over a page by a trembling hand, the outline stays on it", () => {
  const rnd = random(11);
  let track = initialPageTrack, dx = 0, dy = 0, last = null, shown = 0;
  for (let i = 0; i < 20; i++) {
    dx = dx * 0.8 + (rnd() - 0.5) * 3;
    dy = dy * 0.8 + (rnd() - 0.5) * 3;
    const { at, truth } = page({ cx: 160 + dx, cy: 215 + dy, clutter: true });
    track = trackPage(track, findDocumentQuad(frame(at, rnd), { near: track.shown }), W);
    if (!track.shown) continue;
    shown++;
    assert.ok(quadDrift(track.shown, truth) < 6, "on the page, frame " + i);
    if (last) assert.ok(quadDrift(track.shown, last) < 4, "no jump at frame " + i);
    assert.ok(isConfidentQuad(track.shown, W, H, { minAreaFraction: 0, topMargin: 1 }));
    last = track.shown;
  }
  assert.ok(shown >= 19, "from the second look on");
});

const Q = (x, y = 40, s = 200) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
const run = (list) => {
  let t = initialPageTrack;
  return list.map((q) => (t = trackPage(t, q, W)).shown);
};

test("the tracker: two looks to appear, a missed look or two kept, then gone", () => {
  assert.deepEqual(run([Q(40), Q(40)]).map(Boolean), [false, true]);
  assert.deepEqual(run([Q(40), Q(40), null, null, Q(41)]).map(Boolean), [false, true, true, true, true]);
  const lost = run([Q(40), Q(40), ...Array(MAX_MISSES + 1).fill(null)]);
  assert.equal(lost.at(-1), null);
  assert.equal(run([Q(10), Q(100), Q(10), Q(100)]).some(Boolean), false, "never two alike: never shown");
});

test("the tracker: one wild look is ignored, a second one there is believed", () => {
  const one = run([Q(40), Q(40), Q(100), Q(40)]);
  assert.equal(one[2][0].x, 40);
  assert.equal(one[3][0].x, 40);
  assert.equal(run([Q(40), Q(40), Q(100), Q(100)])[3][0].x, 100);
});

test("the tracker: a wavering corner is held, a moving page is followed", () => {
  const waver = run([Q(40), Q(40), ...Array.from({ length: 12 }, (_, i) => Q(i % 2 ? 36 : 44))]).slice(2);
  assert.ok(Math.max(...waver.map((q) => Math.abs(q[0].x - 40))) <= 2, "8 px of waver shows as 2 or less");
  const pan = run([Q(40), Q(40), ...Array.from({ length: 10 }, (_, i) => Q(40 + (i + 1) * 8))]);
  assert.ok(120 - pan.at(-1)[0].x < 5, "close behind a page moving 8 px a look");
});
