// On 22 Dec 2026 the live site was found refusing every PDF: pdf.js looks up its
// parsing half (pdf.worker.mjs) by path when it first runs, and that file was
// not in the deployed bundle. Tests run beside node_modules, where the lookup
// succeeds, so they stayed green. This one bundles the counter and runs it from
// an empty folder in its own process, which is what the server has.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { buildSync } from "esbuild";

function pdf(pages, says = pages) {
  const kids = Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(" ");
  const objs = ["", "<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${kids}] /Count ${says} >>`,
    ...Array.from({ length: pages }, () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>")];
  let out = "%PDF-1.4\n";
  const at = [];
  for (let i = 1; i < objs.length; i++) { at[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + at.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  return out + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

test("a PDF is counted with nothing but the deployed bundle to read from", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "pdf-count-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  buildSync({
    stdin: { contents: 'export { countPages } from "./lib/page-count.ts";', resolveDir: process.cwd() },
    bundle: true, platform: "node", format: "esm", outfile: path.join(dir, "count.mjs"),
    alias: { "server-only": path.join(process.cwd(), "tests/fixtures/empty-module.cjs") },
  });
  writeFileSync(path.join(dir, "four.pdf"), pdf(4), "latin1");
  writeFileSync(path.join(dir, "edited.pdf"), pdf(10, 1), "latin1");
  writeFileSync(path.join(dir, "hidden.pdf"), pdf(10, 1).replace("/Kids [", "/Kids [null 999 0 R "), "latin1");
  const packed = deflateSync(Buffer.alloc(200 * 1024 * 1024, 32)).toString("latin1");
  writeFileSync(path.join(dir, "bomb.pdf"),
    pdf(1) + `900 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${packed.length} >>\nstream\n${packed}\nendstream\nendobj\n`, "latin1");
  writeFileSync(path.join(dir, "run.mjs"), `
    import { readFileSync } from "node:fs";
    import { countPages } from "./count.mjs";
    const b = readFileSync("four.pdf");
    const bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    console.log("PAGES=" + await countPages("application/pdf", bytes));
    console.log("LEFT=" + (bytes.byteLength === b.length));
    for (const name of ["edited", "hidden", "bomb", "four"]) {
      const e = readFileSync(name + ".pdf");
      await countPages("application/pdf", e.buffer.slice(e.byteOffset, e.byteOffset + e.byteLength))
        .then((n) => console.log(name + "=" + n), (err) => console.log(name + "=" + err.status + " " + err.message));
    }
    const f = readFileSync("four.pdf"), x = readFileSync("bomb.pdf");
    const slice = (v) => v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
    console.log("TOGETHER=" + (await Promise.all([f, x, f, f].map((v) => countPages("application/pdf", slice(v)).catch((err) => err.status)))).join());
    console.log("MB=" + Math.round(process.resourceUsage().maxRSS / 1024));
  `);
  // The clock-shifted run sets NODE_OPTIONS to a path in this repo, which the
  // empty folder does not have. A page count does not depend on the date.
  const out = execFileSync(process.execPath, ["run.mjs"], {
    cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NODE_OPTIONS: "" },
  });
  assert.match(out, /PAGES=4/);
  assert.match(out, /LEFT=true/, "counting must not empty the file that is about to be stored");
  // Ten pages that say they are one: charged one credit until 22 Dec 2026.
  assert.match(out, /edited=400 .*says it has 1 page but holds 10/);
  assert.match(out, /hidden=400 .*says it has 1 page but holds 10/, "an entry that is not a page must not hide the rest");
  // 200 KB that unpacks to 200 MB is refused before it is unpacked, and the
  // next file is unaffected.
  assert.match(out, /bomb=400 This PDF couldn’t be read/);
  assert.match(out, /four=4/);
  assert.match(out, /TOGETHER=4,400,4,4/, "files counted at the same moment must not share the limit");
  t.diagnostic(/MB=.*/.exec(out)[0]);
});
