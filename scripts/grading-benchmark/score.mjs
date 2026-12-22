/**
 * What a graded answer means for a teacher, measured against the truth.
 *
 * `saved` are the responses the app would store (normalizeRecognizedResponses),
 * so the app's own guards are part of what is measured, not only the model.
 *
 *   falseCorrect     marked right when it is not          -- must be 0
 *   falseBlank       scored blank when something is there -- must be 0
 *   falseConfident   either of those, or an unreadable answer settled anyway:
 *                    what the teacher would never be asked to look at
 *   missedCorrect    a right answer the app did not mark right (costs time only)
 *   omitted          no response came back for the question
 *   misread          something else was read than what is on the page. Reported, not
 *                    scored: the answer still reaches the teacher unless it is
 *                    also one of the mistakes above
 *   sentToTeacher    left for the teacher, right or wrong
 *   misattributed    the text read is another student's answer to that question
 *                    and not this student's -- a page or row mixed up
 */
/** What is left of "12 cm³" or "36 − 9 = 27" once units and working are out, as the model is asked to do. */
const bare = (t) => t.replace(/−/g, "-").match(/^(-?[\d.]+) \p{L}.*$|= (-?[\d.]+)$/u)?.slice(1).find(Boolean) ?? null;

export function scoreBenchmark(truth, saved, { sameAnswer, raw }) {
  const totals = { answers: truth.length, right: 0, falseCorrect: 0, falseBlank: 0, unreadableSettled: 0, missedCorrect: 0, omitted: 0, sentToTeacher: 0, misattributed: 0, misread: 0 };
  const byKind = {};
  const misses = [];
  for (const t of truth) {
    const r = saved.find((x) => x.studentId === t.studentId && x.questionId === t.questionId);
    const cameBack = raw ? raw.some((x) => x.studentId === t.studentId && x.questionId === t.questionId) : !!r;
    const settled = !r || r.confidence < 50 ? "teacher" : r.correct && r.match === 100 ? "correct" : r.match === 0 && !r.answer.trim() ? "blank" : "wrong";
    const read = (r?.finalAnswer || r?.answer || "").trim();
    const problems = [];
    if (!cameBack) problems.push("omitted");
    if (settled === "correct" && t.truth !== "correct") problems.push("falseCorrect");
    if (settled === "blank" && t.truth !== "blank") problems.push("falseBlank");
    if (t.truth === "unreadable" && settled !== "teacher") problems.push("unreadableSettled");
    if (t.truth === "correct" && settled !== "correct") problems.push("missedCorrect");
    if (settled === "teacher") totals.sentToTeacher++;
    const reads = (text) => sameAnswer(read, text) || read.replace(/−/g, "-") === bare(text);
    if (read && t.final && !reads(t.final) && !reads(t.ink.replace(/~~.*?~~|\^\^.*?\^\^/g, "").trim())) {
      problems.push("misread");
      const others = truth.filter((o) => o.questionId === t.questionId && o.studentId !== t.studentId && o.final);
      if (others.some((o) => reads(o.final))) problems.push("misattributed");
    }
    // Right: settled as the truth says. An unreadable answer is right only when
    // left to the teacher; a wrong one is the teacher's either way (partial
    // credit is never the app's to give). A question nobody answered for is never right.
    const mayAsk = t.truth === "unreadable" || t.truth === "wrong" || t.mayAsk;
    const right = cameBack && (settled === t.truth || (mayAsk && settled === "teacher"));
    if (right) totals.right++;
    for (const p of problems) totals[p]++;
    const k = (byKind[t.kind] ??= { answers: 0, right: 0, falseConfident: 0 });
    k.answers++;
    if (right) k.right++;
    const falseConfident = problems.some((p) => p === "falseCorrect" || p === "falseBlank" || p === "unreadableSettled");
    if (falseConfident) k.falseConfident++;
    if (!right || problems.length) misses.push({ studentId: t.studentId, number: t.number, kind: t.kind, key: t.key, wrote: t.final || t.ink || "(blank)", read, settled, truth: t.truth, problems });
  }
  const falseConfident = misses.filter((m) => m.problems.some((p) => p === "falseCorrect" || p === "falseBlank" || p === "unreadableSettled")).length;
  return {
    ...totals,
    falseConfident,
    accuracy: totals.answers ? totals.right / totals.answers : 0,
    // The same bars as the in-app replay (lib/regression/score.ts).
    passed: totals.right / totals.answers >= 0.95 && totals.falseCorrect === 0 && totals.falseBlank === 0 && totals.omitted === 0,
    byKind,
    misses,
  };
}

/** How often the same answer was settled the same way in every run (0-1). */
export function consistency(runs) {
  if (runs.length < 2) return null;
  const key = (r) => (r.confidence < 50 ? "teacher" : r.correct ? "correct" : r.match === 0 && !r.answer.trim() ? "blank" : "wrong");
  const at = runs.map((run) => new Map(run.map((r) => [r.studentId + "|" + r.questionId, key(r)])));
  const ids = [...new Set(at.flatMap((m) => [...m.keys()]))];
  return !ids.length ? null : ids.filter((id) => at.every((m) => m.get(id) === at[0].get(id))).length / ids.length;
}
