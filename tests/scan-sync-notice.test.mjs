// A class scan saved from the phone that does not reach the account used to
// fail in silence: useScanSession's save returned on a refusal (413, 500, a
// sign-in that expired) or a dropped connection, said nothing, and did not try
// again until something else changed -- so after "Finished" the computer could
// show an older scan, or none, with no word on either device. These pin that
// the panel says so, that the same save is sent again on the next check, and
// that the notice clears once a save lands.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

function bundle(path, external = []) {
  const r = buildSync({
    entryPoints: [path],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    external,
    alias: { "@": "." },
  });
  const shim = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(shim, shim.exports, (m) => globalThis.__fakeModules[m]);
  return shim.exports;
}

const N = bundle("lib/scan-sync-notice.ts");

test("a refused or dropped save gets a plain sentence, and only passing faults are retried", () => {
  const big = N.syncProblem({ kind: "refused", status: 413, message: "This scan is too large to save to your account." });
  assert.equal(big.retry, false, "the same scan is refused the same way: wait for the next change");
  assert.match(big.message, /too large/);
  assert.match(big.message, /still safe on this device/);
  for (const f of [{ kind: "network" }, { kind: "conflict" }, { kind: "refused", status: 500 }, { kind: "refused", status: 502 }, { kind: "refused", status: 429 }]) {
    const p = N.syncProblem(f);
    assert.equal(p.retry, true, JSON.stringify(f));
    assert.match(p.message, /other device can’t see the latest pages/);
    assert.match(p.message, /keep trying/);
  }
  const out = N.syncProblem({ kind: "refused", status: 401 });
  assert.match(out.message, /signed out/);
  const bad = N.syncProblem({ kind: "refused", status: 400 });
  assert.equal(bad.retry, false);
  assert.doesNotMatch(bad.message, /keep trying/, "never promise a retry that will not happen");
});

// --- The hook itself, run against a minimal hooks runtime -------------------
// Index-based state/ref slots, effects collected and run by hand, timers
// collected and run by hand: enough to drive useScanSession's real code.
function makeReact() {
  let slots = [];
  let i = 0;
  let effects = [];
  const R = {
    useState(init) {
      const k = i++;
      if (!(k in slots)) slots[k] = { v: typeof init === "function" ? init() : init };
      const s = slots[k];
      return [s.v, (n) => (s.v = typeof n === "function" ? n(s.v) : n)];
    },
    useRef(init) {
      const k = i++;
      if (!(k in slots)) slots[k] = { current: init };
      return slots[k];
    },
    useCallback(fn, deps) {
      const k = i++;
      const prev = slots[k];
      if (prev && deps && prev.deps && deps.length === prev.deps.length && deps.every((d, j) => Object.is(d, prev.deps[j]))) return prev.fn;
      slots[k] = { fn, deps };
      return fn;
    },
    useEffect(fn, deps) {
      const k = i++;
      const prev = slots[k];
      const changed = !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, j) => !Object.is(d, prev.deps[j]));
      slots[k] = { deps };
      if (changed) effects.push(fn);
    },
  };
  return {
    R,
    render(hook, props) {
      i = 0;
      effects = [];
      const out = hook(props);
      for (const e of effects) e();
      return out;
    },
  };
}

function harness(answers) {
  const timers = [];
  const calls = [];
  globalThis.setTimeout = (fn) => (timers.push(fn), timers.length);
  globalThis.clearTimeout = () => {};
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  globalThis.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    calls.push(method);
    const a = await answers[method].shift();
    if (a === "network") throw new TypeError("Failed to fetch");
    return { status: a.status, ok: a.status >= 200 && a.status < 300, json: async () => a.body, text: async () => JSON.stringify(a.body) };
  };
  const react = makeReact();
  globalThis.__fakeModules = { react: react.R };
  const H = bundle("components/use-scan-session.ts", ["react"]);
  const flush = () => new Promise((r) => setImmediate(r));
  return { H, react, timers, calls, flush };
}

const session = { v: 1, piles: [[{ key: "k1", label: "Page", bodyId: "b1", stripId: "s1", pages: 1 }]], progress: null, groups: null, discarded: [], pageUploadIds: [], grading: null };

async function runTimers(h) {
  const due = h.timers.splice(0);
  for (const t of due) t();
  for (let k = 0; k < 5; k++) await h.flush();
}

test("a save refused with a 500 is said out loud, sent again on the next check, and the notice clears when it lands", async () => {
  const h = harness({
    GET: [{ status: 200, body: { state: null, revision: 0 } }, { status: 200, body: { state: null, revision: 0 } }],
    PUT: [{ status: 500, body: { error: "Couldn’t save the scan in progress." } }, { status: 200, body: { revision: 1 } }],
  });
  const props = { assessmentId: "a1", device: "d1", session, apply() {}, paused: false };
  h.react.render(h.H.useScanSession, props);
  await runTimers(h); // first check: account empty, this scan was never synced -> it goes up, and is refused
  let out = h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls, ["GET", "PUT"]);
  assert.match(out.saveProblem, /other device can’t see the latest pages/, "the teacher is told");
  await runTimers(h); // next check: nothing new on the account, so the same scan is sent again
  out = h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls, ["GET", "PUT", "GET", "PUT"], "retried without waiting for another change");
  assert.equal(out.saveProblem, "", "cleared once the save lands");
});

test("a dropped connection is retried on the next check too", async () => {
  const h = harness({
    GET: [{ status: 200, body: { state: null, revision: 0 } }, { status: 200, body: { state: null, revision: 0 } }],
    PUT: ["network", { status: 200, body: { revision: 1 } }],
  });
  const props = { assessmentId: "a2", device: "d1", session, apply() {}, paused: false };
  h.react.render(h.H.useScanSession, props);
  await runTimers(h);
  let out = h.react.render(h.H.useScanSession, props);
  assert.match(out.saveProblem, /isn’t reaching your account/);
  await runTimers(h);
  out = h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls, ["GET", "PUT", "GET", "PUT"]);
  assert.equal(out.saveProblem, "");
});

test("a scan too large for the account is said once and not re-sent on every check", async () => {
  const h = harness({
    GET: [{ status: 200, body: { state: null, revision: 0 } }, { status: 200, body: { state: null, revision: 0 } }],
    PUT: [{ status: 413, body: { error: "This scan is too large to save to your account." } }],
  });
  const props = { assessmentId: "a3", device: "d1", session, apply() {}, paused: false };
  h.react.render(h.H.useScanSession, props);
  await runTimers(h);
  let out = h.react.render(h.H.useScanSession, props);
  assert.match(out.saveProblem, /too large to save to your account\. It’s still safe on this device/);
  await runTimers(h);
  out = h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls, ["GET", "PUT", "GET"], "no second megabyte for the same refusal");
  assert.match(out.saveProblem, /too large/, "and the notice stays");
});

test("two conflicts in a row are retried on the next check without a red line", async () => {
  const h = harness({
    GET: [{ status: 200, body: { state: null, revision: 0 } }, { status: 200, body: { state: null, revision: 2 } }],
    PUT: [{ status: 409, body: { state: null, revision: 2 } }, { status: 409, body: { state: null, revision: 2 } }, { status: 200, body: { revision: 3 } }],
  });
  const props = { assessmentId: "a4", device: "d1", session, apply() {}, paused: false };
  h.react.render(h.H.useScanSession, props);
  await runTimers(h);
  let out = h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls, ["GET", "PUT", "PUT"]);
  assert.equal(out.saveProblem, "", "both devices saving at once is not an alarm");
  await runTimers(h);
  out = h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls, ["GET", "PUT", "PUT", "GET", "PUT"], "sent again on the next check");
  assert.equal(out.saveProblem, "");
});

test("Start over clears the notice and the pending retry", async () => {
  const h = harness({
    GET: [{ status: 200, body: { state: null, revision: 0 } }, { status: 200, body: { state: null, revision: 0 } }],
    PUT: [{ status: 500, body: {} }, { status: 200, body: { revision: 1 } }],
    DELETE: [{ status: 200, body: {} }],
  });
  const props = { assessmentId: "a5", device: "d1", session, apply() {}, paused: false };
  let out = h.react.render(h.H.useScanSession, props);
  await runTimers(h);
  out = h.react.render(h.H.useScanSession, props);
  assert.notEqual(out.saveProblem, "");
  await out.clear();
  out = h.react.render(h.H.useScanSession, props);
  assert.equal(out.saveProblem, "");
  // The account is empty after Start over; the old failure must not send the
  // cleared scan back up on the next check.
  h.calls.length = 0;
  await runTimers(h);
  h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls.filter((c) => c === "PUT"), [], "no retry of the scan that was cleared");
});

test("a device that keeps losing the conflict race is told on the second round", async () => {
  const c = { status: 409, body: { state: null, revision: 2 } };
  const h = harness({
    GET: [{ status: 200, body: { state: null, revision: 0 } }, { status: 200, body: { state: null, revision: 2 } }],
    PUT: [c, c, c, c],
  });
  const props = { assessmentId: "a6", device: "d1", session, apply() {}, paused: false };
  h.react.render(h.H.useScanSession, props);
  await runTimers(h);
  let out = h.react.render(h.H.useScanSession, props);
  assert.equal(out.saveProblem, "", "first round: quiet");
  await runTimers(h);
  out = h.react.render(h.H.useScanSession, props);
  assert.deepEqual(h.calls, ["GET", "PUT", "PUT", "GET", "PUT", "PUT"]);
  assert.match(out.saveProblem, /isn’t reaching your account/, "second round: said");
});

// An answer the account gave before this device's own save or Start over, but
// which arrives after it, is out of date (`writes` in the hook).
const later = () => {
  let land;
  return [new Promise((r) => (land = r)), (body) => land({ status: 200, body })];
};
const empty = { status: 200, body: { state: null, revision: 0 } };

test("an answer from before this device's save does not clear the screen", async () => {
  const [slow, land] = later();
  const h = harness({ GET: [empty, slow, empty, empty], PUT: [{ status: 200, body: { revision: 1 } }] });
  const applied = [];
  const props = { assessmentId: "a7", device: "d1", session: null, apply: (s) => applied.push(s), paused: false };
  h.react.render(h.H.useScanSession, props);
  await runTimers(h); // first look: nothing on the account, nothing here
  const poll = h.timers.splice(0);
  for (const t of poll) t(); // the second look is asked, and is slow
  h.react.render(h.H.useScanSession, { ...props, session });
  await runTimers(h); // meanwhile the teacher's page is saved
  assert.equal(h.calls.at(-1), "PUT");
  land({ state: null, revision: 0 });
  for (let k = 0; k < 5; k++) await h.flush();
  assert.deepEqual(applied, [], "the page just scanned stays on the screen");
});

test("a slow first look that Start over overtakes still leaves the next page saved", async () => {
  const [slow, land] = later();
  const h = harness({ GET: [slow, empty, empty], PUT: [{ status: 200, body: { revision: 1 } }], DELETE: [{ status: 200, body: {} }] });
  const applied = [];
  const props = { assessmentId: "a8", device: "d1", session, apply: (s) => applied.push(s), paused: false };
  const out = h.react.render(h.H.useScanSession, props);
  await runTimers(h); // the first look is asked, and is slow
  await out.clear(); // Start over
  const next = { ...session, piles: [[{ ...session.piles[0][0], key: "k2", bodyId: "b2", stripId: "s2" }]] };
  h.react.render(h.H.useScanSession, { ...props, session: next }); // and a new page
  land({ state: session, revision: 4 }); // the scan that was just cleared
  for (let k = 0; k < 5; k++) await h.flush();
  assert.deepEqual(applied, [], "the cleared scan does not come back");
  await runTimers(h); // the next look counts as the first, so the page goes up
  assert.equal(h.calls.filter((c) => c === "PUT").length, 1, h.calls.join());
});

test("the class-scan panel shows the save problem as an alert", () => {
  const panel = readFileSync("components/teacher-class-scan.tsx", "utf8");
  assert.match(panel, /\{sync\.saveProblem && \([\s\S]{0,200}role="alert"[\s\S]{0,80}\{sync\.saveProblem\}/);
});
