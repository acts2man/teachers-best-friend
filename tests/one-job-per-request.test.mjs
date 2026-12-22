// What counts as the same request, and what a joined one does (D-9).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
function bundle(entry) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false,
    alias: { "server-only": path.join(process.cwd(), "tests/fixtures/empty-module.cjs") },
    external: ["next/*", "@supabase/*", "pdf-lib", "pdfjs-dist/*"],
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}
const { requestKey, joinedScanStarted } = bundle("lib/analyze-server.ts");
const { freeKind } = bundle("lib/page-ledger.ts");

const P = { mode: "class_scan", assessmentId: "a", uploadIds: ["u1"], pageGroups: [[0]], batchIndex: 0 };
const S = { model: "m", effort: "low", maxOutput: 100 };
const C = [{ type: "input_text", text: "prompt" }];

test("only what cannot change the answer is left out of the key", () => {
  const k = requestKey(P, S, C);
  assert.equal(requestKey({ ...P, batchIndex: 3, freshRead: true }, S, C), k);
  for (const [p, s, c] of [
    [{ ...P, pageGroups: [[0], [1]] }, S, C],
    [{ ...P, onlyQuestionIds: ["q"] }, S, C],
    [{ ...P, lessonRun: "r" }, S, C],
    [P, { ...S, model: "other" }, C],
    [P, S, [{ type: "input_text", text: "the key was corrected" }]],
  ]) assert.notEqual(requestKey(p, s, c), k);
});

test("a joined request waits for the first to reach the AI, and gives up if it never does", async () => {
  const svc = (rows) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: rows.length > 1 ? rows.shift() : rows[0] }) }) }) }) });
  const opts = { tries: 3, wait: async () => {} };
  const queued = { status: "queued", provider_response_id: null };
  assert.equal(await joinedScanStarted(svc([queued, { status: "analyzing", provider_response_id: "r" }]), "s", opts), true);
  assert.equal(await joinedScanStarted(svc([queued]), "s", opts), false);
  assert.equal(await joinedScanStarted(svc([{ status: "failed", provider_response_id: null }]), "s", opts), false);
});

test("every request that is not charged is named, except the shared standards list", () => {
  assert.equal(freeKind({ mode: "name_strip" }), "name_strip");
  assert.equal(freeKind({ mode: "key_check" }), "key_check");
  assert.equal(freeKind({ mode: "lesson", lessonPart: "flow" }), "lesson_flow");
  assert.equal(freeKind({ mode: "lesson", lessonPart: "question" }), "lesson_question");
  for (const p of [{ mode: "lesson" }, { mode: "lesson", lessonPart: "full" }, { mode: "class_scan" }, { mode: "catalog" }])
    assert.equal(freeKind(p), null);
  const route = readFileSync("app/api/analyze/route.ts", "utf8");
  assert.match(route, /freeKind: freeKind\(p\)/);
});
