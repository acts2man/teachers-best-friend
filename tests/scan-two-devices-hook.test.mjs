// useScanSession on two devices against one account that keeps the route's
// rule (app/api/scans/session): one save per revision, 409 with the newer scan
// otherwise. SCAN-10 (two devices), SCAN-11 (claim), LEAD-14 (Start over
// beside a save on its way).
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { bundle } from "./invariants/lib/bundle.mjs";

const code = buildSync({
  entryPoints: ["components/use-scan-session.ts"], bundle: true, platform: "node", format: "cjs", write: false, external: ["react"], alias: { "@": "." },
}).outputFiles[0].text;
const S = bundle("lib/scan-session.ts");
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

/** The account. `late`: that request is never answered, and is carried out on
 * release. `hold` parks the next request of that kind until released;
 * `lose` answers it with a dropped connection after it has been carried out. */
function account() {
  const a = { state: null, revision: 0, scan: null, first: 1000, log: [], held: [], hold: null, lose: null, refuse: null, late: null };
  const now = () => ({ state: a.state, revision: a.revision, scan: a.scan });
  const carryOut = (method, body, url) => {
    if (method === "GET") return [200, now()];
    if (method === "DELETE") {
      const q = new URL(url, "https://x").searchParams;
      if (a.scan && q.get("scan") && a.scan !== q.get("scan")) return [200, {}];
      const rest = a.state && S.withoutSeen(a.state, new Set(q.get("pages").split(",")));
      if (rest) {
        a.state = rest;
        a.scan = "rest" + (a.first += 1000);
        a.revision = a.first;
        return [200, {}];
      }
      a.scan = null;
      a.state = null;
      a.revision = 0;
      return [200, {}];
    }
    if (a.state ? a.revision !== body.baseRevision : body.baseRevision > 0) return [409, now()];
    a.revision = a.state ? a.revision + 1 : (a.first += 1000);
    a.state = body.state;
    a.scan ??= body.scan;
    return [200, { revision: a.revision, scan: a.scan }];
  };
  a.fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    a.log.push(method);
    if (a.late === method) {
      a.late = null;
      a.held.push(() => carryOut(method, init.body && JSON.parse(init.body), url));
      return new Promise(() => {});
    }
    if (a.hold === method) {
      a.hold = null;
      await new Promise((go) => a.held.push(go));
    }
    if (a.refuse === method) {
      a.refuse = null;
      throw new TypeError("Failed to fetch");
    }
    const [status, body] = JSON.parse(JSON.stringify(carryOut(method, init.body && JSON.parse(init.body), url)));
    if (a.lose === method) {
      a.lose = null;
      throw new TypeError("Failed to fetch");
    }
    return { status, ok: status < 300, json: async () => body, text: async () => JSON.stringify(body) };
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
      m, m.exports, () => react.R, (...x) => (d.offline ? Promise.reject(new TypeError("Failed to fetch")) : a.fetch(...x)), localStorage, { visibilityState: "visible", ...quiet }, quiet, { onLine: true });
    return { react, hook: m.exports.useScanSession };
  };
  let react, hook;
  const d = {
    store,
    session,
    paused: false,
    render() {
      d.out = react.render(hook, { assessmentId: "t", device: name, session: d.session, apply: (s) => (d.session = s), paused: d.paused, closing: d.closing });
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
  d.reload();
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

// ---- Independent review of #277 (22 Dec 2026) ----

test("an answer given offline never lands on a paper of the next scan", async () => {
  const unread = (id) => ({ ...matched(), piles: [[page(id)]], pageUploadIds: [id], groups: [{ ...row("group-0", id, null), name: "", unassigned: "unread" }] });
  const { a, one, two } = await bothHave(unread("p1"));
  // The phone answers while it cannot save; the computer starts over and scans on.
  two.offline = true;
  two.set({ ...two.session, groups: [{ ...two.session.groups[0], studentId: "ella", name: "ella", unassigned: false }] });
  one.set(null);
  await one.out.clear();
  one.set(unread("u1"));
  await pass(2000, one, two);
  two.offline = false;
  await pass(40000, one, two);
  for (const s of [a.state, one.session, two.session]) assert.deepEqual([pages(s), who(s), s.groups[0].unassigned], [["u1"], [null], "unread"]);
});

test("a clear that arrives late does not delete the scan started since on the other device", async () => {
  const { a, one, two } = await bothHave(scan("p1"));
  a.refuse = "DELETE";
  one.set(null);
  await one.out.clear();
  two.set(null);
  await two.out.clear();
  two.set(scan("n1", "n2"));
  await pass(2000, two);
  await pass(20000, one, two);
  for (const s of [a.state, one.session, two.session]) assert.deepEqual(pages(s), ["n1", "n2"]);
});

test("nor does the second clear sent after a save that was on its way", async () => {
  const { a, one, two } = await bothHave(scan("p1"));
  a.hold = "PUT";
  one.set(scan("p1", "p2"));
  await pass(1200, one);
  one.set(null);
  const cleared = one.out.clear();
  await flush();
  two.set(null);
  await two.out.clear();
  two.set(scan("n1"));
  await pass(2000, two);
  await a.release();
  await cleared;
  await pass(20000, one, two);
  assert.deepEqual(pages(a.state), ["n1"]);
});

test("a page the account never had is kept after the update from an older build", async () => {
  const a = account();
  const one = device(a, "one", scan("p1"));
  await pass(2000, one);
  one.store.set("tbf.scan-synced.t", "1");
  one.session = scan("p1", "p2");
  one.reload();
  await pass(20000, one);
  assert.deepEqual(pages(a.state), ["p1", "p2"]);
  assert.deepEqual(pages(one.session), ["p1", "p2"]);
});

test("a save that is never answered does not hold up the next ones for good", async () => {
  const a = account();
  const one = device(a, "one", scan("p1"));
  await pass(2000, one);
  a.hold = "PUT";
  one.set(scan("p1", "p2"));
  await pass(1200, one);
  one.set(scan("p1", "p2", "p3"));
  await pass(90000, one);
  assert.deepEqual(pages(a.state), ["p1", "p2", "p3"]);
});

test("a new scan waiting on a clear is saved at once when the clear goes through", async () => {
  const a = account();
  const one = device(a, "one", scan("p1"));
  await pass(2000, one);
  a.refuse = "DELETE";
  one.set(null);
  await one.out.clear();
  one.set(scan("n1"));
  await pass(2000, one);
  assert.deepEqual(pages(a.state), ["n1"]);
  assert.equal(one.out.saveProblem, "");
});

// ---- Second independent review of #277 (22 Dec 2026) ----

test("a Start over that arrives late leaves the pages scanned since", async () => {
  const { a, one, two } = await bothHave(scan("p1"));
  one.offline = true;
  one.set(null);
  await one.out.clear();
  two.set({ ...two.session, piles: [...two.session.piles, [page("p2")]] });
  await pass(20000, one, two);
  one.offline = false;
  await pass(40000, one, two);
  for (const s of [a.state, one.session, two.session]) assert.deepEqual(pages(s), ["p2"]);
});

test("the same files scanned again and sorted otherwise do not take an old answer", async () => {
  const unread = (piles) => ({
    ...scan(), piles: piles.map((p) => p.map(page)), pageUploadIds: piles.flat(),
    groups: piles.map((p, i) => ({ ...row("group-" + i, p[0], null), name: "", unassigned: "unread", pageUploadIds: p, pageIndexes: p.map((id) => piles.flat().indexOf(id)) })),
  });
  const { a, one, two } = await bothHave(unread([["p1"], ["p2"]]));
  two.offline = true;
  two.set({ ...two.session, groups: two.session.groups.map((g, i) => (i ? g : { ...g, studentId: "ella", name: "ella", unassigned: false })) });
  one.set(null);
  await one.out.clear();
  one.set(unread([["p1", "p2"]]));
  await pass(2000, one, two);
  two.offline = false;
  await pass(40000, one, two);
  for (const s of [a.state, one.session, two.session])
    for (const g of s.groups) if (g.pageUploadIds.includes("p2")) assert.ok(!g.studentId || g.unassigned, JSON.stringify(g));
});

test("saving a class asks the account first: a correction just made elsewhere is shown", async () => {
  const { one, two } = await bothHave(matched());
  await pass(16000, one, two);
  two.set(choose(two.session, 0, "dee"));
  await pass(1200, two);
  assert.deepEqual(who(one.session), ["ana", "ben"], "not seen yet");
  assert.equal(await one.out.claim(), "changed");
  assert.deepEqual(who(one.session), ["dee", "ben"]);
  one.render();
  assert.equal(await one.out.claim(), "ok");
});

test("a class the other device has just saved is not graded or saved again here", async () => {
  const { a, one, two } = await bothHave(matched());
  await pass(16000, one, two);
  one.set(null);
  await one.out.clear();
  assert.equal(await two.out.claim(), "changed");
  assert.equal(two.session, null);
  two.render();
  assert.match(two.out.notice, /saved or cleared this class/);
  await pass(20000, one, two);
  assert.equal(a.state, null);
});

test("a clear that is still owed is sent after a reload", async () => {
  const { a, one } = await bothHave(scan("p1"));
  one.offline = true;
  one.set(null);
  await one.out.clear();
  one.reload();
  one.offline = false;
  await pass(2000, one);
  assert.equal(a.state, null);
  assert.equal(one.session, null);
});

test("a save given up on that lands after Start over does not bring the scan back", async () => {
  const a = account();
  const one = device(a, "one");
  await pass(1000, one);
  a.late = "PUT";
  one.set(scan("p1"));
  await pass(1200, one);
  one.offline = true;
  await pass(62000, one);
  one.offline = false;
  one.set(null);
  await one.out.clear();
  await a.release();
  assert.deepEqual(pages(a.state), ["p1"], "it landed");
  await pass(40000, one);
  assert.equal(a.state, null);
  assert.equal(one.session, null);
});

test("a save waiting its turn as the class is cleared elsewhere does not send it back", async () => {
  // The save's wait after an edit and the check for news end at one moment.
  for (let gap = 0; gap <= 16000; gap += 400) {
    const { a, one, two } = await bothHave(matched());
    await pass(gap, one, two);
    two.set(null);
    await two.out.clear();
    one.set(choose(one.session, 0, "dee"));
    await pass(40000, one, two);
    assert.equal(a.state, null, "after " + gap);
  }
});

// ---- Third independent review of #277 (22 Dec 2026) ----

/** Taps Confirm on `d` while its last answer's save is on its way. */
async function confirmBesideASave(a, d) {
  d.set(choose(d.session, 1, "eli"));
  a.hold = "PUT";
  await pass(1200, d);
  const got = d.out.claim();
  await flush();
  await a.release();
  await pass(1200, d);
  return got;
}

test("a correction that comes in with a save already on its way stops the saving too", async () => {
  const { a, one, two } = await bothHave(matched());
  two.set(choose(two.session, 0, "dee"));
  await pass(1200, two);
  assert.equal(await confirmBesideASave(a, one), "changed");
  assert.deepEqual(who(one.session), ["dee", "eli"], "both answers are on screen");
  assert.equal(await one.out.claim(), "ok", "and a second tap goes ahead");
});

test("so does a page the other device added", async () => {
  const { a, one, two } = await bothHave(matched());
  two.set({ ...two.session, piles: [...two.session.piles, [page("p9")]] });
  await pass(1200, two);
  assert.equal(await confirmBesideASave(a, one), "changed");
  assert.deepEqual(pages(one.session), ["p1", "p2", "p9"]);
});

test("a page that comes in while the class is being saved outlives the clear", async () => {
  const { a, one, two } = await bothHave(matched());
  two.set({ ...two.session, piles: [...two.session.piles, [page("p9")]] });
  await pass(20000, one, two);
  assert.deepEqual(pages(one.session), ["p1", "p2", "p9"]);
  const cleared = one.out.clear(["p1", "p2"]);
  one.set(null);
  await cleared;
  await pass(20000, one, two);
  for (const s of [a.state, one.session, two.session]) assert.deepEqual(pages(s), ["p9"]);
});

test("one device alone is not told that another changed the class", async () => {
  const a = account();
  // As the panel hands it over: its own empty failed-page list is always there.
  const own = (s) => ({ ...s, failed: { one: [] }, dismissed: [] });
  const one = device(a, "one", own(matched()));
  await pass(2000, one);
  a.lose = "PUT";
  one.set(own(choose(one.session, 1, "eli")));
  await pass(1200, one);
  assert.equal(await one.out.claim(), "ok");
  assert.deepEqual(who(a.state), ["ana", "eli"]);
});

test("two devices that save one class together: one does, the other is told each time it asks", async () => {
  const { one, two } = await bothHave(matched());
  assert.equal(await one.out.claim(), "ok");
  assert.equal(await two.out.claim(), "elsewhere");
  two.render();
  assert.equal(await two.out.claim(), "elsewhere");
});

// ---- Fourth independent review of #277 (22 Dec 2026) ----

test("the papers changed since a save took them are found, and only those", () => {
  const then = { groups: matched().groups, discarded: new Set() };
  const now = (groups, discarded = []) => ({ groups, discarded });
  const keys = (n, idOf) => S.changedPapers(then, n, idOf).map((c) => c.was.key);
  assert.deepEqual(keys(now(matched().groups)), []);
  assert.deepEqual(keys(now(choose(matched(), 0, "dee").groups)), ["group-0"], "another student");
  assert.deepEqual(keys(now(matched().groups, ["group-1"])), ["group-1"], "set aside");
  assert.deepEqual(keys(now(matched().groups.slice(1))), ["group-0"], "undone");
  assert.deepEqual(keys(now(matched().groups.map((g, i) => (i ? { ...g, unassigned: "clash" } : g)))), ["group-1"], "a question now");
  assert.deepEqual(keys(null), [], "started over: nothing to compare with");
  const aside = { ...then, discarded: new Set(["group-0"]) };
  assert.deepEqual(S.changedPapers(aside, now(matched().groups)).map((c) => c.was.key), ["group-0"], "taken back");
  // A new student is given an id while the class is saved: the same paper.
  const fresh = [{ ...row("group-0", "p1", null), name: "Pat" }];
  const made = [{ ...fresh[0], studentId: "new-1" }];
  assert.deepEqual(S.changedPapers({ groups: fresh, discarded: new Set() }, now(made), () => "new-1"), []);
  assert.equal(S.changedPapers({ groups: fresh, discarded: new Set() }, now(made), () => "new-2").length, 1);
});

test("a match changed just as the other device saves the class is not dropped without a word", async () => {
  const { one, two } = await bothHave(matched());
  await pass(16000, one, two);
  one.set(null);
  await one.out.clear();
  two.set(choose(two.session, 0, "dee"));
  await pass(20000, one, two);
  assert.equal(two.session, null);
  assert.match(two.out.notice, /that change was not part of it/);
});

test("a saving note taken back by its own device is not written again by the other", () => {
  const note = { device: "one", at: 1 };
  const [server, local] = [matched(), { ...matched(), grading: note }];
  assert.equal(S.mergeSessions(server, local, "two/tab", matched()).grading, null);
  assert.deepEqual(S.mergeSessions(server, local, "one/tab", matched()).grading, note);
  // Nor brought back to its own device, by a save the other made in between.
  assert.equal(S.mergeSessions(local, server, "one/tab", local).grading, null);
  assert.deepEqual(S.mergeSessions(local, server, "one/tab", matched()).grading, note, "another tab's is kept");
  assert.deepEqual(S.mergeSessions(local, server, "two/tab", local).grading, note);
});

test("a note taken back as the other device saves is gone from the account", async () => {
  const { a, one, two } = await bothHave(matched());
  assert.equal(await one.out.claim(), "ok");
  one.set({ ...one.session, grading: { device: "one", at: a.state.grading.at } });
  await pass(1200, one);
  await pass(20000, one, two);
  assert.equal(two.session.grading.device, "one");
  // The save failed: the note goes, as the other device writes something.
  a.state = { ...a.state, dismissed: [] };
  a.revision++;
  one.set({ ...one.session, grading: null });
  await pass(20000, one, two);
  for (const s of [a.state, one.session, two.session]) assert.equal(s.grading, null);
});

test("a class finished on the other device is not put back by the one still saving it", async () => {
  const { a, one, two } = await bothHave(matched());
  Object.assign(one, { paused: true, closing: true });
  assert.equal(await one.out.claim(), "ok");
  // Out of reach for long enough, and the other device saves the class.
  two.set(null);
  await two.out.clear();
  assert.equal(a.state, null);
  // The note's next beat.
  one.set({ ...one.session, grading: { device: "one", at: Date.now() + 30000 } });
  await pass(5000, one);
  assert.equal(one.out.current(), null, "it is told");
  assert.equal(a.state, null, "and the class is not back on the account");
});

test("a note dated an hour ahead does not hold the class", () => {
  const at = 1e12;
  assert.ok(S.gradingElsewhere({ grading: { device: "x", at: at - 30000 } }, "me", at));
  assert.ok(S.gradingElsewhere({ grading: { device: "x", at: at + 30000 } }, "me", at));
  assert.ok(!S.gradingElsewhere({ grading: { device: "x", at: at + 3600000 } }, "me", at));
});

// ---- Fifth independent review of #277 (22 Dec 2026) ----

test("the same picture on two rows is not a change, whichever is set aside", () => {
  const twins = [row("group-0", "p1", "ana"), row("group-1", "p1", "ben")];
  for (const aside of [[], ["group-0"], ["group-1"]])
    assert.deepEqual(S.changedPapers({ groups: twins, discarded: new Set(aside) }, { groups: twins, discarded: aside }), []);
  const swapped = [twins[0], { ...twins[1], studentId: "cy", name: "cy" }];
  assert.deepEqual(S.changedPapers({ groups: twins, discarded: new Set() }, { groups: swapped, discarded: [] }).map((c) => c.was.key), ["group-1"]);
});
