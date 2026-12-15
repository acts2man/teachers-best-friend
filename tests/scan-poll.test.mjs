// A finished scan whose result the 48-hour purge cleared used to be answered
// "analyzing" by GET /api/analyze/[scanId], so a class set resumed after a
// weekend sat on a spinner for the browser's full 13-minute deadline before
// the batch was sent again. These pin what the stored row answers on its own.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const shim = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(shim, shim.exports);
  return shim.exports;
}
const P = bundle("lib/scan-poll.ts");

const NOW = Date.parse("2026-12-14T12:00:00Z");
const hoursAgo = (h) => new Date(NOW - h * 3600_000).toISOString();
const row = (over) => ({ status: "analyzing", result: null, error: null, provider_response_id: "resp_1", completed_at: null, ...over });

test("a complete scan with its result is delivered", () => {
  assert.deepEqual(P.storedScanReply(row({ status: "complete", result: { groups: [] }, completed_at: hoursAgo(1) }), NOW), {
    status: "complete",
    result: { groups: [] },
  });
});

test("a complete scan the purge cleared fails at once and says why", () => {
  const reply = P.storedScanReply(row({ status: "complete", result: null, completed_at: hoursAgo(72) }), NOW);
  assert.equal(reply.status, "failed", "never 'analyzing': that is the 13-minute spinner");
  assert.equal(reply.error, P.RESULT_CLEARED_MESSAGE);
  assert.match(reply.error, /48 hours/);
  assert.match(reply.error, /run it again/i);
});

test("a complete scan with no result and no completion time is treated as cleared", () => {
  const reply = P.storedScanReply(row({ status: "complete", result: null, completed_at: null }), NOW);
  assert.equal(reply.status, "failed");
  assert.equal(reply.error, P.RESULT_CLEARED_MESSAGE);
});

test("a recent complete scan with no result is not blamed on the 48-hour clear", () => {
  const reply = P.storedScanReply(row({ status: "complete", result: null, completed_at: hoursAgo(2) }), NOW);
  assert.equal(reply.status, "failed");
  assert.equal(reply.error, P.RESULT_NOT_STORED_MESSAGE);
  assert.doesNotMatch(reply.error, /48 hours/);
});

test("a failed scan keeps its own message, or a plain default once the purge cleared it", () => {
  assert.deepEqual(P.storedScanReply(row({ status: "failed", error: "Out of scans." }), NOW), { status: "failed", error: "Out of scans." });
  assert.deepEqual(P.storedScanReply(row({ status: "failed", error: null }), NOW), { status: "failed", error: P.DEFAULT_FAILED_MESSAGE });
});

test("a running background job is left for the provider to answer", () => {
  assert.equal(P.storedScanReply(row({ status: "analyzing" }), NOW), null);
});

test("an analyzing row with no provider job yet still answers 'analyzing'", () => {
  assert.deepEqual(P.storedScanReply(row({ status: "analyzing", provider_response_id: null }), NOW), { status: "analyzing" });
});

test("the poll route answers from storedScanReply and reads completed_at", () => {
  const src = readFileSync("app/api/analyze/[scanId]/route.ts", "utf8");
  assert.match(src, /storedScanReply\(scan\)/);
  assert.match(src, /\.select\(\s*"[^"]*\bcompleted_at\b[^"]*"/);
  assert.doesNotMatch(src, /scan\.status === "complete" && scan\.result/, "the old inline check that fell through to 'analyzing'");
});

test("a class-scan resume that fails falls through to sending the batch again", () => {
  // The resumed job's failure must not end the run: the catch around
  // resumeScan in gradePages sends the batch again (free: pages are charged once).
  const src = readFileSync("components/teacher-class-scan.tsx", "utf8");
  assert.match(src, /await resumeScan\(id\)\)\.result[\s\S]{0,120}\} catch \{[\s\S]{0,200}send it again/);
});
