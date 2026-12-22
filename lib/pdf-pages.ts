import { contentHash } from "./content-hash";
import { fitWithin } from "./image-prep";

/**
 * A PDF of student work, turned into one picture per page in the browser.
 *
 * A PDF used to be uploaded as one file with no name area, so the class scan
 * saw a whole class set as ONE page of ONE student: three children's papers in
 * a single PDF were graded together and saved as an invented "Student 1"
 * (22 Dec 2026). As page pictures they take the same path as photographs: the
 * name on each page is read, the pages are split into students by it, and the
 * matching screen shows each paper. The page count, and so the credits, are
 * the same: the server counts a PDF by its pages.
 */

export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** Thrown when a PDF holds more pages than there is room for. */
export class TooManyPdfPages extends Error {}

/** Whether a PDF would not open because it asks for a password. */
export const isLockedPdf = (e: unknown) => (e as { name?: string } | null)?.name === "PasswordException";

const QUALITY = 0.92;

/**
 * Which PDF and page a picture came from, carried into the uploaded bytes.
 *
 * Uploads are kept once per identical content, and the scan takes the same
 * upload id to mean the same photograph. Two children's exports often share a
 * page to the pixel -- an unanswered page 2, a blank back -- and as plain
 * pictures those became ONE upload sitting in both children's piles: undoing
 * one removed both rows, and merging two devices moved the page to the other
 * child. The mark makes them two uploads, while the same PDF added again is
 * still the same bytes, so it is not charged twice.
 */
const marks = new WeakMap<File, string>();

/** The JPEG with a comment segment holding `mark`; the picture is unchanged. */
export function withJpegComment(jpeg: Uint8Array<ArrayBuffer>, mark: string): Uint8Array<ArrayBuffer> {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
  const text = new TextEncoder().encode(mark);
  // After the JFIF header, which some readers want first.
  const at = jpeg[2] === 0xff && jpeg[3] === 0xe0 ? 4 + jpeg[4] * 256 + jpeg[5] : 2;
  const out = new Uint8Array(jpeg.length + text.length + 4);
  out.set(jpeg.subarray(0, at));
  out.set([0xff, 0xfe, (text.length + 2) >> 8, (text.length + 2) & 255], at);
  out.set(text, at + 4);
  out.set(jpeg.subarray(at), at + 4 + text.length);
  return out;
}

/** `file`, prepared from the page picture `source`, marked with its PDF page. */
export async function keepPdfMark(file: File, source: File): Promise<File> {
  const mark = marks.get(source);
  if (!mark) return file;
  const bytes = withJpegComment(new Uint8Array(await file.arrayBuffer()), mark);
  return new File([bytes], file.name, { type: file.type });
}

/** A page that drew almost entirely black: a picture that did not decode (a
 * damaged fax or JPEG image). No paper page looks like that. */
function mostlyBlack(canvas: HTMLCanvasElement): boolean {
  const small = document.createElement("canvas");
  small.width = 60;
  small.height = 80;
  const ctx = small.getContext("2d");
  if (!ctx) return false;
  ctx.drawImage(canvas, 0, 0, 60, 80);
  const { data } = ctx.getImageData(0, 0, 60, 80);
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] < 90) dark++;
  return dark > 0.85 * 60 * 80;
}

/**
 * Every page of a PDF as an upright JPEG, in page order. Throws rather than
 * return a page it can tell did not draw: a picture the decoder gave up on, or
 * a page that came out nearly all black. A damaged picture that decodes to
 * plain white cannot be told from the blank back of a sheet, and is kept.
 */
export async function pdfPageImages(file: File, room: number): Promise<File[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const bytes = await file.arrayBuffer();
  const hash = await contentHash(bytes);
  const task = pdfjs.getDocument({
    // A copy: pdf.js hands the buffer to its worker.
    data: new Uint8Array(bytes),
    // The decoders office scanners' PDFs need (JBIG2, JPEG 2000).
    wasmUrl: "/pdfjs/",
  });
  const out: File[] = [];
  try {
    const doc = await task.promise;
    if (doc.numPages > room) throw new TooManyPdfPages();
    const base = file.name.replace(/\.pdf$/i, "");
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const natural = page.getViewport({ scale: 1 });
      // Drawn at the size a photograph is kept at, so handwriting stays legible.
      const scale = 2000 / Math.max(natural.width, natural.height);
      const viewport = page.getViewport({ scale });
      const size = fitWithin(Math.round(viewport.width), Math.round(viewport.height));
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      await page.render({ canvas, viewport, background: "#ffffff" }).promise;
      const ops = await page.getOperatorList();
      ops.fnArray.forEach((fn, i) => {
        if (fn !== pdfjs.OPS.paintImageXObject) return;
        const id = String(ops.argsArray[i][0]);
        const from = id.startsWith("g_") ? page.commonObjs : page.objs;
        if (from.has(id) && !from.get(id)) throw new Error("A picture on page " + n + " could not be drawn.");
      });
      if (mostlyBlack(canvas)) throw new Error("Page " + n + " could not be drawn.");
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", QUALITY));
      canvas.width = canvas.height = 0;
      page.cleanup();
      if (!blob) throw new Error("Page " + n + " could not be drawn.");
      const picture = new File([blob], base + " page " + n + ".jpg", { type: "image/jpeg" });
      marks.set(picture, "pdf " + hash + " page " + n);
      out.push(picture);
    }
  } finally {
    await task.destroy();
  }
  return out;
}
