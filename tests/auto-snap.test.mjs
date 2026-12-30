// Auto-snap timing: capture once when a page holds steady ~1s, then wait for
// the page to change before snapping again (never double-snap the same page).
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(m, m.exports);
  return m.exports;
}
const { autoSnapStep, initialAutoSnapState, AUTO_SNAP_DEFAULTS, pageLook, pageMoving, otherPage, maybeNewPage } = bundle("lib/auto-snap.ts");

const Q = (dx = 0) => [
  { x: dx, y: 0 },
  { x: 40 + dx, y: 0 },
  { x: 40 + dx, y: 40 },
  { x: dx, y: 40 },
];

/** Feed frames every `stepMs` and count how many times it fires. */
function run(frames) {
  let state = initialAutoSnapState;
  let fires = 0;
  const fireTimes = [];
  for (const f of frames) {
    const r = autoSnapStep(state, f, AUTO_SNAP_DEFAULTS);
    state = r.state;
    if (r.fire) {
      fires++;
      fireTimes.push(f.now);
    }
  }
  return { fires, fireTimes };
}

test("a page held steady for ~1s fires exactly once", () => {
  const frames = [];
  for (let t = 0; t <= 2000; t += 100) frames.push({ quad: Q(), now: t });
  const { fires, fireTimes } = run(frames);
  assert.equal(fires, 1, "one snap, not repeated");
  // It fires after the hold, measured from the first steady frame (t=100).
  assert.ok(fireTimes[0] >= AUTO_SNAP_DEFAULTS.holdMs, "not before the hold elapses");
});

test("the hold is the short ~450ms one (Ricky's camera-speed ask), not the old 900", () => {
  // The hold was the biggest fixed per-page cost; it was trimmed to about half
  // a second so a steady page is captured quickly without waiting out a full
  // second. A blurry frame is still caught downstream, so a shorter hold never
  // saves a bad page.
  assert.equal(AUTO_SNAP_DEFAULTS.holdMs, 450, "hold trimmed to ~450ms");
  // A page steady for ~500ms now fires; under the old 900ms hold it would not.
  const frames = [];
  for (let t = 0; t <= 600; t += 100) frames.push({ quad: Q(), now: t });
  assert.equal(run(frames).fires, 1, "a half-second hold is enough to fire");
});

test("it does not snap the same page twice; a new page re-arms it", () => {
  const frames = [];
  for (let t = 0; t <= 2000; t += 100) frames.push({ quad: Q(0), now: t }); // page A
  for (let t = 2100; t <= 4000; t += 100) frames.push({ quad: Q(60), now: t }); // page B (moved)
  const { fires } = run(frames);
  assert.equal(fires, 2, "one snap per distinct page");
});

test("losing the page clears the cooldown so the next page can arm", () => {
  const frames = [];
  for (let t = 0; t <= 1500; t += 100) frames.push({ quad: Q(), now: t }); // fires once
  for (let t = 1600; t <= 1900; t += 100) frames.push({ quad: null, now: t }); // page removed
  for (let t = 2000; t <= 3500; t += 100) frames.push({ quad: Q(), now: t }); // same spot, new page
  const { fires } = run(frames);
  assert.equal(fires, 2);
});

test("a page that keeps moving never auto-snaps", () => {
  const frames = [];
  let dx = 0;
  for (let t = 0; t <= 3000; t += 100) {
    dx += 40; // moves well beyond driftTol every frame
    frames.push({ quad: Q(dx), now: t });
  }
  assert.equal(run(frames).fires, 0);
});

test("no page in view never fires", () => {
  const frames = [];
  for (let t = 0; t <= 3000; t += 100) frames.push({ quad: null, now: t });
  assert.equal(run(frames).fires, 0);
});

// A page as pageLook sees it: `rows` of writing, shifted by dx/dy, a hand, a light.
const W = 200, H = 260;
const look = ({ rows = [3, 5, 6, 9, 12], len = 120, dx = 0, dy = 0, hand = false, light = 1 } = {}) => {
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const ink = rows.includes(Math.floor((y - dy) / 16)) && (y - dy) % 16 < 1 && x - dx > 20 && x - dx < 20 + len;
      g[y * W + x] = (hand && x > 90 && x < 140 && y > 100 && y < 170 ? 130 : ink ? 130 : 225) * light;
    }
  return pageLook(g, W, H, [{ x: 0, y: 0 }, { x: W - 1, y: 0 }, { x: W - 1, y: H - 1 }, { x: 0, y: H - 1 }]);
};

test("telling pages apart: a hand is movement, other writing is another page, shake and light are neither", () => {
  assert.equal(pageMoving(null, look()), false, "the first look");
  assert.equal(pageMoving(look(), look({ hand: true })), true);
  assert.equal(pageMoving(look(), look({ rows: [2, 4, 8] })), false, "writing alone is not a hand");
  for (const same of [{ dx: 1, dy: -1 }, { light: 0.8 }, { light: 1.1, dy: 1 }]) {
    assert.equal(pageMoving(look(), look(same)), false, JSON.stringify(same));
    assert.equal(otherPage(look(), look(same)), false, JSON.stringify(same));
  }
  assert.equal(otherPage(look(), look({ rows: [2, 4, 8, 11] })), true);
});

const seq = (parts) => {
  const frames = [];
  let t = 0;
  for (const [n, f] of parts) for (let i = 0; i < n; i++, t += 120) frames.push({ quad: Q(), now: t, ...f });
  return run(frames);
};

test("a pile scanned from one spot: the next page is taken, the same one is not taken twice", () => {
  const one = look(), two = look({ rows: [2, 4, 8, 11] }), hand = look({ hand: true });
  const pile = seq([[12, { page: one }], [2, { page: hand }], [12, { page: two }]]);
  assert.equal(pile.fires, 2, "one photo each");
  assert.ok(pile.fireTimes[1] >= 14 * 120 + AUTO_SNAP_DEFAULTS.holdMs, "after the hand has gone");
  assert.equal(seq([[12, { page: one }], [2, { page: hand }], [12, { page: look({ dx: 1, dy: 1 }) }]]).fires, 1, "a hand passing over");
  assert.equal(seq([[12, { page: one }], [12, { page: look({ light: 0.8 }) }]]).fires, 1, "a light going off");
});

test("a look that missed the page never fires, and does not re-arm the same page", () => {
  const page = look();
  assert.equal(seq([[3, { page }], [6, { page, missed: true }]]).fires, 0, "the page has gone");
  assert.equal(seq([[12, { page }], [2, { page, missed: true }], [12, { page }]]).fires, 1);
  assert.equal(seq([[12, { page }], [2, { page, missed: true }], [12, { page: look({ rows: [2, 4, 8, 11] }) }]]).fires, 2, "swapped while unseen");
});

test("a lookalike left after a hand crossed the page is asked about, not skipped in silence", () => {
  const page = look(), hand = look({ hand: true });
  let state = initialAutoSnapState, t = 0;
  const step = (n, page) => {
    for (let i = 0; i < n; i++, t += 120) state = autoSnapStep(state, { quad: Q(), now: t, page }).state;
    return maybeNewPage(state, t);
  };
  assert.equal(step(12, page), false, "just taken");
  assert.equal(step(2, hand), false, "the hand is still there");
  assert.equal(step(12, page), true);
});
