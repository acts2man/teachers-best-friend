/**
 * Text for one spreadsheet cell. A name is read off a child's paper, so it can
 * be anything, and a spreadsheet runs a cell that starts with = + - or @ as a
 * formula. A leading apostrophe makes it plain text. Numbers are left alone.
 */
export function plainCell(value: unknown): string {
  const s = String(value ?? "");
  return typeof value !== "number" && /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?%?$/.test(s) ? "'" + s : s;
}
