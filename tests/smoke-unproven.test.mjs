// The live-site check has one line that often cannot tell whether the guard
// works. It used to print PASS and count as a pass. Runs the real script
// against a small local server standing in for the site.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

async function smoke(spoofStatus) {
  const server = createServer((req, res) => {
    const spoofed = String(req.headers["x-forwarded-host"] ?? "").startsWith("smoke-noncanonical--");
    res.writeHead(spoofed ? spoofStatus : 200, { "content-type": "application/json" });
    res.end("{}");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const child = spawn(process.execPath, ["scripts/smoke-live.mjs", `http://127.0.0.1:${server.address().port}`], {
    env: { ...process.env, SMOKE_NONCANONICAL_URL: "" },
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  await new Promise((r) => child.on("close", r));
  server.close();
  const lines = out.split("\n");
  const count = (word) => lines.filter((l) => l.startsWith(word + "  ")).length;
  return {
    line: lines.find((l) => l.includes("spoofed x-forwarded-host")),
    summary: lines.find((l) => l.includes("checks passed")),
    pass: count("PASS"),
    fail: count("FAIL"),
    unproven: count("UNPROVEN"),
  };
}

test("a check that cannot tell is printed as UNPROVEN and is not counted as passed", async () => {
  const r = await smoke(200);
  assert.match(r.line, /^UNPROVEN {2}/);
  assert.equal(r.unproven, 1);
  assert.equal(r.summary, `${r.pass}/${r.pass + r.fail + 1} checks passed, 1 could not tell`);
});

test("when the guard does refuse, the same check is a real pass", async () => {
  const r = await smoke(421);
  assert.match(r.line, /^PASS {2}/);
  assert.equal(r.unproven, 0);
  assert.equal(r.summary, `${r.pass}/${r.pass + r.fail} checks passed`);
});

test("when that request breaks, it is a failure, not a \"could not tell\"", async () => {
  const r = await smoke(500);
  assert.match(r.line, /^FAIL {2}/);
  assert.equal(r.unproven, 0);
});
