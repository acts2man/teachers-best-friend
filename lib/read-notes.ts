/**
 * The notes the APP leaves on an answer when a read needs a look. They share
 * `response.misconception` with real observations about a student, so anything
 * that treats that field as what the student got wrong -- the gap a reteach
 * lesson targets -- has to leave these out: "Read as matching the key, but the
 * value differs" says nothing about the student's thinking.
 *
 * Add a note here, never inline, so `studentObservation` keeps recognising it.
 */
export const READ_NOTES = {
  twice: "More than one answer was recognized. Check the original work.",
  missing: "No answer came back for this question. Check the original work.",
  contradictsKey: "Read as matching the key, but the value differs. Check the original work.",
  misread: "Read as matching the key, but the answer written on the page differs. Check the original work.",
  emptyMatch: "Read as matching the key, but no answer was read. Check the original work.",
  writtenBlank: "Read as blank, but something is written. Check the original work.",
  typed: "Compare this entered answer with the teacher key before confirming.",
  compare: "Compare this answer with the teacher key before confirming.",
} as const;

const PAGES_DIFFER = "Two pages of this student were read with different answers (";

/** Two pages of one student disagreed on a question. */
export const pagesDifferNote = (a: string, b: string) => PAGES_DIFFER + a + " / " + b + "). Check both pages.";

const APP_NOTES = new Set<string>(Object.values(READ_NOTES));

/** What was observed about the student's thinking, or "" for the app's own notes. */
export function studentObservation(misconception: string | undefined): string {
  const text = (misconception ?? "").trim();
  return APP_NOTES.has(text) || text.startsWith(PAGES_DIFFER) ? "" : text;
}
