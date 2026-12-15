// Two ways a photo of a child's work could go missing on the in-app camera
// with nobody told (silent-failure audit, 14 Dec 2026):
//   1. canvas.toBlob answered null (the phone short of memory). The shutter
//      flash had already fired, so the teacher believed the page was taken;
//      the code returned and the page simply never appeared.
//   2. IndexedDB refused the spare copy (storage full, a private window). The
//      page still uploads from memory, but the copy that a reload or a closed
//      tab brings back was never kept, and `.catch(() => {})` hid that.
// The camera needs a real browser to drive, so its wiring is pinned by source;
// saveShot's answer is driven against a fake IndexedDB.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(m, m.exports);
  return m.exports;
}

const cam = readFileSync("components/scan-camera.tsx", "utf8");

test("a capture the browser could not encode tells the teacher to take it again", () => {
  assert.doesNotMatch(cam, /if \(!blob\) return;/, "the old silent return");
  assert.match(cam, /if \(!blob\) \{\s*\/\/[\s\S]{0,200}flashShotLost\(\);\s*logAppEvent\("client_error"/);
  assert.match(cam, /\{!starting && shotLost && \(\s*<div className="scan-camera-hint cap" role="alert">\s*That photo didn&rsquo;t save\. Please take it again\./);
});

/** Just enough IndexedDB for saveShot: open succeeds (or not), and the write
 * transaction completes, errors or aborts (a full disk aborts it). */
function fakeIdb(outcome) {
  return {
    open() {
      const req = {};
      setImmediate(() => {
        if (outcome === "open-fails") return req.onerror?.();
        req.result = {
          objectStoreNames: { contains: () => true },
          close() {},
          transaction() {
            const tx = { objectStore: () => ({ put() { if (outcome === "put-throws") throw new Error("DataCloneError"); } }) };
            setImmediate(() => (outcome === "ok" ? tx.oncomplete?.() : outcome === "error" ? tx.onerror?.() : tx.onabort?.()));
            return tx;
          },
        };
        req.onsuccess?.();
      });
      return req;
    },
  };
}

test("saveShot says whether the spare copy was kept, and still never throws", async () => {
  const store = bundle("lib/scan-store.ts");
  const shot = { id: "x", assessmentId: "a", group: 0, seq: 0, blob: new Blob(["x"]) };
  assert.equal(typeof indexedDB, "undefined");
  assert.equal(await store.saveShot(shot), false, "no IndexedDB at all: nothing kept");
  try {
    for (const [outcome, kept] of [["ok", true], ["abort", false], ["error", false], ["open-fails", false], ["put-throws", false]]) {
      globalThis.indexedDB = fakeIdb(outcome);
      assert.equal(await store.saveShot(shot), kept, outcome);
    }
  } finally {
    delete globalThis.indexedDB;
  }
});

test("a spare copy the phone would not keep is said once, and logged", () => {
  assert.doesNotMatch(cam, /saveShot\([^)]*\)\s*\.catch\(\(\) => \{\}\)/, "no saveShot failure is swallowed any more");
  const uses = cam.match(/saveShot\([^;]*\.then\(keptOrWarn\)/g) ?? [];
  assert.equal(uses.length, 2, "both writes of the spare copy: a new page and its sent mark");
  assert.match(cam, /function keptOrWarn\(kept: boolean\) \{\s*if \(!kept\) backupFailed\(\);/);
  assert.match(cam, /function backupFailed\(\) \{\s*if \(backupWarned\.current\) return;\s*backupWarned\.current = true;\s*setNoBackup\(true\);/);
  assert.match(cam, /logAppEvent\("client_error", \{\s*message: "camera: spare copy not saved on the device"/);
  assert.match(cam, /couldn&rsquo;t keep a spare copy of your photos\. Keep this page open until\s*they&rsquo;ve uploaded\./);
});

test("the new notices never sit on top of each other, and the page-limit notice keeps its place", () => {
  assert.match(cam, /\{!starting && !shotLost && !atCap && noBackup && \(/);
  assert.match(cam, /\{!starting && settled && !shotLost && !noBackup && tooBlurry && \(/);
  assert.match(cam, /\{!starting && atCap && \(/, "the cap banner is never hidden by these");
});

test("the notice timers are cleared when the camera closes", () => {
  assert.match(cam, /if \(shotLostTimer\.current\) clearTimeout\(shotLostTimer\.current\);\s*if \(noBackupTimer\.current\) clearTimeout\(noBackupTimer\.current\);/);
});
