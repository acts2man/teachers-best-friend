// pdf.js ships no types for its parsing half (used by lib/page-count.ts).
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
