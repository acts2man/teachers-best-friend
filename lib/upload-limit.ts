/**
 * The largest file one upload may hold.
 *
 * The host turns away a request over about 4.5 MB before the app sees it, with
 * an empty 413. The app used to promise 8 MB, so a 5 MB PDF failed with
 * "Upload failed. Please try again." (measured on the live site, 22 Dec 2026:
 * 4.2 MB got through, 5.5 MB did not). Photos are reduced on the device first,
 * so in practice only a scanned PDF meets this.
 */
export const MAX_UPLOAD_MB = 4;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/** What to tell a teacher whose file is over the limit; null when it fits. */
export function tooLargeMessage(file: { size: number; name: string; type: string }): string | null {
  const { size, name, type } = file;
  if (size <= MAX_UPLOAD_BYTES) return null;
  // Rounded up, so a file just over never reads as exactly the limit.
  const mb = (Math.ceil((size / 1024 / 1024) * 10) / 10).toFixed(1);
  const next = type.startsWith("image/")
    ? "Take the photo again, or save it as a smaller JPG."
    : "Split it into smaller PDFs, or photograph the pages instead.";
  // Named, because several files can be picked at once.
  return `“${name || "This file"}” is ${mb} MB, and one file can be up to ${MAX_UPLOAD_MB} MB. ${next}`;
}
