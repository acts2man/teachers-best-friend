// A background analysis is collected by polling /api/analyze/{id}. Before this,
// one failed poll -- a wifi blip, a phone waking, the host answering with its
// own gateway page -- ended the wait at once, and a class set's grading stopped
// mid-run although the job (already paid for) was still running. A gateway page
// also came back as a plain Error, which no caller retries.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const r = buildSync({ entryPoints: ["lib/analyze-client.ts"], bundle: true, platform: "node", format: "cjs", write: false, alias: { "@": "." } });
const m = { exports: {} };
new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
const { pollScan, AnalyzeError, isRetryableAnalyzeError, POLL_FAILURES_TOLERATED } = m.exports;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const html = (status) => new Response("<html><body>Gateway Timeout</body></html>", { status, headers: { "content-type": "text/html" } });

/** A scripted server: each poll takes the next step; a function step throws. */
function server(steps) {
  const urls = [];
  let i = 0;
  const fetchImpl = async (url) => {
    urls.push(url);
    const step = steps[Math.min(i++, steps.length - 1)];
    if (typeof step === "function") return step();
    return step.clone(); // the scripted reply itself is never read, so it can repeat
  };
  return { fetchImpl, urls, polls: () => i };
}
const fast = { wait: async () => {} };

test("a dropped connection, a gateway page and a 500 between polls do not end the wait", async () => {
  const s = server([
    json(200, { status: "analyzing" }),
    () => { throw new TypeError("Failed to fetch"); },
    html(502),
    json(500, { error: "Couldn't check the analysis. Please try again." }),
    html(504),
    json(200, { status: "analyzing" }),
    json(200, { status: "complete", result: { groups: [1] } }),
  ]);
  const out = await pollScan("scan-1", { ...fast, fetchImpl: s.fetchImpl });
  assert.deepEqual(out, { result: { groups: [1] } });
  assert.equal(s.polls(), 7);
  assert.ok(s.urls.every((u) => u === "/api/analyze/scan-1"));
});

test("the failure count resets after a good poll, so scattered failures never add up", async () => {
  const bad = () => { throw new TypeError("Failed to fetch"); };
  const steps = [];
  for (let k = 0; k < 4; k++) steps.push(...Array(POLL_FAILURES_TOLERATED - 1).fill(bad), json(200, { status: "analyzing" }));
  steps.push(json(200, { status: "complete", result: "ok" }));
  const out = await pollScan("s", { ...fast, fetchImpl: server(steps).fetchImpl });
  assert.equal(out.result, "ok");
});

test("after too many failures in a row the last one is thrown, still retryable so the job can be resumed", async () => {
  const s = server([html(502)]);
  await assert.rejects(pollScan("s", { ...fast, fetchImpl: s.fetchImpl }), (e) => {
    assert.ok(e instanceof AnalyzeError);
    assert.equal(e.reason, 502);
    assert.equal(isRetryableAnalyzeError(e), true);
    return true;
  });
  assert.equal(s.polls(), POLL_FAILURES_TOLERATED);

  const n = server([() => { throw new TypeError("Failed to fetch"); }]);
  await assert.rejects(pollScan("s", { ...fast, fetchImpl: n.fetchImpl }), (e) => e instanceof TypeError && isRetryableAnalyzeError(e));
  assert.equal(n.polls(), POLL_FAILURES_TOLERATED);
});

test("a refusal or a failed job still ends the wait at once", async () => {
  const notFound = server([json(404, { error: "This analysis could not be found." })]);
  await assert.rejects(pollScan("s", { ...fast, fetchImpl: notFound.fetchImpl }), (e) => e.reason === 404 && !isRetryableAnalyzeError(e));
  assert.equal(notFound.polls(), 1);

  const failed = server([json(200, { status: "failed", error: "Cut short." })]);
  await assert.rejects(pollScan("s", { ...fast, fetchImpl: failed.fetchImpl }), (e) => e.reason === "job-failed" && e.message === "Cut short.");
  assert.equal(failed.polls(), 1);
});

test("the 13-minute deadline still stops a job that never finishes, as a non-retryable deadline", async () => {
  let t = 0;
  const s = server([json(200, { status: "analyzing" })]);
  await assert.rejects(
    pollScan("s", { fetchImpl: s.fetchImpl, wait: async (ms) => { t += ms; }, now: () => t }),
    (e) => e.reason === "deadline" && !isRetryableAnalyzeError(e),
  );
  assert.ok(t >= 13 * 60 * 1000);
});

test("POST answered with a gateway page is a retryable AnalyzeError, not a plain Error", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => html(502);
  try {
    const { analyzeRequest } = m.exports;
    await assert.rejects(analyzeRequest({ mode: "name_strip" }), (e) => {
      assert.ok(e instanceof AnalyzeError, "was " + e?.constructor?.name);
      assert.equal(e.reason, 502);
      assert.equal(isRetryableAnalyzeError(e), true);
      assert.match(e.message, /took too long/);
      return true;
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});
