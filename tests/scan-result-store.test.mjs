// A failed write of a finished analysis is no longer logged and ignored (found
// 14 Dec 2026). The poll route used to console.error the failed write of
// scans.result, then charge, flip the row to `complete` and delete the
// provider's copy -- so every later poll of the job found an empty result and
// the job could not be collected again. Proven when:
//   - storeScanResult tries a passing failure again (an error reply or a
//     rejected request) and reports success as soon as one write lands;
//   - it gives up after RESULT_WRITE_ATTEMPTS and says why;
//   - the route stops with a 500 (which the browser's poll retries) BEFORE it
//     records usage, settles the pages or deletes the provider copy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
function bundle(entry) {
  const r = buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  return m.exports;
}
const S = bundle("lib/scan-result-store.ts");
const noWait = async () => {};

test("one write that lands is enough", async () => {
  let calls = 0;
  const r = await S.storeScanResult(async () => (calls++, { error: null }), { wait: noWait });
  assert.deepEqual(r, { ok: true });
  assert.equal(calls, 1);
});

test("a failed write, then a rejected one, then one that lands", async () => {
  const replies = [{ error: { message: "timeout" } }, "throw", { error: null }];
  let calls = 0;
  const r = await S.storeScanResult(async () => {
    const next = replies[calls++];
    if (next === "throw") throw new TypeError("fetch failed");
    return next;
  }, { wait: noWait });
  assert.deepEqual(r, { ok: true });
  assert.equal(calls, 3);
});

test("gives up after the set number of tries and says why", async () => {
  let calls = 0;
  const r = await S.storeScanResult(async () => (calls++, { error: { message: "disk full" } }), { wait: noWait });
  assert.equal(r.ok, false);
  assert.equal(r.message, "disk full");
  assert.equal(r.attempts, S.RESULT_WRITE_ATTEMPTS);
  assert.equal(calls, S.RESULT_WRITE_ATTEMPTS);
});

test("a value Postgres refuses outright is not tried again", async () => {
  let calls = 0;
  const r = await S.storeScanResult(async () => (calls++, { error: { message: "unsupported Unicode escape sequence", code: "22P05" } }), { wait: noWait });
  assert.equal(r.ok, false);
  assert.equal(r.permanent, true);
  assert.equal(calls, 1);
  assert.equal(S.wontFixItself("54000"), true);
  assert.equal(S.wontFixItself("57014"), false, "a statement timeout may pass");
  assert.equal(S.wontFixItself(undefined), false);
});

test("a passing failure that never lands is not marked permanent", async () => {
  const r = await S.storeScanResult(async () => ({ error: { message: "fetch failed", code: "" } }), { wait: noWait });
  assert.equal(r.permanent, false);
});

test("the poll route stops before charging, completing or deleting when the write fails", () => {
  const src = readFileSync("app/api/analyze/[scanId]/route.ts", "utf8");
  const store = src.indexOf("await storeScanResult(");
  const bail = src.indexOf("throw new HttpError(500, RESULT_NOT_SAVED_MESSAGE)");
  assert.match(src, /if \(!resultWrite\.ok && resultWrite\.permanent\) \{[\s\S]*?\} else if \(!resultWrite\.ok\) \{/, "only a passing failure throws");
  assert.ok(store > 0 && bail > store, "the failed write throws");
  const after = src.slice(bail);
  for (const step of ["recordScanUsage(svc, scanId, {\n      ok: true", "settle(svc, user, p, scanId, !deliveredNothing)", "recordProviderDeleted(svc, scanId, providerId"])
    assert.ok(after.includes(step), "after the bail-out: " + step.split("(")[0]);
  const between = src.slice(store, bail);
  for (const step of ["recordScanUsage(", "settle(", "recordProviderDeleted("])
    assert.ok(!between.includes(step), "nothing settles before the bail-out: " + step);
  assert.ok(!/if \(writeError\)\s*console\.error/.test(src), "the old log-and-carry-on is gone");
});

test("the teacher's sentence is plain English", () => {
  assert.match(S.RESULT_NOT_SAVED_MESSAGE, /couldn’t be saved/);
});
