import "server-only";
import { HttpError } from "@/lib/http-error";
import type { PDFArray as PdfArray, PDFDict as PdfDict } from "pdf-lib";
import { contentHash } from "@/lib/content-hash";

export { contentHash };

/**
 * How many pages a teacher is charged for an upload, and what identifies it.
 *
 * Both answers are worked out here, on the server, from the bytes themselves.
 * The browser is never asked: page count is money now, and a number the client
 * sends is a number the client can choose. A ten-page PDF that reported itself
 * as one page would be nine free pages, every time, for anyone who noticed.
 */

/** Charging stops here. A stack this size is a mistake, not a class set. */
export const MAX_PAGES_PER_UPLOAD = 200;

/**
 * Pages in an upload. Images are one page; a PDF is parsed.
 *
 * A PDF that will not parse is rejected rather than guessed at. Guessing has
 * one of two outcomes and both are bad: guess low and the pages are free, guess
 * high and a teacher is billed for pages that were never there. "This file
 * couldn't be read" is a thing a teacher can act on.
 */
export async function countPages(mime: string, bytes: ArrayBuffer): Promise<number> {
  if (mime !== "application/pdf") return 1;
  // The legacy build is the one that runs outside a browser. Outside the try:
  // a reader that will not load is our fault, and must not be reported to the
  // teacher as a bad file.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdf.js does its parsing in a second file that it looks up by path when it
  // first runs. The bundler cannot see that lookup, so the file was never
  // deployed and the live site refused EVERY PDF (found 22 Dec 2026). Importing
  // it here puts it in the bundle; pdf.js checks this global before the path.
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= await import(
    "pdfjs-dist/legacy/build/pdf.worker.mjs"
  );
  let numPages: number;
  try {
    // System fonts are off because nothing here renders anything -- the page
    // count is read from the document catalog and the file is dropped.
    const doc = await pdfjs.getDocument({
      // A copy: pdf.js takes the buffer it is given for itself and leaves the
      // original empty, and the caller still has to store these bytes.
      data: new Uint8Array(bytes.slice(0)),
      useSystemFonts: false,
      // Quiet: pdf.js's own warnings can name things inside the file.
      verbosity: 0,
    }).promise;
    numPages = doc.numPages;
    await doc.cleanup?.();
  } catch (error) {
    // The kind only: a parser message can quote the file.
    console.error("PDF page count failed", error instanceof Error ? error.name : typeof error);
    throw new HttpError(
      400,
      "This PDF couldn’t be read. Try exporting it again, or photograph the pages instead.",
    );
  }
  if (!Number.isInteger(numPages) || numPages < 1)
    throw new HttpError(
      400,
      "This PDF couldn’t be read. Try exporting it again, or photograph the pages instead.",
    );
  // pdf.js believes the number a PDF states about itself. One edited to say
  // "1 page" while holding ten was charged one credit.
  const held = await pagesInTree(bytes);
  if (held !== null && held > numPages) {
    console.error("PDF states fewer pages than it holds", numPages, held);
    throw new HttpError(
      400,
      `This PDF says it has ${numPages} page${numPages === 1 ? "" : "s"} but holds ${held > MAX_PAGES_PER_UPLOAD ? "more" : held}. Print or export it to a new PDF and try again, or photograph the pages instead.`,
    );
  }
  if (numPages > MAX_PAGES_PER_UPLOAD)
    throw new HttpError(
      413,
      `This PDF is ${numPages} pages. Split it into files of ${MAX_PAGES_PER_UPLOAD} pages or fewer.`,
    );
  return numPages;
}

/**
 * The pages a PDF's own page list leads to, counted one by one and ignoring
 * every total it states. Stops just past the limit. Null when the list cannot
 * be followed (an encrypted file, mostly): then pdf.js's number stands.
 */
export function pagesInTree(bytes: ArrayBuffer): Promise<number | null> {
  // One file at a time: the unpacking limit counts for the file being read.
  const walked = previousWalk.then(() => walkPages(bytes));
  previousWalk = walked.catch(() => null);
  return walked;
}
let previousWalk: Promise<unknown> = Promise.resolve();

async function walkPages(bytes: ArrayBuffer): Promise<number | null> {
  const { PDFDocument, PDFName, PDFDict, PDFArray, ParseSpeeds } = await import("pdf-lib");
  await (limiting ??= limitUnpacking());
  unpacked = 0;
  try {
    const doc = await PDFDocument.load(new Uint8Array(bytes.slice(0)), {
      ignoreEncryption: true,
      updateMetadata: false,
      parseSpeed: ParseSpeeds.Fastest,
    });
    // pdf-lib passes over an object it could not unpack, so ask.
    if (unpacked > MAX_UNPACKED) throw new Error("PDF unpacks to too much");
    const { context } = doc;
    let pages = 0;
    let steps = 0;
    const root = context.lookup(doc.catalog.get(PDFName.of("Pages")));
    if (!(root instanceof PDFDict)) return null;
    // One entry per level: whose kids are being read, and how far along.
    const path: { kids: PdfArray; next: number }[] = [];
    const visit = (node: PdfDict) => {
      const kids = context.lookup(node.get(PDFName.of("Kids")));
      if (context.lookup(node.get(PDFName.of("Type"))) === PDFName.of("Page") || kids === undefined) pages++;
      else if (kids instanceof PDFArray) path.push({ kids, next: 0 });
      else return false;
      return true;
    };
    if (!visit(root)) return null;
    while (path.length) {
      // Past the limit, or a list that loops: more than anyone may upload.
      if (pages > MAX_PAGES_PER_UPLOAD || ++steps > 5000) return MAX_PAGES_PER_UPLOAD + 1;
      const level = path[path.length - 1];
      if (level.next >= level.kids.size()) {
        path.pop();
        continue;
      }
      const node = context.lookup(level.kids.get(level.next++));
      // An entry that is not a page is passed over, not a reason to stop: one
      // added to an edited list would otherwise hide the rest.
      if (node instanceof PDFDict) visit(node);
    }
    return pages;
  } catch {
    if (unpacked > MAX_UNPACKED)
      throw new HttpError(
        400,
        "This PDF couldn’t be read. Try exporting it again, or photograph the pages instead.",
      );
    return null;
  }
}

/**
 * pdf-lib unpacks every compressed object list in a file at once, with no
 * limit: a 1 MB file made to unpack to 1 GB took the memory of the whole
 * request. Its decoders all grow their output through one method, so the limit
 * goes there. pdf-lib's version is pinned, and
 * tests/pdf-count-deployed.test.mjs fails if this stops holding.
 */
const MAX_UNPACKED = 16 * 1024 * 1024;
let unpacked = 0;
let limiting: Promise<void> | null = null;
async function limitUnpacking() {
  const { decodePDFRawStream, PDFRawStream, PDFContext } = await import("pdf-lib");
  const dict = PDFContext.create().obj({ Filter: "FlateDecode" });
  // Two bytes: the header zlib always starts with, which is all a decoder reads
  // when it is made.
  const decoder = decodePDFRawStream(PDFRawStream.of(dict, new Uint8Array([0x78, 0x9c])));
  type Growing = { buffer: Uint8Array; ensureBuffer(size: number): Uint8Array };
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(decoder)) as Growing;
  const grow = proto.ensureBuffer;
  if (typeof grow !== "function") throw new Error("pdf-lib's decoders changed");
  proto.ensureBuffer = function (this: Growing, size: number) {
    const held = this.buffer.byteLength;
    if (size > held) {
      // Asked for one byte more, it doubles.
      unpacked += Math.max(size, 2 * held) - held;
      if (unpacked > MAX_UNPACKED) throw new Error("PDF unpacks to too much");
    }
    return grow.call(this, size);
  };
}
