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
const { autoSnapStep, initialAutoSnapState, AUTO_SNAP_DEFAULTS, sceneThumb, sceneChanged } = bundle("lib/auto-snap.ts");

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

test("lifting the top page off a pile re-arms it though the outline has not moved", () => {
  const frames = [];
  for (let t = 0; t <= 1500; t += 100) frames.push({ quad: Q(), now: t });
  for (let t = 1600; t <= 1900; t += 100) frames.push({ quad: Q(), now: t, changed: true });
  for (let t = 2000; t <= 3500; t += 100) frames.push({ quad: Q(), now: t });
  const { fires, fireTimes } = run(frames);
  assert.equal(fires, 2, "one per page");
  assert.ok(fireTimes[1] >= 2000 + AUTO_SNAP_DEFAULTS.holdMs - 100, "and not while the page is still moving");
});

test("sceneChanged: a hand across the picture, not a trembling phone or a dimmer room", () => {
  const w = 120, h = 160;
  const view = (dx, hand, light = 1) => {
    const g = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const page = x >= 20 + dx && x < 100 + dx && y >= 25 && y < 135;
        g[y * w + x] = (hand && x > 60 && y > 50 && y < 110 ? 110 : page ? 220 : 90) * light;
      }
    return sceneThumb(g, w, h);
  };
  assert.equal(sceneChanged(null, view(0, false)), false, "the first look");
  assert.equal(sceneChanged(view(0, false), view(1, false)), false);
  assert.equal(sceneChanged(view(0, false), view(0, false, 0.93)), false);
  assert.equal(sceneChanged(view(0, false), view(0, true)), true);
});
