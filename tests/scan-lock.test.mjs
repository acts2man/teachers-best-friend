// One tab of a browser grades a test's scan at a time (SCAN-11).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bundle } from "./invariants/lib/bundle.mjs";

// The browser's lock manager, as far as this uses it.
function lockManager() {
  const held = new Map();
  const waiting = [];
  const run = async (name, fn) => {
    held.set(name, true);
    try {
      await fn({ name });
    } finally {
      held.delete(name);
      const at = waiting.findIndex((w) => w.name === name);
      if (at >= 0) waiting.splice(at, 1)[0].go();
    }
  };
  return {
    request(name, options, fn) {
      if (!held.has(name)) return run(name, fn);
      if (options.ifAvailable) return Promise.resolve(fn(null));
      return new Promise((resolve, reject) => {
        waiting.push({ name, go: () => resolve(run(name, fn)) });
        options.signal?.addEventListener("abort", () => reject(new Error("stopped")));
      });
    },
  };
}
const use = (locks) => Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
const L = bundle("lib/scan-lock.ts");
const settle = () => new Promise((r) => setTimeout(r, 5));

test("the second tab is refused, told when the first is through, and may then go on", async () => {
  use(lockManager());
  const first = await L.takeScanLock("t");
  assert.equal(typeof first, "function");
  assert.equal(await L.takeScanLock("t"), null);
  assert.ok(await L.takeScanLock("another test"));
  let free = 0;
  L.onScanLockFree("t", () => free++);
  await settle();
  assert.equal(free, 0);
  first();
  await settle();
  assert.equal(free, 1);
  assert.equal(typeof (await L.takeScanLock("t")), "function");
});

test("a browser without locks, or that refuses them, still grades", async () => {
  use(undefined);
  assert.equal(typeof (await L.takeScanLock("t")), "function");
  use({ request: () => Promise.reject(new Error("SecurityError")) });
  assert.equal(typeof (await L.takeScanLock("t")), "function");
});

test("grading takes the tab's lock and then the account's, and lets go however it ends", () => {
  const panel = readFileSync("components/teacher-class-scan.tsx", "utf8");
  const grade = panel.slice(panel.indexOf("async function gradeCaptured("));
  const [lock, claim, plan] = ["takeScanLock(a.id)", "sync.claim()", "let resumed = plan"].map((s) => grade.indexOf(s));
  assert.ok(lock > 0 && lock < claim && claim < plan, "before anything is sent");
  assert.match(grade, /\} finally \{\s*letGo\?\.\(\);/);
  const stack = panel.slice(panel.indexOf("async function startStackScan("));
  assert.ok(stack.indexOf("takeScanLock(a.id)") < stack.indexOf("openPdfs("));
  assert.match(stack, /\} finally \{\s*letGo\(\);/);
});
