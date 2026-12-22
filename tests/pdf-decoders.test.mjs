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
