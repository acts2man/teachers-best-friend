/**
 * How a 0–4 score reads in a student's history: writing (Troy, 22 Dec 2026:
 * "Match the rubric everywhere") and Standards-Based tests. A 2 of 4 is
 * Approaching on the class card; its evidence is stored as 50%, which the
 * history used to read on the percentage cut-offs as Beginning.
 *
 * Nothing stored changes. A record from such a test is read back as its 0–4
 * score, on the 0–4 cuts (lib/mastery-levels.ts):
 *
 *  - records that are all rubric scores average as 0–4 and show as "2.0 / 4";
 *  - averaged with percentage records, a rubric score counts as the percentage
 *    at the same place in the same level (rubricPercent), so averaging two
 *    Approaching scores cannot come out Beginning.
 */
import { MASTERY_LEVELS, SCORE4_CUTS, masteryPercent, score4Shown } from "./mastery-levels";
import { average4, isSbg } from "./grading-mode";
import type { Assessment, Evidence, Student } from "./teacher-types";

/** What reading a record needs of the tests it came from. */
export type EvidenceTests = readonly Pick<Assessment, "id" | "elaArea" | "rubric" | "responses" | "questions" | "gradingMode">[];

/** A score on a standard. `percent` (unrounded) is what its level and every
 * comparison read; `score4` is set when it rests on rubric scores alone, and is
 * then what the screen shows. */
export type StandardScore = { percent: number; score4: number | null };

/** The level cuts on both scales, as points on a line: 0, 2.0 = 60%, 3.0 = 80%,
 * 3.5 = 90%, 4 = 100%. */
const POINTS: readonly (readonly [number, number])[] = [
  ...SCORE4_CUTS.map((c) => [c.min, MASTERY_LEVELS.find((l) => l.level === c.level)!.min] as const),
  [4, 100],
];

/** The percentage at the same place in the same level as a 0–4 score. Read from
 * the score as shown, so the two always name the same level. 100 is only for a
 * full 4: an average of 3.95 shows as "4.0" but is 99%. */
export function rubricPercent(score4: number): number {
  const s = Math.max(0, Math.min(4, score4Shown(score4)));
  const i = Math.max(1, POINTS.findIndex(([x]) => s <= x));
  const [x0, y0] = POINTS[i - 1], [x1, y1] = POINTS[i];
  const percent = y0 + ((s - x0) / (x1 - x0)) * (y1 - y0);
  return score4 < 4 - 1e-9 ? Math.min(99, percent) : percent;
}

/** A record's 0–4 score (unrounded), or null when it did not come from a writing
 * or a Standards-Based test. Read from the confirmed trait scores or answers,
 * not the stored whole percent, which rounding can carry across a cut (3.45 is
 * stored as 86, which reads 3.4); the stored percent is the fallback when they
 * are not there. */
export function rubricScore4(
  tests: EvidenceTests | undefined,
  studentId: string,
  e: Pick<Evidence, "score" | "standard" | "assessmentId">,
): number | null {
  const a = e.assessmentId ? tests?.find((t) => t.id === e.assessmentId) : undefined;
  if (!a) return null;
  if (a.elaArea !== "writing") {
    if (!isSbg(a)) return null;
    const ids = new Set(a.questions.filter((q) => !q.excluded && q.standard === e.standard).map((q) => q.id));
    const answers = a.responses.filter((r) => r.studentId === studentId && r.verified && ids.has(r.questionId));
    return average4(answers.map((r) => r.match ?? (r.correct ? 100 : 0))) ?? e.score / 25;
  }
  const scores = (a.rubric ?? [])
    .filter((d) => d.standard === e.standard && d.max > 0)
    .flatMap((d) => {
      const r = a.responses.find((x) => x.studentId === studentId && x.questionId === d.id && x.verified);
      return r?.rubricScore === undefined ? [] : [(r.rubricScore / d.max) * 4];
    });
  return scores.length ? scores.reduce((x, y) => x + y, 0) / scores.length : e.score / 25;
}

/** The average of some scores: 0–4 when every one is a rubric score, otherwise
 * a percentage. Null when there are none. */
export function averageScores(scores: readonly (StandardScore | null)[]): StandardScore | null {
  const some = scores.filter((s): s is StandardScore => s !== null);
  if (!some.length) return null;
  const mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
  const fours = some.flatMap((s) => (s.score4 === null ? [] : [s.score4]));
  if (fours.length === some.length) {
    const score4 = mean(fours);
    return { percent: rubricPercent(score4), score4 };
  }
  return { percent: mean(some.map((s) => s.percent)), score4: null };
}

/** A student's latest three records on a standard, oldest first. */
export function latestThree(student: Pick<Student, "evidence">, code: string): Evidence[] {
  return student.evidence
    .filter((x) => x.standard === code)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-3);
}

/** One record's score. */
export function recordScore(tests: EvidenceTests | undefined, studentId: string, e: Evidence): StandardScore {
  const score4 = rubricScore4(tests, studentId, e);
  return score4 === null ? { percent: e.score, score4: null } : { percent: rubricPercent(score4), score4 };
}

/** A student's score on a standard: the average of the three latest records. */
export function standardScore(
  student: Pick<Student, "id" | "evidence">,
  code: string,
  tests: EvidenceTests | undefined,
): StandardScore | null {
  return averageScores(latestThree(student, code).map((e) => recordScore(tests, student.id, e)));
}

/** A score as the screen writes it. */
export function scoreText(s: StandardScore): string {
  return s.score4 !== null ? score4Shown(s.score4).toFixed(1) + " / 4" : masteryPercent(s.percent) + "%";
}
