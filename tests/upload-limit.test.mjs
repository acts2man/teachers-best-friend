// The app promised 8 MB a file, but the host refuses a request over about
// 4.5 MB with an empty 413, which read as "Upload failed. Please try again."
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build, buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  return m.exports;
}
const { uploadFile } = bundle("lib/upload-client.ts");
const { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } = bundle("lib/upload-limit.ts");
const pdf = (size) => new File([new Uint8Array(size)], "packet.pdf", { type: "application/pdf" });

test("a file the host would refuse is stopped before it is sent, and says why", async () => {
  let sent = 0;
  // What the live host answered to a 5.5 MB PDF: 413 with nothing in it.
  globalThis.fetch = async () => { sent++; return new Response("", { status: 413 }); };
  await assert.rejects(uploadFile(pdf(5.5 * 1024 * 1024)), /packet\.pdf.*5\.5 MB.*up to 4 MB.*Split it/);
  await assert.rejects(uploadFile(pdf(MAX_UPLOAD_BYTES + 1)), /4\.1 MB/);
  const photo = new File([new Uint8Array(5 * 1024 * 1024)], "page.jpg", { type: "image/jpeg" });
  await assert.rejects(uploadFile(photo), /page\.jpg.*Take the photo again/);
  assert.equal(sent, 0);
});

test("a file at the limit is sent", async () => {
  globalThis.fetch = async () => Response.json({ id: "x", name: "packet.pdf", size: 1, mime: "application/pdf", pages: 1 });
  assert.equal((await uploadFile(pdf(MAX_UPLOAD_BYTES))).id, "x");
});

test("the limit fits under the host's, and the screens state the same number", () => {
  assert.ok(MAX_UPLOAD_BYTES + 100_000 < 4.5 * 1024 * 1024);
  assert.ok(readFileSync("components/teacher-planning.tsx", "utf8").includes(`Up to ${MAX_UPLOAD_MB} MB`));
  assert.ok(readFileSync("components/teacher-scan.tsx", "utf8").includes(`${MAX_UPLOAD_MB} MB per file`));
});

test("the server holds the same limit for a request that skipped the app", async () => {
  // The route's own code, with sign-in and storage replaced: nothing here
  // reaches Supabase.
  let stored = 0;
  const server = `export const guardOrigin = () => {}; export const writingTeacherId = async () => "t";
    export const owningTeacherId = writingTeacherId; export const findUploadByHash = async () => null;
    export class HttpError extends Error { constructor(s, m) { super(m); this.status = s; } }
    export const apiError = (e) => Response.json({ error: e.message }, { status: e.status ?? 500 });
    const store = async () => { globalThis.__stored(); return { id: "x", pageCount: 1 }; };
    export const saveDocument = store;`;
  globalThis.__stored = () => stored++;
  const r = await build({
    entryPoints: ["app/api/uploads/route.ts"], bundle: true, platform: "node", format: "cjs", write: false, logLevel: "error",
    plugins: [{ name: "stand-ins", setup(b) {
      b.onResolve({ filter: /^@\/lib\// }, (a) => a.path === "@/lib/upload-limit"
        ? { path: process.cwd() + "/lib/upload-limit.ts" } : { path: a.path, namespace: "stand-in" });
      b.onLoad({ filter: /.*/, namespace: "stand-in" }, () => ({ contents: server }));
    } }],
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  const send = (size) => {
    const form = new FormData();
    const bytes = new Uint8Array(size);
    bytes.set(new TextEncoder().encode("%PDF-1.4"));
    form.set("file", new File([bytes], "packet.pdf", { type: "application/pdf" }));
    return m.exports.POST(new Request("http://x/api/uploads", { method: "POST", body: form }));
  };
  const over = await send(MAX_UPLOAD_BYTES + 1);
  assert.equal(over.status, 413);
  assert.match((await over.json()).error, /packet\.pdf.*up to 4 MB/);
  assert.equal(stored, 0);
  assert.equal((await send(MAX_UPLOAD_BYTES)).status, 200);
  assert.equal(stored, 1);
});
