// gradelume.com is the address; the old netlify.app moves people there, but
// never out from under a scan that only that browser's storage holds.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { answeringBase } from "../scripts/production-monitor.mjs";

function bundle(entry) {
  const r = buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, alias: { "@": process.cwd() } });
  const m = { exports: {} };
  new Function("module", "exports", r.outputFiles[0].text)(m, m.exports);
  return m.exports;
}
const H = bundle("lib/canonical-host.ts");
const { hasUnfinishedScanHere } = bundle("lib/unfinished-here.ts");

// The value production is built with, not a copy of it.
const canonical = readFileSync("netlify.toml", "utf8").match(
  /\[context\.production\.environment\]\s+CANONICAL_HOST = "([^"]+)"/,
)?.[1];
const OLD = "teachersbestfriend.netlify.app";
const at = (host, pathname = "/app", search = "") => ({ host, pathname, search, hash: "" });
const prod = { context: "production", canonical };

test("the new domain is the real address and stays put", () => {
  assert.equal(H.canonicalHost(canonical), "gradelume.com");
  for (const host of ["gradelume.com", "www.gradelume.com"]) {
    assert.equal(H.hostRefusal(host, prod), null);
    assert.equal(H.canonicalRedirectTarget(at(host), prod), null);
    assert.equal(H.movedAddressTarget(at(host), prod), null, `${host} must not be bounced`);
  }
});

test("the old address still answers, and its pages know the way to the new one", () => {
  assert.equal(H.hostRefusal(OLD, prod), null);
  assert.equal(H.canonicalRedirectTarget(at(OLD), prod), null);
  assert.equal(H.movedAddressTarget(at(OLD, "/assessments", "?id=1"), prod), "https://gradelume.com/assessments?id=1");
  assert.equal(H.movedAddressTarget(at(OLD, "/reset-password"), prod), null);
  assert.equal(H.movedAddressTarget(at(OLD), { ...prod, context: "deploy-preview" }), null);
});

test("an old deploy's permalink is still refused and sent to the new domain", () => {
  const permalink = `6aa86be8b9484a000816ae63--${OLD}`;
  assert.match(H.hostRefusal(permalink, prod), /https:\/\/gradelume\.com/);
  assert.equal(H.canonicalRedirectTarget(at(permalink), prod), "https://gradelume.com/app");
});

const store = (o) => ({ length: Object.keys(o).length, key: (i) => Object.keys(o)[i], getItem: (k) => o[k] });
const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const held = ({ local = {}, session = {}, shots = 0 }) =>
  hasUnfinishedScanHere({ local: () => store(local), session: () => store(session), shots: async () => shots }, NOW);
const draft = (age) => JSON.stringify({ piles: [[{ id: "u1" }]], savedAt: NOW - age });

test("unfinished scan work keeps a browser on the old address", async () => {
  assert.equal(await held({ local: { "tbf.scan-draft.a": draft(DAY) } }), true);
  assert.equal(await held({ local: { "tbf.scan-draft.a": "[[1]]" } }), true, "a draft with no date");
  assert.equal(await held({ session: { "tbf.scan-lost.a.t": "[]" } }), true);
  assert.equal(await held({ shots: 1 }), true, "camera photos not uploaded");
  assert.equal(await held({ shots: null }), true, "photos that could not be read");
  const refused = { local: () => { throw new Error("denied"); }, session: () => store({}), shots: async () => 0 };
  assert.equal(await hasUnfinishedScanHere(refused, NOW), true);
});

test("nothing unfinished lets it move", async () => {
  assert.equal(await held({}), false);
  assert.equal(await held({ local: { "tbf.device": "x", "tbf.scan-synced.a": "1", "tbf.scan-draft.a": draft(8 * DAY) } }), false);
});

test("the monitor follows the bare domain to www and back, and nowhere else", async () => {
  const answers = (status, location) => async () => new Response(null, { status, headers: location ? { location } : {} });
  const G = "https://gradelume.com";
  assert.equal(await answeringBase(G, answers(200)), G);
  assert.equal(await answeringBase(G, answers(301, "https://www.gradelume.com/api/version")), "https://www.gradelume.com");
  assert.equal(await answeringBase("https://www.gradelume.com", answers(301, `${G}/api/version`)), G);
  assert.equal(await answeringBase(G, answers(301, "https://parked.example/")), G);
  assert.equal(await answeringBase(G, async () => { throw new Error("offline"); }), G);
});
