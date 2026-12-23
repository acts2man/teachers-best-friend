/**
 * What a writing test's students were answering: the question and the story
 * (Troy, 22 Dec 2026, GRADE-20). Scored without them, a fluent answer about a
 * different story came back 4, 4 and 3 out of 4.
 *
 * Both live in the test's one `passage` field, the question on its first line,
 * so a writing test needs no new saved field. Other tests' passages are never
 * read this way.
 */
const LABEL = "Question: ";

export type WritingSource = { question: string; story: string };

export function writingSource(passage: string | undefined): WritingSource {
  const text = (passage ?? "").trim();
  if (!text.startsWith(LABEL)) return { question: "", story: text };
  const end = text.indexOf("\n");
  return end < 0
    ? { question: text.slice(LABEL.length).trim(), story: "" }
    : { question: text.slice(LABEL.length, end).trim(), story: text.slice(end).trim() };
}

/** The passage to save. A question of several lines becomes one. */
export function writingPassage({ question, story }: WritingSource): string {
  const q = question.replace(/\s+/g, " ").trim();
  const text = story.trim();
  // A story that itself opens "Question: " keeps an empty question line above it.
  if (!q) return text.startsWith(LABEL) ? LABEL + "\n\n" + text : text;
  return LABEL + q + (text && "\n\n" + text);
}
