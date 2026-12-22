// useScanSession on two devices against one account that keeps the route's
// rule (app/api/scans/session): one save per revision, 409 with the newer scan
// otherwise. SCAN-10 (two devices), SCAN-11 (claim), LEAD-14 (Start over
// beside a save on its way).
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const code = buildSync({
  entryPoints: ["components/use-scan-session.ts"], bundle: true, platform: "node", format: "cjs", write: false, external: ["react"], alias: { "@": "." },
}).outputFiles[0].text;
const real = globalThis.setTimeout;
const flush = async () => {
  for (let k = 0; k < 30; k++) await new Promise((r) => setImmediate(r));
};

// Time that moves only when told to.
let clock = 0;
let timers = [];
let nextTimer = 1;
globalThis.setTimeout = (fn, ms = 0) => (timers.push({ id: nextTimer, at: clock + ms, fn }), nextTimer++);
globalThis.clearTimeout = (id) => (timers = timers.filter((t) => t.id !== id));
async function wait(ms) {
  const until = clock + ms;
  for (;;) {
    await flush();
    const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
    if (!due) break;
    timers = timers.filter((t) => t !== due);
    clock = due.at;
    due.fn();
  }
  clock = until;
  await flush();
}
test.after(() => (globalThis.setTimeout = real));

function reactRuntime() {
  const slots = [];
  let i = 0;
  let effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((d, j) => Object.is(d, b[j]));
  const R = {
    useState: (init) => {
      const s = (slots[i++] ??= { v: typeof init === "function" ? init() : init });
      return [s.v, (n) => (s.v = typeof n === "function" ? n(s.v) : n)];
    },
    useRef: (init) => (slots[i++] ??= { current: init }),
    useCallback: (fn, deps) => {
      const k = i++;
      if (!slots[k] || !same(slots[k].deps, deps)) slots[k] = { fn, deps };
      return slots[k].fn;
    },
    useEffect: (fn, deps) => {
      const k = i++;
      if (!slots[k] || !same(slots[k].deps, deps)) effects.push([k, fn]);
      slots[k] = { ...slots[k], deps };
    },
  };
  return {
    R,
    render(hook, props) {
      i = 0;
      effects = [];
      const out = hook(props);
      for (const [k, fn] of effects) {
        slots[k].undo?.();
        slots[k].undo = fn();
      }
      return out;
    },
  };
}

/** The account. `hold` parks the next request of that kind until released;
 * `lose` answers it with a dropped connection after it has been carried out. */
function account() {
  const a = { state: null, revision: 0, first: 1000, log: [], held: [], hold: null, lose: null, refuse: null };
  const carryOut = (method, body) => {
    if (method === "GET") return [200, { state: a.state, revision: a.revision }];
    if (method === "DELETE") {
      a.state = null;
      a.revision = 0;
      return [200, {}];
    }
    if (a.state ? a.revision !== body.baseRevision : body.baseRevision > 0) return [409, { state: a.state, revision: a.revision }];
    a.revision = a.state ? a.revision + 1 : (a.first += 1000);
    a.state = body.state;
    return [200, { revision: a.revision }];
  };
  a.fetch = async (_url, init = {}) => {
    const method = init.method || "GET";
    a.log.push(method);
    if (a.hold === method) {
      a.hold = null;
      await new Promise((go) => a.held.push(go));
    }
    if (a.refuse === method) {
      a.refuse = null;
      throw new TypeError("Failed to fetch");
    }
    const [status, body] = JSON.parse(JSON.stringify(carryOut(method, init.body && JSON.parse(init.body))));
    if (a.lose === method) {
      a.lose = null;
      throw new TypeError("Failed to fetch");
    }
    return { status, ok: status < 300, json: async () => body, text: async () => "" };
  };
  a.release = async () => {
    a.held.splice(0).forEach((go) => go());
    await flush();
  };
  return a;
}

const quiet = { addEventListener() {}, removeEventListener() {} };
function device(a, name, session = null) {
  const store = new Map();
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const load = () => {
    const react = reactRuntime();
    const m = { exports: {} };
    new Function("module", "exports", "require", "fetch", "localStorage", "document", "window", "navigator", code)(
      m, m.exports, () => react.R, a.fetch, localStorage, { visibilityState: "visible", ...quiet }, quiet, { onLine: true });
    return { react, hook: m.exports.useScanSession };
  };
  let { react, hook } = load();
  const d = {
    session,
    paused: false,
    render() {
      d.out = react.render(hook, { assessmentId: "t", device: name, session: d.session, apply: (s) => (d.session = s), paused: d.paused });
      return d.out;
    },
    set(s) {
      d.session = s;
      d.render();
    },
    reload() {
      ({ react, hook } = load());
      d.render();
    },
  };
  d.render();
  return d;
}
/** Both screens kept up to date while time passes. */
async function pass(ms, ...ds) {
  for (let t = 0; t < ms; t += 400) {
    await wait(400);
    ds.forEach((d) => d.render());
  }
}

const page = (id) => ({ key: "k-" + id, label: "Page", bodyId: id, stripId: null, pages: 1 });
const row = (key, id, studentId) => ({
  key, studentId, name: studentId, pageUploadIds: [id], pageIndexes: [0], detectedName: "", confidence: 90, responses: [], candidateIds: [],
  matchConfidence: 90, suggestedId: null, nameUploadId: null, nameBox: null, unassigned: false,
});
const scan = (...ids) => ({ v: 1, piles: [ids.map(page)], progress: null, groups: null, discarded: [], pageUploadIds: [], grading: null });
const matched = () => ({ ...scan(), piles: [[page("p1")], [page("p2")]], groups: [row("group-0", "p1", "ana"), { ...row("group-1", "p2", "ben"), pageIndexes: [1] }], pageUploadIds: ["p1", "p2"] });
const choose = (s, i, who) => ({ ...s, groups: s.groups.map((g, k) => (k === i ? { ...g, studentId: who, name: who } : g)) });
const pages = (s) => (s?.piles ?? []).flat().map((p) => p.bodyId).sort();
const who = (s) => s.groups.map((g) => g.studentId);

async function bothHave(s) {
  const a = account();
  const one = device(a, "one", s);
  await pass(2000, one);
  const two = device(a, "two");
  await pass(2000, one, two);
  assert.deepEqual(pages(two.session), pages(s), "both devices start with the scan");
  return { a, one, two };
}

test("corrections to two papers at the same moment both reach both devices", async () => {
  const { a, one, two } = await bothHave(matched());
  one.set(choose(one.session, 0, "dee"));
  two.set(choose(two.session, 1, "eli"));
  await pass(40000, one, two);
  for (const s of [a.state, one.session, two.session]) assert.deepEqual(who(s), ["dee", "eli"]);
});

test("one paper corrected two ways at the same moment is a question on both devices", async () => {
  const { a, one, two } = await bothHave(matched());
  one.set(choose(one.session, 0, "dee"));
  two.set(choose(two.session, 0, "eli"));
  await pass(40000, one, two);
  for (const s of [a.state, one.session, two.session]) {
    assert.deepEqual(who(s), [null, "ben"]);
    assert.equal(s.groups[0].unassigned, "clash");
  }
  // Nothing keeps going round once both have it.
  const puts = a.log.filter((m) => m === "PUT").length;
  await pass(40000, one, two);
  assert.equal(a.log.filter((m) => m === "PUT").length, puts);
});

test("a save whose answer was lost is this device's own, not another's choice", async () => {
  const { a, one, two } = await bothHave(matched());
  a.lose = "PUT";
  one.set(choose(one.session, 0, "dee"));
  await pass(1200, one);
  one.set(choose(one.session, 0, "eli"));
  await pass(40000, one, two);
  assert.deepEqual(who(a.state), ["eli", "ben"], "the teacher's last word, with nothing asked");
});

test("an edit made while a save is on its way is not lost to its answer", async () => {
  const { a, one, two } = await bothHave(matched());
  a.hold = "PUT";
  one.set(choose(one.session, 0, "dee"));
  await pass(1200, one);
  one.set(choose(one.session, 1, "eli"));
  await a.release();
  await pass(40000, one, two);
  assert.deepEqual(who(a.state), ["dee", "eli"]);
});

test("Start over beside a save on its way: the scan does not come back (LEAD-14)", async () => {
  for (const ending of ["hold", "lose"]) {
    const a = account();
    const one = device(a, "one", scan("p1"));
    await pass(2000, one);
    a.hold = "PUT";
    one.set(scan("p1", "p2"));
    await pass(1200, one);
    one.set(null);
    const cleared = one.out.clear();
    await flush();
    if (ending === "lose") a.lose = "PUT";
    await a.release();
    await cleared;
    await pass(20000, one);
    assert.equal(a.state, null, ending);
    assert.equal(one.session, null, ending);
  }
});

test("a scan started right after Start over is kept, though the clear is slow (LEAD-14)", async () => {
  const a = account();
  const one = device(a, "one", scan("p1"));
  await pass(2000, one);
  a.hold = "DELETE";
  one.set(null);
  void one.out.clear();
  await flush();
  one.set(scan("n1"));
  await pass(2000, one);
  await a.release();
  await pass(20000, one);
  assert.deepEqual(pages(a.state), ["n1"]);
  assert.deepEqual(pages(one.session), ["n1"]);
});

test("a clear that did not get through is sent again, before anything else (LEAD-14)", async () => {
  const a = account();
  const one = device(a, "one", scan("p1"));
  await pass(2000, one);
  a.refuse = "DELETE";
  one.set(null);
  await one.out.clear();
  assert.deepEqual(pages(a.state), ["p1"], "still there");
  one.set(scan("n1"));
  await pass(20000, one);
  assert.deepEqual(pages(a.state), ["n1"]);
});

test("a scan saved on one device goes from the other, with a note, and is not put back", async () => {
  const { a, one, two } = await bothHave(matched());
  one.set(null);
  await one.out.clear();
  two.set(choose(two.session, 0, "dee"));
  await pass(20000, one, two);
  assert.equal(a.state, null);
  assert.equal(two.session, null);
  assert.match(two.out.notice, /other device/);
});

test("a page taken after a reload is kept when the other device started over; the cleared ones are not", async () => {
  const { a, one, two } = await bothHave(scan("p1"));
  one.set(null);
  await one.out.clear();
  two.session = scan("p1", "p2");
  two.reload();
  await pass(20000, one, two);
  assert.deepEqual(pages(a.state), ["p2"]);
});

test("two devices that tap Grade together: one grades, the other is told (SCAN-11)", async () => {
  const { a, one, two } = await bothHave(scan("p1", "p2"));
  const [x, y] = await Promise.all([one.out.claim(), two.out.claim()]);
  await flush();
  assert.deepEqual([x, y].sort(), ["elsewhere", "ok"]);
  assert.equal(a.state.grading.device, x === "ok" ? "one" : "two");
});

test("a scan that changed on the account since is shown before it is graded (SCAN-11)", async () => {
  const { a, one, two } = await bothHave(scan("p1"));
  a.state = scan("p1", "p2");
  a.revision++;
  assert.equal(await one.out.claim(), "changed");
  assert.deepEqual(pages(one.session), ["p1", "p2"]);
  one.render();
  assert.equal(await one.out.claim(), "ok");
  assert.ok(two);
});

test("an account that cannot be reached does not stop a teacher grading", async () => {
  const { a, one } = await bothHave(scan("p1"));
  a.refuse = "PUT";
  assert.equal(await one.out.claim(), "ok");
  a.hold = "PUT";
  const slow = one.out.claim();
  await wait(11000);
  assert.equal(await slow, "ok");
  await a.release();
});
