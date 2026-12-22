// The copies of pdf.js's image decoders we serve must be the installed
// version's: a mismatched decoder draws a scanned page as a blank sheet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("public/pdfjs and the worker are the installed pdfjs-dist's own files", () => {
  for (const f of ["jbig2.wasm", "openjpeg.wasm", "qcms_bg.wasm", "jbig2_nowasm_fallback.js", "openjpeg_nowasm_fallback.js"])
    assert.ok(readFileSync("public/pdfjs/" + f).equals(readFileSync("node_modules/pdfjs-dist/wasm/" + f)), f);
  assert.ok(readFileSync("public/pdf.worker.min.mjs").equals(readFileSync("node_modules/pdfjs-dist/build/pdf.worker.min.mjs")));
});

test("a page picture is marked with its PDF, and is still the same JPEG", async () => {
  const { bundle } = await import("./invariants/lib/bundle.mjs");
  const { withJpegComment } = bundle("lib/pdf-pages.ts", { "pdfjs-dist": "tests/fixtures/empty-module.cjs" });
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xdb, 0, 3, 9, 0xff, 0xd9]);
  const a = withJpegComment(jpeg, "pdf aaa page 2");
  assert.deepEqual([...a.slice(0, 8)], [...jpeg.slice(0, 8)], "the JFIF header stays first");
  assert.deepEqual([...a.slice(8, 12)], [0xff, 0xfe, 0, 16]);
  assert.deepEqual([...a.slice(26)], [...jpeg.slice(8)], "nothing else changes");
  assert.notDeepEqual(a, withJpegComment(jpeg, "pdf bbb page 2"), "the same picture from another PDF is another upload");
  assert.deepEqual(a, withJpegComment(jpeg, "pdf aaa page 2"), "the same PDF again is the same upload");
  assert.equal(withJpegComment(Uint8Array.from([1, 2, 3]), "x").length, 3, "not a JPEG: left alone");
});
