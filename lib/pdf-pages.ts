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

const QUALITY = 0.92;

/**
 * Every page of a PDF as an upright JPEG, in page order. Throws rather than
 * return a page it could not draw: a scan whose picture did not decode comes
 * out as a blank sheet, and grading that marks every answer blank.
 */
export async function pdfPageImages(file: File, room: number): Promise<File[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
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
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", QUALITY));
      canvas.width = canvas.height = 0;
      page.cleanup();
      if (!blob) throw new Error("Page " + n + " could not be drawn.");
      out.push(new File([blob], base + " page " + n + ".jpg", { type: "image/jpeg" }));
    }
  } finally {
    await task.destroy();
  }
  return out;
}
