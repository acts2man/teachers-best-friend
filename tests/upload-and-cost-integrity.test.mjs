// Who records an upload's page count, and what an AI call is counted as
// costing. The database half (a teacher's login is refused) runs on a rebuilt
// database in scripts/db/isolation-checks.sql, CI job `migrations`.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
function bundle(entry, stubs = {}) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, absWorkingDir: ROOT,
    external: ["pdfjs-dist/legacy/build/pdf.mjs", ...Object.keys(stubs)],
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, (id) => (id in stubs ? stubs[id] : require(id)));
  return m.exports;
}

test("an upload and its page count are written by the server's key, never the teacher's login", async () => {
  const wrote = [];
  const service = {
    storage: { from: (b) => ({
      upload: async (p) => { wrote.push(`file ${b}/${p}`); return { error: null }; },
      remove: async () => ({ error: null }),
    }) },
    from: (table) => ({ insert: (row) => ({ select: async () => { wrote.push({ table, ...row }); return { data: [{ id: row.id }], error: null }; } }) }),
  };
  const refused = () => { throw new Error("the teacher's login was used to write an upload"); };
  const { saveDocument } = bundle("lib/teacher-server.ts", {
    "@/lib/supabase/service": { createServiceClient: () => service },
    "@/lib/supabase/server": { hasSupabaseConfig: () => true, createClient: async () => ({ storage: { from: refused }, from: refused }) },
    "next/headers": { cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() },
  });
  const bytes = new Uint8Array([255, 216, 255, 1]).buffer;
  const saved = await saveDocument("teacher-1", "upload-1", new File([bytes], "p.jpg", { type: "image/jpeg" }), bytes);
  assert.equal(wrote[0], "file teacher-documents/teacher-1/upload-1");
  assert.equal(wrote[1].table, "teacher_uploads");
  assert.equal(wrote[1].owner_id, "teacher-1");
  assert.equal(wrote[1].page_count, 1);
  assert.equal(wrote[1].content_sha256, saved.sha256);
});

const { billedInput } = bundle("lib/analyze-shared.ts");

test("tokens stored in the provider's cache are counted at 1.25, reads and plain input as before", () => {
  // OpenAI's own example: 12,000 in, of which 4,000 read and 7,000 stored.
  assert.deepEqual(
    billedInput({ input_tokens: 12000, input_tokens_details: { cached_tokens: 4000, cache_write_tokens: 7000 } }),
    { fresh: 1000 + 7000 * 1.25, cached: 4000 },
  );
  assert.deepEqual(billedInput({ input_tokens: 1000, input_tokens_details: { cached_tokens: 400 } }), { fresh: 600, cached: 400 });
  assert.deepEqual(billedInput(undefined), { fresh: 0, cached: 0 });
});

test("what is recorded for a scan is the billed input", async () => {
  let sent;
  const { recordScanUsage } = bundle("lib/analyze-server.ts", {
    "@/lib/teacher-server": { HttpError: class extends Error {} },
    "@/lib/supabase/server": { hasSupabaseConfig: () => true },
    "@/lib/supabase/service": { createServiceClient: () => ({}) },
  });
  const svc = { rpc: async (_n, args) => { sent = args; return { error: null }; } };
  await recordScanUsage(svc, "s1", {
    ok: true, model: "gpt-5.6-luna", isLesson: false, errorMessage: "",
    usage: { input_tokens: 10000, output_tokens: 500, input_tokens_details: { cached_tokens: 0, cache_write_tokens: 8000 } },
  });
  assert.equal(sent.p_extract_in, 12000);
  assert.equal(sent.p_extract_out, 500);
  assert.equal(Number.isInteger(sent.p_extract_in), true, "the database column is a whole number");
});
