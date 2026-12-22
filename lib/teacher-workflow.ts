import { average4, gradingModeOf, isSbg, SBG_QUESTION_POINTS, score4OfMatch, score4Text } from "./grading-mode";
import { withFirstWorkDated } from "./school-year";
import { plainCell } from "./csv-safe";
import { isSecondChoice, withoutStandardNote } from "./standard-match";
import { shownErrorType } from "./error-types";
import { averageScores, latestThree, recordScore, rubricScore4, standardScore, type EvidenceTests, type StandardScore } from "./rubric-evidence";
import { masteryLevel4, masteryPercent, type MasteryLevel as MasteryLevelName } from "./mastery-levels";
import type {
  AnswerRegion,
  Assessment,
  Evidence,
  Group,
  Question,
  RubricDimension,
  Student,
  StudentResponse,
  Workspace,
} from "./teacher-types";
import { compareAnswers, partsDiffer, provablyDifferent, wrongUnit } from "./math-answer";
import { READ_NOTES, studentObservation } from "./read-notes";
import { expectedParts, partsAfterKeyEdit, partsInOrder, partsRead, withParts } from "./answer-parts";
import {
  cognitiveReportLines,
  costaBreakdown,
  dokBreakdown,
  responseMatch,
} from "./teacher-metrics";

export function activeQuestions(a: Pick<Assessment, "questions">) {
  return a.questions.filter((q) => !q.excluded);
}

/**
 * Active questions the read left without a standard. When a whole read comes
 * back like this (the model punted on a longer/multi-page test), the student-
 * work step stays locked because preparationGaps needs a standard on every
 * question. The UI uses this to tell the teacher and offer to assign one,
 * rather than leaving a silent 0% and a dead end.
 */
export function questionsMissingStandard(a: Assessment): Question[] {
  return activeQuestions(a).filter((q) => !q.standard);
}

/**
 * Assigns a standard to every active question that has none, leaving questions
 * that already have one untouched. Verification is unchanged: the teacher still
 * confirms each question, so this is a starting point (the standard they already
 * chose as intended), not a silent grade.
 */
export function assignStandardToUntagged(a: Assessment, code: string): Assessment {
  if (!code) return a;
  return {
    ...a,
    questions: a.questions.map((q) =>
      !q.excluded && !q.standard ? { ...q, standard: code, reasoning: withoutStandardNote(q.reasoning) } : q,
    ),
  };
}

/**
 * Assign one standard to every active question in a number range [from, to]
 * inclusive (Ricky: "questions 1-5 are this standard, 6-10 are that one"), then
 * the next range, then confirm the lot. Questions outside the range and excluded
 * questions are untouched. The standard is the teacher's own choice, so its
 * alignment is cleared to 0 -- the speed lane then shows it green as "you chose
 * it", not an AI score for a standard the AI never picked.
 */
export function assignStandardToRange(
  a: Assessment,
  from: number,
  to: number,
  code: string,
): Assessment {
  if (!code) return a;
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  return {
    ...a,
    questions: a.questions.map((q) =>
      !q.excluded && q.number >= lo && q.number <= hi
        ? { ...withoutSecondChoice(q), standard: code, alignment: 0, reasoning: withoutStandardNote(q.reasoning) }
        : q,
    ),
  };
}

export function preparationGaps(a: Assessment) {
  // Writing has no questions and no answer key -- the rubric is the whole setup.
  // It is ready to grade the moment it has a rubric with every trait filled in,
  // which the default always provides, so a fresh writing assessment is ready.
  if (a.rubric) {
    const dims = a.rubric.length;
    const incomplete = a.rubric.filter(
      (d) => !d.name.trim() || !(d.max > 0),
    ).length;
    return {
      questions: dims,
      standards: 0,
      answers: 0,
      targets: 0,
      keyConfirmed: true,
      ready: dims > 0 && incomplete === 0,
    };
  }
  const questions = activeQuestions(a);
  return {
    questions: questions.length,
    standards: questions.filter((q) => !q.verified || !q.standard).length,
    answers: questions.filter((q) => !q.answer.trim()).length,
    targets: a.targetStandards.length,
    keyConfirmed:
      a.answerKeyVerified === true ||
      (a.answerKeyVerified === undefined && a.source === "sample"),
    ready:
      questions.length > 0 &&
      a.targetStandards.length > 0 &&
      (a.answerKeyVerified === true ||
        (a.answerKeyVerified === undefined && a.source === "sample")) &&
      questions.every((q) => q.verified && q.standard && q.answer.trim()),
  };
}

/** The reading confidence an AI match needs to count without a look. */
export const CLEAN_READ = 90;

export function responseFlag(
  response: StudentResponse,
  question?: Question,
): string | null {
  if (!question || question.excluded) return null;
  if (!question.verified || !question.answer.trim())
    return "Check the assignment or answer key";
  // Pulled out in Grade by question: the teacher's to decide, never counted or
  // confirmed in bulk until they do (#126 round 3).
  if (response.gradedAlone && !response.verified) return "Pulled out to grade on its own";
  if (!response.answer.trim()) return "Missing answer";
  if (response.confidence < CLEAN_READ)
    return "Reading or interpretation needs a check";
  if (responseMatch(response) < 100)
    return responseMatch(response) + "% match with the key and standard";
  if (!response.correct) return "Answer differs from the key";
  return null;
}

/**
 * A clean AI match: correct, a full match, read confidently (>=90%), non-blank,
 * on a question whose standard and key are confirmed. It is exactly an answer
 * with nothing left to flag (responseFlag === null) on an active question.
 *
 * Michael: an answer the AI matched to the key should not need a second
 * confirmation to count. Because this is the no-flag case, it can never be a
 * blank (those flag "Missing answer"), an unsure/low-confidence read (those flag
 * a check), or a wrong answer -- and #108 already demotes a "match" whose value
 * differs from the key to correct:false/confidence:0, so a false match never
 * reaches here. So counting these needs no second tap and still never weakens
 * the Unsure group or the never-auto-score-blank rule.
 */
export function isCleanAiMatch(a: Assessment, r: StudentResponse): boolean {
  const q = a.questions.find((x) => x.id === r.questionId);
  return !!q && !q.excluded && responseFlag(r, q) === null;
}

/**
 * Whether an answer counts toward the score and completion right now: the
 * teacher confirmed it, OR it is a clean AI match that needs no confirmation.
 * Opening a clean match to change it (giving it other credit) verifies it at the
 * teacher's chosen credit, which still counts.
 */
export function countsAsGraded(a: Assessment, r: StudentResponse): boolean {
  return r.verified || isCleanAiMatch(a, r);
}

/**
 * The standards "speed lane" (Ricky): a question at 80%+ alignment is strong
 * and shows green; under 80% shows red with its percentage and a small
 * "Strengthen?" link -- but the teacher does not have to open each one. A
 * standard the teacher assigned themselves ("—", no AI score) counts as strong:
 * the teacher chose it.
 */
export const STRONG_ALIGNMENT = 80;
export function alignmentIsStrong(q: Question): boolean {
  // The AI's unchecked second choice is never a strong fit: nobody scored it.
  if (isSecondChoice(q) && !q.verified) return false;
  return !(q.alignment > 0) || q.alignment >= STRONG_ALIGNMENT;
}

/** A question without the second-choice mark. */
function withoutSecondChoice(q: Question): Question {
  const { secondChoice: _mark, ...rest } = q;
  void _mark;
  return rest;
}

/**
 * The teacher confirms a question's standard. Its notes have done their job,
 * and an AI second choice becomes the teacher's own pick. It arrives with no AI
 * score (the AI scored its first choice; settleStandards leaves it 0), so it is
 * shown as "You chose it" and left out of the alignment average like any
 * standard the teacher assigns -- it used to keep a made-up score (60, or 50
 * where the read had none) (#129 round
 * 3). A score the teacher typed in themselves is kept.
 */
export function confirmQuestion(q: Question): Question {
  return { ...withoutSecondChoice(q), verified: true, reasoning: withoutStandardNote(q.reasoning) };
}

/**
 * "Looks good": confirms every question that has a standard in one action,
 * which is what the readiness check asks for. A question with no standard
 * cannot be confirmed -- readiness needs one -- and is left for the teacher.
 */
export function confirmAllQuestions(a: Assessment): { assessment: Assessment; confirmed: number; missingStandard: number; secondChoice: number } {
  let confirmed = 0;
  let missingStandard = 0;
  let secondChoice = 0;
  const questions = a.questions.map((q) => {
    if (q.excluded || q.verified) return q;
    if (!q.standard) {
      missingStandard++;
      return q;
    }
    // The AI's second choice is for the teacher to look at, one by one -- not
    // swept in with the rest (standards review, 13 Oct 2026).
    if (isSecondChoice(q)) {
      secondChoice++;
      return q;
    }
    confirmed++;
    return confirmQuestion(q);
  });
  const allReviewed = questions.every((q) => q.excluded || (q.verified && q.standard));
  return {
    assessment: { ...a, questions, status: allReviewed ? "Ready" : a.status },
    confirmed,
    missingStandard,
    secondChoice,
  };
}

/**
 * What one question is worth.
 *
 * Ricky: some questions are worth more than others, and teachers expect to set
 * that. A question's own `points` wins. Without it the assessment's total (the
 * old single "points possible" number) is split evenly, and without that each
 * question is worth 1 -- so every assessment made before points existed scores
 * exactly as it did.
 */
export function questionPoints(a: Assessment, q: Question): number {
  return roundPoints(exactPoints(a, q));
}

/** A question's worth before rounding to 0.01. Sums use this: ten points over
 * three questions shows as 3.33 each but still totals 10, not 9.99. */
function exactPoints(a: Assessment, q: Question): number {
  // Standards-Based: every question is out of 4, locked. Any points it carried
  // are left as they are, just not read.
  if (gradingModeOf(a) === "sbg") return SBG_QUESTION_POINTS;
  if (typeof q.points === "number" && q.points > 0) return q.points;
  // What is left of the total once questions with their own points are
  // counted, shared by the rest -- so a question added after points were set
  // does not quietly take a share meant for the others.
  const active = activeQuestions(a);
  const own = active.filter((x) => typeof x.points === "number" && x.points > 0);
  const rest = active.length - own.length;
  const left = (a.pointsPossible ?? 0) - own.reduce((sum, x) => sum + (x.points as number), 0);
  if (a.pointsPossible && a.pointsPossible > 0 && rest > 0 && left > 0)
    return left / rest;
  return 1;
}

/** What the whole assessment is worth: the sum of its questions, before each
 * is rounded, so it is exactly the total the teacher set. */
export function totalPoints(a: Assessment): number {
  return roundPoints(activeQuestions(a).reduce((sum, q) => sum + exactPoints(a, q), 0));
}

/** Points to two decimals, so 1/3 + 1/3 + 1/3 shows as 1, not 0.9999. */
export function roundPoints(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * A points total as a teacher typed it (the Edit dialog, the setup screen).
 * Blank is "no total" (undefined). Otherwise it must be above 0 and at most
 * 1,000,000 -- what the database keeps (20261023211236) -- and it is kept to
 * 0.01 like every other points value, so 2.5 stays 2.5. null when it is not a
 * usable total. It was rounded to a whole number, so a 2.5-point test read
 * back as 3.
 */
export function parsePointsTotal(raw: string): number | undefined | null {
  const text = raw.trim();
  if (!text) return undefined;
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) return null;
  const value = roundPoints(n);
  return value > 0 ? value : null;
}

/**
 * The Edit dialog's save: the new title, and the total. A total that differs
 * from what the test is worth now is split evenly across the questions,
 * replacing their own points. An unchanged total -- 2.5 opened and saved as
 * 2.5 -- never touches the questions. (Rounding the total to 3 made every
 * rename of a 2.5-point test look like a new total and wiped the questions'
 * own points.)
 */
export function editAssessmentMeta(a: Assessment, title: string, points: number | undefined): Assessment {
  return points !== undefined && points !== totalPoints(a)
    ? {
        ...a,
        title,
        pointsPossible: points,
        questions: a.questions.map((q) => ({ ...q, points: undefined })),
      }
    : { ...a, title, pointsPossible: points ?? a.pointsPossible };
}

/** "3", "1.5", "0.33" -- no trailing zeros. */
export function pointsText(n: number): string {
  return String(roundPoints(n));
}

/**
 * Stored credit (a whole percent) as points out of `worth`, unrounded. 2 of 3
 * is kept as 67% and used to read back as 2.01 (six of them as 12.06 of 18).
 * When the nearest half point is stored as exactly this percent, that is what
 * the teacher gave. Sums use this; rounding each answer first piled up (half
 * credit on ten 0.25-point questions turned 75% into 76%).
 */
function creditOfWorth(match: number, worth: number): number {
  const earned = (match / 100) * worth;
  if (match <= 0 || match >= 100) return earned;
  // Half of 11.11 is half, not 5.5.
  if (match === 50) return earned;
  const given = Math.round(earned * 2) / 2;
  return Math.round((given / worth) * 100) === match ? given : earned;
}

/** The same, to two decimals: used wherever credit is shown as points. */
export function pointsOf(match: number, worth: number): number {
  return roundPoints(creditOfWorth(match, worth));
}

/** Points earned on one answer: its credit (a percentage of the question)
 * times what the question is worth. 3 of 4 is stored as 75%, so changing a
 * question's worth later keeps the same share of credit. */
export function pointsEarned(a: Assessment, r: StudentResponse): number {
  const q = a.questions.find((x) => x.id === r.questionId);
  if (!q) return 0;
  return pointsOf(responseMatch(r), questionPoints(a, q));
}

/**
 * Sets one question's worth. The first time any question is given its own
 * points, every question gets its current worth written down, so the others do
 * not shift when this one changes; the total becomes the sum.
 */
export function setQuestionPoints(a: Assessment, questionId: string, points: number): Assessment {
  // Locked at 4 on a Standards-Based test.
  if (gradingModeOf(a) === "sbg") return a;
  const value = roundPoints(Math.max(0, Math.min(1000, points)));
  const questions = a.questions.map((q) => ({
    ...q,
    points: q.id === questionId ? value : questionPoints(a, q),
  }));
  const next = { ...a, questions };
  return { ...next, pointsPossible: totalPoints(next) };
}

/** The credit, as a percentage of the question, for `earned` points of it. */
export function creditForPoints(a: Assessment, q: Question, earned: number): number {
  const worth = questionPoints(a, q);
  if (worth <= 0) return 0;
  return Math.max(0, Math.min(100, (earned / worth) * 100));
}

export function studentReview(a: Assessment, studentId: string) {
  const questions = activeQuestions(a);
  const responses = questions.flatMap((q) => {
    const response = a.responses.find(
      (r) => r.studentId === studentId && r.questionId === q.id,
    );
    return response ? [response] : [];
  });
  const pending = responses.filter((r) => !r.verified);
  const flagged = pending.filter((r) =>
    responseFlag(
      r,
      questions.find((q) => q.id === r.questionId),
    ),
  );
  const clear = pending.filter(
    (r) =>
      !responseFlag(
        r,
        questions.find((q) => q.id === r.questionId),
      ),
  );
  const reviewed = responses.filter((r) => r.verified);
  // Answers that count toward the score now: confirmed by the teacher, or a
  // clean AI match that needs no confirmation (Michael). `reviewed` stays the
  // teacher-confirmed set (the depth breakdown reflects what they actually
  // reviewed); `counted` drives the score, completion and the gradebook.
  const counted = responses.filter((r) => countsAsGraded(a, r));
  const missing = questions.filter(
    (q) => !responses.some((r) => r.questionId === q.id),
  );
  const complete =
    questions.length > 0 &&
    missing.length === 0 &&
    counted.length === questions.length;
  // Every answer the teacher has actually CONFIRMED (not just a clean AI match).
  // Deleting a student's scanned pages keys off this, never off the auto-count:
  // a page is released only once the teacher has explicitly signed off on all of
  // that student's answers, so nothing a clean match "counts" is thrown away
  // before they have looked.
  const allConfirmed =
    questions.length > 0 &&
    missing.length === 0 &&
    reviewed.length === questions.length;
  return {
    questions,
    responses,
    pending,
    flagged,
    clear,
    reviewed,
    counted,
    missing,
    complete,
    allConfirmed,
    // Answers that still need the teacher: pending AND not a clean AI match.
    // A clean match counts on its own, so it is not "waiting"; a blank, an
    // unsure read or a wrong answer still is. Not counted as zero in the score
    // -- surfaced so a partial score is never mistaken for a final one.
    needsGrading: pending.filter((r) => !isCleanAiMatch(a, r)).length,
    // Weighted by what each question is worth: points earned over points
    // possible, across the answers that count so far (confirmed or clean match).
    // With every question worth the same this is the plain average it always was.
    score: counted.length ? Math.round((100 * earnedOf(counted)) / possibleOf(counted)) : null,
    pointsEarned: roundPoints(earnedOf(counted)),
    pointsPossible: totalPoints(a),
    // Standards-Based: the average of the 0–4 scores over the same answers,
    // unrounded (shown to one decimal with score4Text). Null in Percentage.
    score4: isSbg(a) ? average4(counted.map(creditOf)) : null,
  };
  function earnedOf(rs: StudentResponse[]) {
    return rs.reduce((sum, r) => {
      const q = questions.find((x) => x.id === r.questionId);
      return sum + (q ? creditOfWorth(responseMatch(r), exactPoints(a, q)) : 0);
    }, 0);
  }
  function possibleOf(rs: StudentResponse[]) {
    const total = rs.reduce((sum, r) => {
      const q = questions.find((x) => x.id === r.questionId);
      return sum + (q ? exactPoints(a, q) : 0);
    }, 0);
    return total > 0 ? total : 1;
  }
}

export function assignmentNextStep(a: Assessment) {
  const prep = preparationGaps(a);
  // Writing has no questions/targets/answer key to chase: once the rubric is in
  // place (it always is), the only step is adding and reviewing student writing.
  if (a.rubric) {
    if (a.responses.some((r) => !r.verified))
      return {
        label: "Review student writing",
        href: "/assessments?id=" + a.id + "&tab=responses",
      };
    return {
      label: "Add student writing",
      href: "/assessments?id=" + a.id + "&tab=responses",
    };
  }
  if (!prep.questions)
    return {
      label: "Add questions",
      href: "/assessments?id=" + a.id + "&tab=questions",
    };
  if (!prep.targets)
    return {
      label: "Choose intended standards",
      href: "/assessments?id=" + a.id + "&tab=coverage",
    };
  if (prep.standards)
    return {
      label: "Review alignment",
      href: "/assessments?id=" + a.id + "&tab=questions",
    };
  if (prep.answers || !prep.keyConfirmed)
    return {
      label: "Confirm answer key",
      href: "/assessments?id=" + a.id + "&tab=key",
    };
  if (a.responses.some((r) => !r.verified))
    return {
      label: "Review student work",
      href: "/assessments?id=" + a.id + "&tab=responses",
    };
  return {
    label: "Add student work",
    href: "/assessments?id=" + a.id + "&tab=responses",
  };
}

export function applyAnswerKey(
  a: Assessment,
  answers: Record<string, string>,
): Assessment {
  const changed = new Set(
    a.questions
      .filter(
        (q) =>
          answers[q.id] !== undefined &&
          answers[q.id].trim() !== q.answer.trim(),
      )
      .map((q) => q.id),
  );
  return {
    ...a,
    answerKeyVerified: changed.size ? false : a.answerKeyVerified,
    questions: a.questions.map((q) => {
      if (answers[q.id] === undefined) return q;
      const answer = answers[q.id].trim();
      // A multi-part question's part count follows its key, so editing the
      // key can never leave it asking for parts the key no longer has (which
      // sent every student on it to Unsure for good).
      return withParts({ ...q, answer }, answer === q.answer.trim() ? q.answerParts : partsAfterKeyEdit(q, answer));
    }),
    responses: a.responses.map((r) =>
      changed.has(r.questionId)
        ? { ...r, verified: false, confidence: 0, match: 0, errorType: "" }
        : r,
    ),
  };
}

/** Question numbers more than one question uses (sections that start again at 1). */
export function repeatedNumbers(questions: Question[]): number[] {
  const numbers = questions.map((q) => q.number);
  return [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))];
}

/**
 * Numbered answers as typed or pasted: "1. 238", "Q2: 15", "3a. 5" and "3b. 7"
 * (one question, two parts). Text on the next line belongs to the answer above.
 */
export function parseAnswerKey(text: string, questions: Question[]): Record<string, string> {
  return placeAnswers(text, questions).answers;
}

/** Numbers several questions share that were typed but not once for each, so
 * their answers were placed nowhere. */
export function unplacedNumbers(text: string, questions: Question[]): number[] {
  return placeAnswers(text, questions).unplaced;
}

function placeAnswers(text: string, questions: Question[]) {
  const lines = text.split(/\r\n?|\n/);
  const labels = lines.map((line) => {
    const m = line.match(/^\s*(?:Q(?:uestion)?\s*)?(\d+)(?:([.):-])|([a-h])[.):](?!m\b))\s*(.*)$/i);
    if (!m) return null;
    // "3.14" and "3-4" can be question 3 without a space, or an answer.
    const tight = !!m[2] && m[2] !== ")" && /^\s*\d+[.:-]\d/.test(line);
    return { number: Number(m[1]), part: (m[3] ?? "").toLowerCase(), rest: m[4], tight };
  });
  const entries: { number: number; part: string; parts: string[] }[] = [];
  const answerOf = (e: { parts: string[] }) => e.parts.map((p) => p.trim()).join("; ");
  const clear = new Set(labels.flatMap((l) => (l && !l.tight ? [l.number] : [])));
  lines.forEach((line, i) => {
    const last = entries[entries.length - 1];
    const l = labels[i];
    const taken = (n: number) => clear.has(n) || entries.some((e) => e.number === n);
    // Among lines written clearly, a tight one is a question unless its number
    // is written elsewhere ("2." then "3.14", with a "3." further down) or the
    // question above still waits for an answer and no question has the number.
    const isLabel =
      !!l &&
      (!l.tight ||
        !clear.size ||
        (!taken(l.number) && (!last || !!answerOf(last) || questions.some((q) => q.number === l.number))));
    // "5g." or "5g. of salt" under question 2 is an amount, not question 5 part
    // g: a new question's lettered parts begin at a.
    const amount = !!l?.part && !!last && l.number !== last.number && l.part !== "a";
    const sameQuestion = !!l?.part && last?.number === l.number && !last.part;
    if (!isLabel || amount || (sameQuestion && answerOf(last))) {
      if (last) last.parts[last.parts.length - 1] += "\n" + line;
    } else if (sameQuestion) {
      // "2." on its own, then "2a. 5".
      last.part = l.part;
      last.parts = [l.rest];
    } else if (l.part && last?.number === l.number && last.part && last.part < l.part) {
      // "2b" after "2a" is the next answer to question 2, not a new question.
      last.part = l.part;
      last.parts.push(l.rest);
    } else entries.push({ number: l.number, part: l.part, parts: [l.rest] });
  });
  const answers: Record<string, string> = {};
  const unplaced: number[] = [];
  for (const number of new Set(entries.map((e) => e.number))) {
    const written = entries.filter((e) => e.number === number);
    const given = written.filter((e) => e.parts.some((p) => p.trim()));
    const asked = questions.filter((q) => q.number === number);
    if (!given.length || !asked.length) continue;
    if (asked.length === 1) {
      answers[asked[0].id] = answerOf(given[given.length - 1]);
      continue;
    }
    // Several questions share this number: matched in order when there is an
    // answer for each ("2a" and "2b" for two question 2s), and left for the
    // teacher otherwise.
    const each = written.length === 1 ? written[0].parts.map((p) => p.trim()) : written.map(answerOf);
    if (each.length === asked.length) asked.forEach((q, i) => each[i] && (answers[q.id] = each[i]));
    else unplaced.push(number);
  }
  return { answers, unplaced };
}

/**
 * What the AI returns per graded question now: the transcribed answer and one
 * verdict. It no longer guesses a partial score or a misconception -- "other"
 * is the answer that goes to the teacher to decide.
 */
export type RecognizedResponse = {
  questionId: string;
  answer: string;
  verdict: "match" | "blank" | "other" | "unsure";
  /** See StudentResponse.finalAnswer / answerRegion / suggestedErrorType. */
  finalAnswer?: string;
  answerRegion?: AnswerRegion | null;
  suggestedErrorType?: string;
};

/**
 * What a read's text says about the answer, whatever the verdict was:
 *   "nothing"    -- no text, a bare answer line, or the word for it ("(blank)")
 *   "unreadable" -- the model could not read it ("?", "[unreadable]")
 *   "answer"     -- something was written
 * The key's own text is always an answer: a punctuation question can have "?"
 * for a key.
 */
function readText(text: string | undefined, key: string): "nothing" | "unreadable" | "answer" {
  const t = (text ?? "").trim().toLowerCase();
  if (!t || /^[_\s;]+$/.test(t)) return "nothing";
  if (t.replace(/\.$/, "") === key.trim().toLowerCase().replace(/\.$/, "")) return "answer";
  const words = t.replace(/^[[(<{]+|[\])>}.]+$/g, "").trim();
  // Every part of a multi-part answer blank is a blank: "(blank); (blank)".
  // Blank or unreadable throughout is no answer either: "(blank); ?".
  if (t.includes(";")) {
    const parts = t.split(";").filter((p) => p.trim()).map((p) => readText(p, ""));
    if (parts.every((p) => p === "nothing")) return "nothing";
    if (!parts.includes("answer")) return "unreadable";
  }
  if (/^(?:(?:left |is )?blank|empty|unanswered|nothing(?: written)?|no (?:answer|response|work)(?: given| written| shown)?|not (?:answered|attempted))$/.test(words))
    return "nothing";
  if (/^[?\s;,]*\?[?\s;,]*$/.test(t) || /^(?:unreadable|illegible|not (?:visible|legible|readable))\b/.test(words)) return "unreadable";
  return "answer";
}

/** The AI copied one answer twice with different digits: "4x + 7" as written,
 * "2x+7" as the final answer. Both must have the same shape, so working, units,
 * a rewritten form ("0.33" for 1/3) or an extra value beside it never count. */
function misreadFinal(written: string, final: string, key: string): boolean {
  const plain = (t: string) =>
    t.trim().replace(/[−–]/g, "-").replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/^[a-z]\s*=\s*/i, "").replace(/^-\s*/, "");
  const shape = (t: string) => plain(t).replace(/\d*\.?\d+/g, "9").replace(/\s+/g, "").toLowerCase();
  // A choice letter: "C" on the page, "B" as the final answer.
  const choices = [written, final, key].map((t) => t.trim().toUpperCase());
  if (choices.every((t) => /^[A-K]$/.test(t))) return choices[0] !== choices[1] && choices[0] !== choices[2];
  return /\d/.test(final) && shape(written) === shape(final) && provablyDifferent(written, final) && provablyDifferent(written, key);
}

/** The same slip in forms misreadFinal leaves alone: a sign ("−x + 3" given as
 * "x+3"), a mixed number ("3/4" as "3 3/4"), or a unit left out of the final
 * answer. The unit has to be the key's own, because "120 minutes" may well be 2
 * hours, and a fraction beside a decimal may be a rounding, so neither counts.
 * One decimal rounded to another ("12.57 cm" given as "12.6") is still held, as
 * misreadFinal already does without the unit. */
function misreadForm(written: string, final: string, key: string): boolean {
  const plain = (t: string) =>
    t.trim().replace(/[−–]/g, "-").replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/^[a-z]\s*=\s*/i, "");
  const NUMBER = /(?:\d+ )?\d+\/\d+|\d*\.\d+|\d+/g;
  const numbers = (t: string) => plain(t).match(NUMBER) ?? [];
  const rest = (t: string) => plain(t).replace(NUMBER, "9").replace(/[\s+-]+/g, "").toLowerCase();
  if (!numbers(final).length || (/\//.test(written) && /\./.test(final)) || (/\./.test(written) && /\//.test(final))) return false;
  if (rest(written) === rest(final)) return provablyDifferent(written, final) && provablyDifferent(written, key);
  if (rest(final) !== "9" || rest(written) !== rest(key)) return false;
  const [w, ...more] = numbers(written);
  return !!w && !more.length && provablyDifferent(w, numbers(final)[0] ?? "") && provablyDifferent(w, numbers(key)[0] ?? "");
}

/** A number on its own: "1.25", "5/4", "1 1/4", "-3". */
const PLAIN_NUMBER = /^[-−]?(?:\d+ \d+\/\d+|\d+\/\d+|\d{1,3}(?:,\d{3})+|\d*\.?\d+)$/;

/**
 * Is this answer a plain number worth exactly what the key is ("1.25" or "1 1/4"
 * for "5/4")? The AI sometimes calls one of these different (accuracy runs, 22 Dec
 * 2026). The form may matter ("in simplest form"), so this never gives credit: it
 * drops the mistake suggested with it and lets the grading screen say so.
 */
export function sameValueAsKey(written: string, final: string, key: string): boolean {
  const [w, f, k] = [written, final, key].map((t) => t.trim());
  return [w, f, k].every((t) => PLAIN_NUMBER.test(t)) && [w, f].every((t) => compareAnswers(t, k) === "same");
}

/**
 * Maps the AI's verdicts onto StudentResponses.
 *
 * The AI decides three things and only three: a clean "match" is full credit
 * (correct, match 100), a "blank" is zero, and everything else is "other" --
 * which carries NO score. Its match is left unset so it shows as unresolved and
 * surfaces in Grade by question for the teacher to decide, rather than the app
 * inventing a partial the AI was told not to guess. A question the AI did not
 * report (or reported twice) is treated as blank and flagged for a look.
 */
export function normalizeRecognizedResponses(
  a: Assessment,
  studentId: string,
  incoming: RecognizedResponse[],
): StudentResponse[] {
  return activeQuestions(a).map((q) => {
    const matches = incoming.filter((r) => r.questionId === q.id);
    const response = matches.length === 1 ? matches[0] : undefined;
    const final = response?.finalAnswer?.trim() || response?.answer || "";
    // Ricky's rule: never marked correct when it is wrong. A "match" whose
    // final answer provably differs from the key by value -- a sign, a missing
    // variable -- is not trusted; it goes to the teacher as unsure. So does one
    // with its parts swapped, or with the wrong unit in what was written.
    const contradictsKey =
      response?.verdict === "match" &&
      ((!!final &&
        (partsInOrder(q) ? partsDiffer(final, q.answer, response.answer ?? "") : provablyDifferent(final, q.answer))) || !!wrongUnit(response.answer, q.answer));
    // The AI copies the answer twice: as written, and on its own. Once it copied
    // "4x + 7" correctly, gave "2x+7" as the final answer and called that a match
    // (accuracy run, 22 Dec 2026). See misreadFinal for what is held to this.
    const written = response?.answer?.trim() ?? "";
    const key = q.answer?.trim() ?? "";
    const misread =
      response?.verdict === "match" &&
      expectedParts(q) <= 1 &&
      (misreadFinal(written, final, key) ||
        misreadForm(written, final, key) ||
        // A choice letter that is not the key's, called a match all the same.
        ([final, key].every((t) => /^[A-K]$/i.test(t)) && final.toUpperCase() !== key.toUpperCase()));
    const sameValue = response?.verdict === "other" && sameValueAsKey(written, final, key);
    // And never marked blank when the page shows work. A question the model
    // left out, reported twice, or was not sure about is UNSURE -- for the
    // teacher, not scored zero. (A model skipping questions in a long batch is
    // what put Michael's students with work in a "blank" group on 8 Oct.)
    // A multi-part question read with a different number of parts than it
    // asks for -- fewer (a "?" is a part not found) or MORE (an extra part
    // would hide a wrong one behind the comparison) -- is for the teacher,
    // whatever the verdict said.
    const partsShort =
      !!response && response.verdict !== "blank" && expectedParts(q) > 1 && partsRead(final) !== expectedParts(q);
    // A "match" that names no answer ("", "?", "[unreadable]") shows nothing that
    // could match, and a "blank" that comes with an answer is not blank. Both
    // are the model contradicting itself: for the teacher, with what it read.
    const texts = [readText(response?.answer, q.answer), readText(response?.finalAnswer, q.answer)];
    const emptyMatch = response?.verdict === "match" && !texts.includes("answer");
    const writtenBlank = response?.verdict === "blank" && texts.some((t) => t !== "nothing");
    const unsure =
      !response || response.verdict === "unsure" || contradictsKey || misread || partsShort || emptyMatch || writtenBlank;
    const isMatch = response?.verdict === "match" && !contradictsKey && !misread && !partsShort && !emptyMatch;
    const isBlank = !unsure && response?.verdict === "blank";
    return {
      id: crypto.randomUUID(),
      studentId,
      questionId: q.id,
      answer: isBlank ? "" : response?.answer || "",
      correct: isMatch,
      // match 100 for a clean match, 0 for a blank, and UNSET for "other" and
      // "unsure" so no score is invented -- responseMatch reads unset as 0 for
      // the running total while groupAnswers still surfaces it for a decision.
      // A blank is scored zero but NOT confirmed: the teacher sees the photo
      // of an empty answer before it counts.
      match: isMatch ? 100 : isBlank ? 0 : undefined,
      misconception:
        matches.length > 1
          ? READ_NOTES.twice
          : matches.length === 0
            ? READ_NOTES.missing
            : emptyMatch
              ? READ_NOTES.emptyMatch
              : writtenBlank
                ? READ_NOTES.writtenBlank
                : contradictsKey
                  ? READ_NOTES.contradictsKey
                  : misread
                    ? READ_NOTES.misread
                    : "",
      // Confidence is binary: 100 when the model read and judged the answer,
      // 0 when the teacher has to look (the Unsure group in Grade by question).
      confidence: unsure ? 0 : 100,
      verified: false,
      ...(!isBlank && response?.finalAnswer?.trim()
        ? { finalAnswer: response.finalAnswer.trim() }
        : {}),
      ...(response?.answerRegion ? { answerRegion: response.answerRegion } : {}),
      ...(!isBlank && !isMatch && !sameValue && response?.suggestedErrorType
        ? { suggestedErrorType: response.suggestedErrorType }
        : {}),
    };
  });
}

/** The AI's suggested rubric scores for one essay: a level and a one-line reason
 * per dimension id. */
export type WritingScore = {
  dimensionId: string;
  score: number;
  reason: string;
};

/** The rubric dimensions of a writing assessment, or [] for any other kind. */
export function rubricDimensions(a: Assessment): RubricDimension[] {
  return a.rubric ?? [];
}

/**
 * Maps the AI's suggested rubric scores onto StudentResponses -- one per rubric
 * dimension, keyed by the dimension id (there are no questions on a writing
 * assessment). Each score is clamped to that dimension's own max; `match` carries
 * the percentage so mastery and the gradebook read it like any other response,
 * while `rubricScore` keeps the raw level the teacher sees. Nothing is verified:
 * these are suggestions the teacher confirms or changes. A dimension the AI did
 * not score comes back unscored (match unset) so the teacher must set it.
 */
export function normalizeWritingScores(
  a: Assessment,
  studentId: string,
  incoming: WritingScore[],
): StudentResponse[] {
  return rubricDimensions(a).map((d) => {
    const got = incoming.find((s) => s.dimensionId === d.id);
    const max = d.max > 0 ? d.max : 4;
    const scored = got ? Math.max(0, Math.min(max, Math.round(got.score))) : undefined;
    return {
      id: crypto.randomUUID(),
      studentId,
      questionId: d.id,
      answer: "",
      correct: scored !== undefined && scored >= max,
      // Percentage for mastery/gradebook; unset when the AI skipped it so it
      // shows as still needing the teacher's score rather than a silent zero.
      match: scored === undefined ? undefined : Math.round((scored / max) * 100),
      rubricScore: scored,
      rubricReason: got?.reason || "",
      misconception: "",
      confidence: got ? 100 : 0,
      verified: false,
    };
  });
}

/** One rubric row for one student: the dimension and the response holding its
 * score (or undefined when the essay has not been scored yet). */
export type WritingRow = {
  dimension: RubricDimension;
  response?: StudentResponse;
};

/** The rubric rows for one student, in rubric order. */
export function writingRows(a: Assessment, studentId: string): WritingRow[] {
  return rubricDimensions(a).map((dimension) => ({
    dimension,
    response: a.responses.find(
      (r) => r.studentId === studentId && r.questionId === dimension.id,
    ),
  }));
}

/** True once this student has a scored response for every rubric dimension. */
export function writingScored(a: Assessment, studentId: string): boolean {
  const rows = writingRows(a, studentId);
  return rows.length > 0 && rows.every((r) => r.response?.rubricScore !== undefined);
}

/**
 * True once this student's writing for THESE pages has been scored and saved:
 * every rubric trait has a suggested score AND every page in `pageUploadIds`
 * is already stored to the student. Writing rows carry no `responses` on the
 * scan group, so the scan session cannot tell a graded essay from an ungraded
 * one by the group alone -- this reads the saved assessment instead. A student
 * who was scored earlier but has a NEW page in this row is not "saved": the
 * new page still needs scoring, so it is not skipped on resume and its pages
 * are not treated as already graded (review G5/B2).
 */
export function writingRowSaved(
  a: Assessment,
  studentId: string,
  pageUploadIds: string[],
): boolean {
  if (!writingScored(a, studentId)) return false;
  const saved = new Set(a.studentUploadIds?.[studentId] ?? []);
  return pageUploadIds.every((id) => saved.has(id));
}

/** Whoever else these pages are saved to, when they are saved to `studentId`:
 * a match corrected after the first save leaves the work with both. All the
 * pages, not some: identical blank pages share one id across a class. */
export function alsoFiledTo(a: Assessment, studentId: string, pageUploadIds: string[]): string[] {
  const all = a.studentUploadIds ?? {};
  const has = (id: string) => pageUploadIds.length > 0 && pageUploadIds.every((page) => all[id]?.includes(page));
  return has(studentId) ? Object.keys(all).filter((id) => id !== studentId && has(id)) : [];
}

/** The student already added for a row still marked "new": the class was saved,
 * and the scan came back (a reload before it was cleared). Adding them again
 * would give one child two places on the roster. */
export function alreadyAdded(
  a: Pick<Assessment, "studentUploadIds">,
  students: Student[],
  name: string,
  pageUploadIds: string[],
): Student | undefined {
  const wanted = (name.trim() || "Unnamed student").toLowerCase();
  return students.find((s) => {
    const saved = a.studentUploadIds?.[s.id] ?? [];
    return (
      pageUploadIds.length > 0 &&
      pageUploadIds.every((id) => saved.includes(id)) &&
      // A second child of one name is numbered when added ("Pat Quinn 2").
      (s.name.toLowerCase() === wanted || (s.name.toLowerCase().startsWith(wanted + " ") && /^\d+$/.test(s.name.slice(wanted.length + 1))))
    );
  });
}

/** True once the teacher has confirmed every rubric dimension for this student. */
export function writingConfirmed(a: Assessment, studentId: string): boolean {
  const rows = writingRows(a, studentId);
  return rows.length > 0 && rows.every((r) => r.response?.verified);
}

/** Swaps in a fresh set of AI-suggested scores for one student. A trait score
 * the teacher already confirmed is KEPT -- the new scores fill only the traits
 * they have not confirmed -- unless the teacher chose "Replace" after being
 * told how many confirmed scores that discards (writingReplaceWarning, G18). */
export function replaceWritingResponses(
  a: Assessment,
  studentId: string,
  incoming: StudentResponse[],
  replaceConfirmed = false,
): Assessment {
  const dimIds = new Set(rubricDimensions(a).map((d) => d.id));
  const mine = (r: StudentResponse) => r.studentId === studentId && dimIds.has(r.questionId);
  const kept = replaceConfirmed ? [] : a.responses.filter((r) => mine(r) && r.verified);
  const keptIds = new Set(kept.map((r) => r.questionId));
  return {
    ...a,
    responses: [
      ...a.responses.filter((r) => !mine(r)),
      ...kept,
      ...incoming.filter((r) => !keptIds.has(r.questionId)),
    ],
  };
}

/**
 * Fold one student's scanned pages (and, when it scored, its suggested trait
 * scores) into a workspace, for the writing class-set save loop.
 *
 * The workspace passed in is always the LATEST the server has acknowledged, so
 * this must preserve everything already there and only ADD:
 *   - the student's pages and rubric responses on the assessment.
 * (Students this run created are added once, up front, by
 * withCreatedWritingStudents -- never re-added here, so a deletion sticks.)
 * It builds the saved student list from `ws.students` -- never from a roster
 * captured when the loop started -- so a rename, a note, confirmed-grade
 * evidence, or a deletion made elsewhere mid-run is kept, not reverted (the
 * round-4 review bug). It does not touch the rubric, so a rubric edited
 * mid-run survives too. reconcileEvidence runs on the folded assessment,
 * exactly as the one-student writing path does.
 *
 * Exported so the component and its test exercise the SAME code, not a copy.
 */
export function foldWritingStudent(
  ws: Workspace,
  assessmentId: string,
  row: { studentId: string; pageUploadIds: string[] },
  responses: StudentResponse[],
  created: Student[],
  reconcile: (students: Student[], a: Assessment) => Student[],
  replaceConfirmed = false,
): Workspace {
  const current = ws.assessments.find((x) => x.id === assessmentId);
  if (!current) return ws;
  let folded: Assessment = {
    ...current,
    uploadIds: [...new Set([...current.uploadIds, ...row.pageUploadIds])],
    studentUploadIds: {
      ...current.studentUploadIds,
      [row.studentId]: [...new Set([...(current.studentUploadIds?.[row.studentId] || []), ...row.pageUploadIds])],
    },
  };
  if (responses.length) folded = replaceWritingResponses(folded, row.studentId, responses, replaceConfirmed);
  // The first scored student sets the day it was given, like a test's class set.
  folded = withFirstWorkDated(current, folded);
  // The roster is taken from `ws.students` ONLY. This run's created students
  // were already saved by withCreatedWritingStudents before any scoring call
  // (the loop stops if that save fails), so they are in `ws.students` unless
  // someone deleted them since -- and a deletion must stick, so they are NOT
  // added back here (review of #218, round 5: a created student deleted
  // mid-run came back). `created` is kept in the signature for callers.
  void created;
  const students = ws.students;
  return {
    ...ws,
    students: reconcile(students, folded),
    assessments: ws.assessments.map((x) => (x.id === assessmentId ? folded : x)),
  };
}

/** Add this run's newly created students to a workspace (used before scoring,
 * so a new student exists in the SAVED workspace before its scoring call),
 * keeping every student already there. */
export function withCreatedWritingStudents(
  ws: Workspace,
  assessmentId: string,
  created: Student[],
  reconcile: (students: Student[], a: Assessment) => Student[],
): Workspace {
  const have = new Set(ws.students.map((s) => s.id));
  const students = [...ws.students, ...created.filter((s) => !have.has(s.id))];
  const a = ws.assessments.find((x) => x.id === assessmentId);
  return { ...ws, students: a ? reconcile(students, a) : students };
}

/** The "Replace writing" question's wording (G18): how many confirmed trait
 * scores a new scoring of this student's writing would discard. */
export function writingReplaceWarning(risk: ReturnType<typeof confirmedGradesAtRisk>) {
  const n = risk.answers;
  const scores = n + " trait " + (n === 1 ? "score" : "scores");
  return {
    title: "Replace " + n + " confirmed trait " + (n === 1 ? "score" : "scores") + "?",
    body:
      "You already confirmed " +
      scores +
      " for this student. New writing can replace " +
      (n === 1 ? "it" : "them") +
      " with fresh suggested scores, unconfirmed, for you to check again — or keep your confirmed " +
      (n === 1 ? "score" : "scores") +
      " and use the new writing only for traits you have not confirmed.",
    keep: "Keep my confirmed scores",
    replace: "Replace with new scores",
    cancel: "Cancel",
  };
}

/** Sets one dimension's level for one student and confirms that row. The level
 * is clamped to the dimension's max; `match` carries the percentage so mastery
 * and the gradebook read it like any other response. */
export function setWritingScore(
  a: Assessment,
  studentId: string,
  dimensionId: string,
  score: number,
): Assessment {
  const dimension = rubricDimensions(a).find((d) => d.id === dimensionId);
  if (!dimension) return a;
  const max = dimension.max > 0 ? dimension.max : 4;
  const level = Math.max(0, Math.min(max, Math.round(score)));
  return {
    ...a,
    responses: a.responses.map((r) =>
      r.studentId === studentId && r.questionId === dimensionId
        ? {
            ...r,
            rubricScore: level,
            match: Math.round((level / max) * 100),
            correct: level >= max,
            verified: true,
          }
        : r,
    ),
  };
}

/**
 * Saves an edited rubric. A trait whose top score changed no longer means what
 * it did -- a confirmed 4 of 4 is not 4 of 6 -- so its scores keep their level,
 * get their percentage worked out again, and go back to the teacher to confirm,
 * the way answers do when the key changes (applyAnswerKey). A level above the
 * new top score is cleared rather than guessed. Nothing else is touched.
 *
 * Counted for the teacher to be told before saving (R6): `reopened` confirmed
 * scores to confirm again, and `removed` confirmed scores that are lost -- above
 * the new top score, or on a trait the new rubric no longer has (reading a
 * rubric from a photo replaces every trait).
 */
export function applyRubricEdit(
  a: Assessment,
  rubric: RubricDimension[],
): { assessment: Assessment; reopened: number; removed: number } {
  const before = new Map(rubricDimensions(a).map((d) => [d.id, d.max]));
  const changed = new Map(rubric.filter((d) => before.has(d.id) && before.get(d.id) !== d.max).map((d) => [d.id, d.max]));
  const kept = new Set(rubric.map((d) => d.id));
  let reopened = 0;
  let removed = a.responses.filter(
    (r) => r.verified && r.rubricScore !== undefined && before.has(r.questionId) && !kept.has(r.questionId),
  ).length;
  const responses = a.responses.map((r) => {
    const max = changed.get(r.questionId);
    if (max === undefined || r.rubricScore === undefined) return r;
    const fits = r.rubricScore <= max;
    if (r.verified && fits) reopened++;
    if (r.verified && !fits) removed++;
    return {
      ...r,
      rubricScore: fits ? r.rubricScore : undefined,
      match: fits ? Math.round((r.rubricScore / max) * 100) : undefined,
      correct: fits && r.rubricScore === max,
      verified: false,
    };
  });
  return { assessment: { ...a, rubric, responses }, reopened, removed };
}

/** Confirms every scored dimension for one student at its current level, so the
 * teacher can accept the AI's suggestions in one step. A dimension the AI left
 * unscored is skipped -- it still needs a level. */
export function confirmWritingScores(a: Assessment, studentId: string): Assessment {
  const dimIds = new Set(rubricDimensions(a).map((d) => d.id));
  return {
    ...a,
    responses: a.responses.map((r) =>
      r.studentId === studentId &&
      dimIds.has(r.questionId) &&
      r.rubricScore !== undefined
        ? { ...r, verified: true }
        : r,
    ),
  };
}

/**
 * Layers a fresh pass of recognized responses over what this student already
 * had, keeping the earlier answer wherever the new pass found nothing.
 *
 * A teacher who photographs page 2 after page 1 sends a request that can only
 * see page 2, so it truthfully reports every question that lives on page 1 as
 * not visible. Replacing outright threw page 1's answers away and showed the
 * teacher half a blank test. Keeping the earlier answer where the new pass is
 * empty joins the pages instead. Re-scanning the same page still overwrites
 * it, because that pass does find those questions.
 */
export function mergeStudentResponses(
  existing: StudentResponse[],
  incoming: StudentResponse[],
  /** Let the new read replace answers the teacher already CONFIRMED. Off by
   * default: a re-scan used to overwrite a teacher's decision with an
   * unconfirmed AI read, with no warning (G5). The screens ask first
   * (rescanWarning) and pass true only when the teacher chose "Replace". */
  replaceConfirmed = false,
): StudentResponse[] {
  const before = new Map(existing.map((r) => [r.questionId, r]));
  const merged = incoming.map((r) => {
    const prior = before.get(r.questionId);
    if (prior?.verified && !replaceConfirmed) return prior;
    return !r.answer.trim() && prior?.answer.trim() ? prior : r;
  });
  if (replaceConfirmed) return merged;
  // Kept means kept: a confirmed grade on a question the new read does not
  // cover (an excluded question, a rubric trait) is not dropped either.
  const covered = new Set(incoming.map((r) => r.questionId));
  return [...merged, ...existing.filter((r) => r.verified && !covered.has(r.questionId))];
}

/**
 * The confirmed grades a re-scan of these students could replace on this
 * assessment: the teacher's own decisions (verified), on questions or rubric
 * traits that still exist. Asked about before anything is replaced (G5).
 */
export function confirmedGradesAtRisk(a: Assessment | undefined, studentIds: string[]) {
  const who = new Set(studentIds);
  const ids = new Set([...(a?.questions ?? []).map((q) => q.id), ...(a ? rubricDimensions(a).map((d) => d.id) : [])]);
  const at = (a?.responses ?? []).filter((r) => r.verified && who.has(r.studentId) && ids.has(r.questionId));
  return { answers: at.length, students: new Set(at.map((r) => r.studentId)).size };
}

/** The re-scan question's wording, in one place for both scan screens. */
export function rescanWarning(risk: ReturnType<typeof confirmedGradesAtRisk>) {
  const plural = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
  return {
    title: "Replace " + plural(risk.answers, "grade", "grades") + " you already confirmed?",
    body:
      "You already confirmed " +
      plural(risk.answers, "grade", "grades") +
      (risk.students > 1 ? " for " + plural(risk.students, "student", "students") : " for this student") +
      ". The new scan can replace " +
      (risk.answers === 1 ? "it" : "them") +
      " with what it reads now -- unconfirmed, for you to check again; a confirmed grade on a question it does not read is removed -- or keep your confirmed " +
      (risk.answers === 1 ? "grade" : "grades") +
      " and use the new scan only for answers you have not confirmed.",
    keep: "Keep my confirmed grades",
    replace: "Replace with the new scan",
    cancel: "Cancel",
  };
}

/**
 * Points earned for a whole-test percentage, out of what the assessment is
 * worth. Rounded to the nearest whole point, halves up (Math.round): a grade
 * book counts whole points, and the percentage shown beside it stays the exact
 * figure. Returns null when there is no score or no points total set.
 */
export function pointsForScore(
  score: number | null,
  pointsPossible?: number,
): number | null {
  if (score === null || !pointsPossible || pointsPossible <= 0) return null;
  return Math.round((score / 100) * pointsPossible);
}

/**
 * A whole-test score for display: "90%", or "90% · 18/20" when the assessment
 * has a points total. "—" when there is no score yet.
 */
export function scoreLabel(
  score: number | null,
  pointsPossible?: number,
): string {
  if (score === null) return "—";
  const pts = pointsForScore(score, pointsPossible);
  return pts === null ? `${score}%` : `${score}% · ${pts}/${pointsPossible}`;
}

/** DOK and Costa breakdowns for one student's reviewed answers, or "" if none. */
function studentCognitiveSection(a: Assessment, reviewed: StudentResponse[]): string {
  const dok = dokBreakdown(a.questions, reviewed);
  const costa = costaBreakdown(a.questions, reviewed);
  if (!dok.length && !costa.length) return "";
  let out = "\n\nCOGNITIVE DEMAND";
  if (dok.length) out += "\nBy Webb DOK\n" + cognitiveReportLines(dok);
  if (costa.length) out += "\nBy Costa's level\n" + cognitiveReportLines(costa);
  return out;
}

/** The error types tagged on one student's reviewed answers, most common
 * first -- only tags on the test's current list (shownErrorType). */
function studentErrorSection(a: Assessment, reviewed: StudentResponse[]): string {
  const counts = new Map<string, number>();
  for (const r of reviewed) {
    const errorType = shownErrorType(a, r.errorType);
    if (!errorType) continue;
    counts.set(errorType, (counts.get(errorType) || 0) + 1);
  }
  if (!counts.size) return "";
  return (
    "\n\nMOST COMMON ERROR TYPES\n" +
    [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([errorType, count]) => errorType + " (" + count + ")")
      .join("\n")
  );
}

/**
 * What a student's score may be called. A clean match with the key counts
 * without a tap (Michael), so a score can be complete before the teacher has
 * confirmed anything: it is only "Confirmed" once every answer is.
 */
export function reviewScoreLabel(
  summary: Pick<ReturnType<typeof studentReview>, "complete" | "allConfirmed" | "reviewed" | "questions">,
): string {
  if (summary.allConfirmed) return "Confirmed assignment score";
  if (summary.complete)
    return (
      "Every answer graded · " +
      (summary.questions.length - summary.reviewed.length) +
      " matched your key and not confirmed by you"
    );
  return "Provisional · graded answers only";
}

export function studentReport(a: Assessment, student: Student) {
  const summary = studentReview(a, student.id);
  const codes = [
    ...new Set(summary.questions.map((q) => q.standard).filter(Boolean)),
  ];
  return (
    a.title +
    "\nStudent: " +
    student.name +
    "\nGrade " +
    a.grade +
    " · " +
    a.subject +
    " · " +
    a.framework +
    "\nReview: " +
    summary.reviewed.length +
    " of " +
    summary.questions.length +
    " answers confirmed" +
    "\n" +
    reviewScoreLabel(summary) +
    ": " +
    (summary.score === null
      ? "Not yet available"
      : summary.score4 !== null
      ? score4Text(summary.score4) +
        " out of 4" +
        (summary.complete ? " · " + masteryLevel4(summary.score4).level : "")
      : summary.score +
        "% · " +
        pointsText(summary.pointsEarned) +
        "/" +
        pointsText(summary.pointsPossible) +
        " points") +
    "\n\nSTANDARDS EVIDENCE\n" +
    codes
      .map((code) => {
        const qs = summary.questions.filter((q) => q.standard === code);
        const rs = summary.reviewed.filter((r) =>
          qs.some((q) => q.id === r.questionId),
        );
        const match = rs.length
          ? masteryPercent(
              rs.reduce((sum, response) => sum + responseMatch(response), 0) /
                rs.length,
            )
          : null;
        // Standards-Based: the mean of the 0–4 scores, as on screen.
        const mean4 = isSbg(a) ? average4(rs.map(responseMatch)) : null;
        return `${code}: ${match === null ? "no reviewed match" : mean4 !== null ? score4Text(mean4) + " out of 4 average" : match + "% average answer match"}; ${rs.filter((r) => r.correct).length} fully correct of ${rs.length} reviewed; ${qs.length} questions assigned.`;
      })
      .join("\n") +
    studentCognitiveSection(a, summary.reviewed) +
    studentErrorSection(a, summary.reviewed) +
    "\n\nQUESTION REVIEW\n" +
    summary.questions
      .map((q) => {
        const r = summary.responses.find((r) => r.questionId === q.id);
        return (
          "Q" +
          q.number +
          " · " +
          q.standard +
          "\n" +
          q.text +
          "\nExpected: " +
          q.answer +
          "\nStudent answer: " +
          (r?.answer || "Not recorded") +
          "\nStatus: " +
          (!r?.verified
            ? "Pending teacher review"
            : r.correct
              ? "Correct"
              : "Needs support") +
          (studentObservation(r?.misconception) ? "\nObservation: " + studentObservation(r?.misconception) : "")
        );
      })
      .join("\n\n") +
    "\n\nThis report describes this assignment. One assignment does not establish long-term mastery."
  );
}

/** One cluster of students who answered a question the same way. */
/** The key of a question's Unsure group. */
export const UNSURE_KEY = "\u0000unsure";
/** Appended to the group key of reads made at 50-89% confidence. */
const SHAKY_SUFFIX = "\u0000check";
const ALONE_PREFIX = "\u0000alone:";
const WRITTEN_PREFIX = "\u0000written:";

export type AnswerGroup = {
  key: string;
  /** The answers the model was not sure about, or skipped, for this question:
   * one group, whatever each student wrote, graded student by student. */
  unsure?: boolean;
  /** Reads of this answer the model was only fairly sure of (50-89%): kept
   * apart from confident reads of the same answer, and always a decision. */
  lowConfidence?: boolean;
  /** One student the teacher pulled out to grade on their own (gradedAlone):
   * always a group of one, showing what that student wrote. */
  alone?: boolean;
  answer: string;
  responseIds: string[];
  studentIds: string[];
  /** True when every response here already matches the key outright. */
  correct: boolean;
  match: number;
  /** True when the teacher has confirmed every response here (at any score). */
  verified: boolean;
  needsDecision: boolean;
  /** The error type the teacher tagged this group with, or "" when untagged or
   * when the responses here disagree (which normal use never produces, since a
   * tag is applied to the whole group at once). */
  errorType: string;
  /** The error type the grading pass suggested most often in this group, or
   * "" -- offered to the teacher to approve or change, never applied alone. */
  suggestedErrorType: string;
  /** How the students actually wrote it, up to three different ways, so the
   * teacher sees "11,163 people" and "5,753 + 2,250 + 3,160 = 11,163" behind
   * a group labelled 11163. */
  written: string[];
};

/**
 * One question at a glance, before opening its groups (Ricky's flow): how many
 * answers are right, how many are blank or got no credit, how many got part
 * credit, and how many still need the teacher. Counted in students.
 */
export type QuestionSummary = {
  correct: number;
  noCredit: number;
  partial: number;
  needReview: number;
  /** Answer groups still waiting on a decision. */
  groupsToReview: number;
  /** Of those needing review, how many the model was unsure about. */
  unsure: number;
};

export function questionSummary(a: Assessment, questionId: string): QuestionSummary {
  const groups = groupAnswers(a, questionId);
  const summary: QuestionSummary = { correct: 0, noCredit: 0, partial: 0, needReview: 0, groupsToReview: 0, unsure: 0 };
  for (const g of groups) {
    if (g.unsure) summary.unsure += g.responseIds.length;
    if (g.needsDecision) {
      summary.needReview += g.responseIds.length;
      summary.groupsToReview++;
      continue;
    }
    const m = Math.round(g.match);
    if (!g.answer.trim() || m <= 0) summary.noCredit += g.responseIds.length;
    else if (m >= 100) summary.correct += g.responseIds.length;
    else summary.partial += g.responseIds.length;
  }
  return summary;
}

/** The short label for a credit score, matching the Grade-by-question buttons. */
export function creditLabel(match: number): string {
  const level = CREDIT_LEVELS.find((l) => l.value === match);
  return level ? level.label : `${match}%`;
}

/**
 * Compares two written answers the way a teacher scanning a pile does: case,
 * surrounding space, trailing punctuation and the difference between "65%" and
 * "65 %" are not different answers. Deliberately conservative -- it will split
 * two answers a teacher would have merged rather than merge two they would have
 * kept apart, because a wrong merge assigns a grade nobody looked at.
 */
export function answerKey(answer: string) {
  return answer
    .toLowerCase()
    .replace(/[\s,]+/g, "")
    .replace(/[.;:!]+$/, "")
    .trim();
}

/** How a wrong-unit group reads: "12 m³". Several parts show what was written. */
const unitLabel = (final: string, unit: string, written: string) =>
  unit.includes(";") || final.includes(";") ? written : /[a-z°$%¢]/i.test(final) ? final : final + " " + unit.replace("^2", "²").replace("^3", "³");

/**
 * Every distinct answer given to one question, with the students who gave it.
 *
 * This is what makes grading a class set by question rather than by student
 * worth doing: thirty-six papers hold far fewer than thirty-six different
 * answers, and the ones that repeat need deciding once, not once per child. It
 * costs nothing extra -- every answer here was already read during grading, so
 * this is sorting work we have already paid for, not a second look.
 *
 * Groups are ordered largest first, so the decision that clears the most papers
 * is the one on top. `needsDecision` marks the ones worth a teacher's attention:
 * a blank scores zero and an outright match scores full credit on their own.
 */
export function groupAnswers(
  a: Assessment,
  questionId: string,
): AnswerGroup[] {
  const question = a.questions.find((q) => q.id === questionId);
  const groups = new Map<string, AnswerGroup>();
  // Within a group, students are listed in the order their papers were
  // scanned, which is the order of the pile on the teacher's desk.
  const at = new Map((a.studentOrder ?? []).map((id, i) => [id, i]));
  const rank = (id: string) => at.get(id) ?? Number.MAX_SAFE_INTEGER;
  const inOrder = a.responses
    .filter((r) => r.questionId === questionId)
    .map((r, i) => ({ r, i }))
    .sort((x, y) => rank(x.r.studentId) - rank(y.r.studentId) || x.i - y.i)
    .map(({ r }) => r);
  const suggestions = new Map<string, Map<string, number>>();
  for (const r of inOrder) {
    // Grouped on the final answer the grading pass normalized ("11163"), not
    // the whole written text, so students who reached the same answer by
    // writing it differently are one decision. Answers graded before the final
    // answer existed fall back to their written text, as before.
    const final = r.finalAnswer?.trim() || r.answer;
    // Pulled out by the teacher: its own group for good, keyed to the answer
    // itself so no credit it is given can fold it back into another (#126
    // round 3: given the same credit, it merged back and "Change" on the
    // group regraded it too).
    if (r.gradedAlone) {
      groups.set(ALONE_PREFIX + r.id, {
        key: ALONE_PREFIX + r.id,
        alone: true,
        // What THIS student wrote, not the group's normalized answer.
        answer: r.answer.trim() || final.trim(),
        responseIds: [r.id],
        studentIds: [r.studentId],
        correct: r.correct,
        verified: r.verified,
        match: responseMatch(r),
        needsDecision: false,
        errorType: r.errorType || "",
        suggestedErrorType: r.suggestedErrorType || "",
        written: r.answer.trim() ? [r.answer.trim()] : [],
      });
      continue;
    }
    // A blank is an answer with nothing read at all. Text that normalizes to
    // nothing (a lone "." or ",") is still something the student wrote, and
    // must never land in the "(blank)" group (Ricky's question 8).
    const normalized = answerKey(final);
    const written = (r.answer.trim() || final.trim()).toLowerCase();
    // "12 m³" and "12 cm³" both read as "12": the wrong unit is its own answer,
    // or full credit for the group would cover it.
    const offUnit = normalized && question ? wrongUnit(r.answer, question.answer) : "";
    const answerPart = offUnit
      ? WRITTEN_PREFIX + normalized + " " + offUnit
      : normalized || (written ? WRITTEN_PREFIX + written : "");
    // Not yet decided and the model was unsure (or skipped it): one Unsure
    // group per question, whatever was written, for the teacher to look at.
    const unsure = !r.verified && r.confidence < 50;
    // Once the teacher has graded an answer it groups with answers given the
    // SAME credit -- so pulling one student out and grading them on their own
    // gives them their own group rather than dragging the rest along.
    // A read the model was only fairly sure of (50-89%) is kept apart from the
    // confident reads of the same answer: mixed in, one shaky read made the
    // whole group "needs review" (23 clean matches + 1 at 70% showed as "0
    // correct, 24 need review"), and confirming the 23 then left the one
    // undecided and silently uncounted (#126 review).
    // Only a read that would otherwise be a clean match: a wrong answer or a
    // blank read at 70% is already the teacher's to decide, in its usual
    // group, and must never be labelled as matching the key (#126 review).
    const shaky = !r.verified && !unsure && r.confidence < CLEAN_READ && r.correct && responseMatch(r) >= 100;
    const key = unsure
      ? UNSURE_KEY
      : answerPart + (r.verified ? "|" + Math.round(responseMatch(r)) : shaky ? SHAKY_SUFFIX : "");
    if (r.suggestedErrorType) {
      const tally = suggestions.get(key) ?? new Map<string, number>();
      tally.set(r.suggestedErrorType, (tally.get(r.suggestedErrorType) ?? 0) + 1);
      suggestions.set(key, tally);
    }
    const existing = groups.get(key);
    if (existing) {
      if (r.answer.trim() && existing.written.length < 3 && !existing.written.includes(r.answer.trim()))
        existing.written.push(r.answer.trim());
      existing.responseIds.push(r.id);
      existing.studentIds.push(r.studentId);
      existing.correct = existing.correct && r.correct;
      existing.verified = existing.verified && r.verified;
      existing.match = Math.min(existing.match, responseMatch(r));
      // The group's tag is the one its responses share; a disagreement (which
      // tagging the whole group at once never creates) collapses to untagged.
      if (existing.errorType !== (r.errorType || "")) existing.errorType = "";
      continue;
    }
    groups.set(key, {
      key,
      answer: offUnit ? unitLabel(final.trim(), offUnit, r.answer.trim()) : normalized ? final : final.trim() || r.answer.trim(),
      responseIds: [r.id],
      studentIds: [r.studentId],
      correct: r.correct,
      verified: r.verified,
      match: responseMatch(r),
      needsDecision: false,
      errorType: r.errorType || "",
      suggestedErrorType: "",
      written: r.answer.trim() ? [r.answer.trim()] : [],
    });
  }
  for (const [key, tally] of suggestions) {
    const g = groups.get(key);
    if (g) g.suggestedErrorType = [...tally.entries()].sort((x, y) => y[1] - x[1])[0][0];
  }
  return [...groups.values()]
    .map((g) => ({
      ...g,
      // A group needs a decision only while it is unsettled. A blank scores
      // zero and a clean match scores full credit on their own — and, crucially,
      // once the teacher has confirmed every response here (at ANY score, Half
      // or No credit included) the group is decided and must stop counting.
      // The old check looked only at correct && match>=100, so a group settled
      // below full credit stayed "to decide" forever — the bug Ricky hit.
      // Blank answers are decisions too now: the teacher sees the photo
      // before an empty answer is scored zero.
      // A group of reads made with less than full confidence (50-89; under 50
      // is the Unsure group) is not a clean match (isCleanAiMatch wants >=90),
      // so it is the teacher's call, not something the green button confirms.
      // A student pulled out to grade on their own is a decision until the
      // teacher gives them credit, even when the read matches the key.
      needsDecision:
        !!question &&
        !question.excluded &&
        !g.verified &&
        (!!g.alone || !(g.correct && g.match >= 100 && g.key !== UNSURE_KEY && !g.key.endsWith(SHAKY_SUFFIX))),
      unsure: g.key === UNSURE_KEY,
      lowConfidence: g.key.endsWith(SHAKY_SUFFIX),
      answer: g.key === UNSURE_KEY ? "" : g.answer,
    }))
    .sort((x, y) => y.responseIds.length - x.responseIds.length);
}

/**
 * Applies one decision to every response in a group at once: the match score
 * the teacher chose, marked correct at full credit, and confirmed so it stops
 * asking. The misconception text the AI wrote is left alone -- the teacher
 * changed the grade, not the diagnosis.
 */
/**
 * The credit a teacher can give an answer in one tap.
 *
 * Three clean presets — the six-button version read as too messy — with any
 * other value reachable through the separate "Percent" entry (0–100). Every
 * value is a plain percentage stored in `response.match` (see applyGroupScore),
 * so a 25/75/90 already graded on the old scale keeps its score and simply
 * shows as that percent; nothing here is a new data shape and no migration is
 * needed. Only 100 counts as fully correct — everything below is partial.
 */
export const CREDIT_LEVELS: { value: number; label: string }[] = [
  { value: 0, label: "No credit" },
  { value: 50, label: "Half" },
  { value: 100, label: "Full" },
];

export function applyGroupScore(
  a: Assessment,
  responseIds: string[],
  match: number,
  errorType?: string,
): Assessment {
  const ids = new Set(responseIds);
  const score = Math.max(0, Math.min(100, Math.round(match)));
  return {
    ...a,
    responses: a.responses.map((r) =>
      ids.has(r.id)
        ? {
            ...r,
            match: score,
            correct: score >= 100,
            verified: true,
            // Full credit is never an error, so it carries no error type.
            // Otherwise keep whatever tag the caller passed, or the answer's
            // existing one when the caller passed none -- "" included, which
            // is what the grading screen passes when the teacher picked no tag
            // (review of #195: re-grading must not erase a stored tag).
            // Clearing a tag is setGroupErrorType's job ("No error type").
            errorType: score >= 100 ? "" : errorType || r.errorType,
          }
        : r,
    ),
  };
}

/**
 * Tags every response in a group with an error type (or clears it with ""),
 * without touching the score or the confirmation. This is the "changeable"
 * half of the feature: a teacher can add, change, or remove the tag on an
 * already-decided group at any time.
 */
export function setGroupErrorType(
  a: Assessment,
  responseIds: string[],
  errorType: string,
): Assessment {
  const ids = new Set(responseIds);
  return {
    ...a,
    responses: a.responses.map((r) =>
      ids.has(r.id) ? { ...r, errorType } : r,
    ),
  };
}

/**
 * Responses that need no per-group judgement — a blank (scored zero) or a clean
 * match (full credit) — but haven't been confirmed yet, so they aren't counted.
 * These are exactly what "Confirm the matching answers" settles from inside
 * Grade by question, so the flow is self-contained rather than sending the
 * teacher hunting for the confirm button in the per-student review.
 */
export function autoGradedToConfirm(a: Assessment): string[] {
  const active = new Map(activeQuestions(a).map((q) => [q.id, q]));
  return a.responses
    .filter((r) => {
      if (r.verified || !active.has(r.questionId)) return false;
      // Pulled out to grade on their own: the teacher's call, never the bar's.
      if (r.gradedAlone) return false;
      // Clean matches only. A blank is no longer confirmed in bulk: the
      // teacher sees the photo of an empty answer first (Ricky: never marked
      // blank when the page shows work), and an unsure answer is never a match.
      return r.correct && responseMatch(r) >= 100 && r.confidence >= CLEAN_READ;
    })
    .map((r) => r.id);
}

/** The answers on active questions that still need the teacher to decide
 * them: every response in a group that needs a decision (an answer that is not
 * the key, a blank, an Unsure read, a 50-89% read). Clean matches waiting for
 * the green button are not in here -- see matchesToConfirm. */
export function answersToDecide(a: Assessment): string[] {
  return activeQuestions(a).flatMap((q) =>
    groupAnswers(a, q.id)
      .filter((g) => g.needsDecision)
      .flatMap((g) => g.responseIds),
  );
}

/** The clean matches still waiting for a confirmation, on one question or on
 * all of them: what the green "Confirm N answers that match the key" settles. */
export function matchesToConfirm(a: Assessment, questionId?: string): string[] {
  const ids = new Set(autoGradedToConfirm(a));
  return a.responses.filter((r) => ids.has(r.id) && (!questionId || r.questionId === questionId)).map((r) => r.id);
}

/** Pulls one answer out of its group to be graded on its own (alone=true),
 * or puts it back (false). Stored, so the separation survives a regroup, a
 * reload and the green bar. Its grade, if it has one, is kept: pulled out of a
 * graded group it shows that grade with "Change", so a stray tap loses
 * nothing (#126 round-3 review: un-grading it, then "Back into the group",
 * turned a teacher's credit into an unchecked "AI match" the bar confirmed). */
export function setGradedAlone(a: Assessment, responseId: string, alone: boolean): Assessment {
  return {
    ...a,
    responses: a.responses.map((r) => {
      if (r.id !== responseId) return r;
      if (alone) return { ...r, gradedAlone: true };
      const { gradedAlone: _dropped, ...rest } = r;
      void _dropped;
      return rest;
    }),
  };
}

/** Confirm (verify) responses at their current score, without changing it. */
export function confirmResponses(a: Assessment, responseIds: string[]): Assessment {
  const ids = new Set(responseIds);
  return {
    ...a,
    responses: a.responses.map((r) => (ids.has(r.id) ? { ...r, verified: true } : r)),
  };
}

/** Escapes one CSV field. Excel and Sheets both treat a doubled quote inside
 * quotes as a literal quote, which is the only escaping either needs. */
function csvField(value: unknown) {
  return '"' + plainCell(value).replace(/"/g, '""') + '"';
}

/**
 * The gradebook export: one row per student, one column per question, plus the
 * score out of a hundred.
 *
 * Every teacher using this ends up retyping these numbers into whatever their
 * district runs -- PowerSchool, Infinite Campus, a spreadsheet -- because that
 * is where grades legally live. The app already knows every number; not being
 * able to get them out is the difference between saving an evening and adding
 * one. It costs nothing: this is arithmetic over answers already graded.
 *
 * Confirmed answers and clean AI matches count toward the score, as on screen
 * (countsAsGraded). `Graded` says how many of the questions that is, so a
 * half-graded class is obvious in the file. It does not say the teacher has
 * looked at each one, which is why it is not called "Reviewed".
 */
/** An answer's stored credit, 0–100. */
function creditOf(r: StudentResponse): number {
  return Math.max(0, Math.min(100, r.match ?? (r.correct ? 100 : 0)));
}

/**
 * One standard's average on a Standards-Based test, 0–4 (unrounded), over the
 * given answers that are on that standard; null when there are none. Each
 * standard shows this to one decimal with the 0–4 levels.
 */
export function standardAverage4(a: Assessment, responses: StudentResponse[], code: string): number | null {
  const ids = new Set(activeQuestions(a).filter((q) => q.standard === code).map((q) => q.id));
  return average4(responses.filter((r) => ids.has(r.questionId)).map(creditOf));
}

/**
 * How one evidence record reads in the Standard Tracker (the student page's
 * progress on one standard): each test in its own mode (Ricky, 20 Oct 2026).
 * A record from a Standards-Based test reads 0–4, from that test's confirmed
 * answers on the standard -- not from the stored whole percent, which can
 * cross a 0–4 cut when rounded (3.45 is stored as 86, which reads 3.4) --
 * falling back to the stored percent over 25 if the test is gone. A writing
 * test's record reads as its 0–4 rubric score, in either mode (Troy, 22 Dec
 * 2026). Everything else reads as the percent it always did.
 */
export function evidenceShown(
  w: Pick<Workspace, "assessments">,
  studentId: string,
  e: Pick<Evidence, "score" | "standard" | "assessmentId">,
): { sbg: false; percent: number } | { sbg: true; score4: number; text: string } {
  const rubric = rubricScore4(w.assessments, studentId, e);
  if (rubric !== null) return { sbg: true, score4: rubric, text: score4Text(rubric) + " / 4" };
  const a = e.assessmentId ? w.assessments.find((x) => x.id === e.assessmentId) : undefined;
  if (!a || !isSbg(a)) return { sbg: false, percent: e.score };
  const confirmed = a.responses.filter((r) => r.studentId === studentId && r.verified);
  const score4 = standardAverage4(a, confirmed, e.standard) ?? e.score / 25;
  return { sbg: true, score4, text: score4Text(score4) + " / 4" };
}

/**
 * The Standard Tracker's headline for one student and standard, so it never
 * contradicts the rows under it (#184 review). It averages the same latest
 * three records the percentage headline always has (masteryRaw). When every
 * one of them is from a Standards-Based test it reads 0–4 -- the mean of the
 * rows' own 0–4 values -- with the 0–4 level. Otherwise it stays a percentage,
 * and `mixed` says some of those records are 0–4 tests counted as score × 25,
 * `rubric` that some are writing scores counted at the same place in their
 * level (rubricPercent); the screen says either out loud. A level needs three
 * records, as before.
 */
export function standardHeadline(
  w: Pick<Workspace, "assessments">,
  student: Pick<Student, "id" | "evidence">,
  code: string,
):
  | { kind: "none" }
  | { kind: "sbg"; score4: number; text: string; level: MasteryLevelName | "Building evidence" }
  | { kind: "percent"; percent: number; mixed: boolean; rubric: boolean } {
  const all = student.evidence.filter((e) => e.standard === code);
  const latest = latestThree(student, code);
  if (!latest.length) return { kind: "none" };
  const shown = latest.map((e) => evidenceShown(w, student.id, e));
  if (shown.every((s) => s.sbg)) {
    const score4 = shown.reduce((sum, s) => sum + (s.sbg ? s.score4 : 0), 0) / shown.length;
    return {
      kind: "sbg",
      score4,
      text: score4Text(score4),
      level: all.length < 3 ? "Building evidence" : masteryLevel4(score4).level,
    };
  }
  return {
    kind: "percent",
    percent: masteryPercent(standardScore(student, code, w.assessments)!.percent),
    mixed: latest.some((e, i) => shown[i].sbg && rubricScore4(w.assessments, student.id, e) === null),
    rubric: latest.some((e) => rubricScore4(w.assessments, student.id, e) !== null),
  };
}

export function gradebookCsv(a: Assessment, students: Student[]) {
  if (isSbg(a)) return gradebookCsv4(a, students);
  const questions = activeQuestions(a);
  const total = totalPoints(a);
  // Each question column is the points earned on it, headed with what it is
  // worth, so a district gradebook gets the numbers the teacher set.
  const header = [
    "Student",
    ...questions.map((q) => "Q" + q.number + " (" + pointsText(questionPoints(a, q)) + " pts)"),
    "Points (of " + pointsText(total) + ")",
    "Score %",
    "Graded",
    "Needs grading",
  ];
  const rows = students.map((student) => {
    const review = studentReview(a, student.id);
    const byQuestion = new Map(review.responses.map((r) => [r.questionId, r]));
    // Until every answer is graded, the totals are not a final score, so they
    // are marked "Incomplete" rather than printing a partial as if it were the
    // result. The per-question columns still show what has been graded, and the
    // count of answers still waiting is its own column.
    const final = review.score !== null && review.complete;
    const incomplete = review.score !== null && !review.complete;
    return [
      student.name,
      ...questions.map((q) => {
        const r = byQuestion.get(q.id);
        // A clean AI match counts without a confirmation (Michael), so it prints
        // its points here too -- consistent with the on-screen score.
        if (!r || !countsAsGraded(a, r)) return "";
        return pointsText(pointsEarned(a, r));
      }),
      final ? pointsText(review.pointsEarned) : incomplete ? "Incomplete" : "",
      final ? String(review.score) : incomplete ? "Incomplete" : "",
      review.counted.length + "/" + questions.length,
      review.needsGrading ? String(review.needsGrading) : "",
    ];
  });
  return [header, ...rows].map((row) => row.map(csvField).join(",")).join("\n");
}

/**
 * The gradebook for a Standards-Based test: each question's 0–4 score, the
 * average to one decimal and its level -- no points. A credit given in
 * Percentage that is not a quarter prints as its nearest whole score, as the
 * screen shows it.
 */
function gradebookCsv4(a: Assessment, students: Student[]) {
  const questions = activeQuestions(a);
  const header = [
    "Student",
    ...questions.map((q) => "Q" + q.number + " (0–4)"),
    "Average (0–4)",
    "Level",
    "Graded",
    "Needs grading",
  ];
  const rows = students.map((student) => {
    const review = studentReview(a, student.id);
    const byQuestion = new Map(review.responses.map((r) => [r.questionId, r]));
    const final = review.score4 !== null && review.complete;
    const incomplete = review.score4 !== null && !review.complete;
    return [
      student.name,
      ...questions.map((q) => {
        const r = byQuestion.get(q.id);
        if (!r || !countsAsGraded(a, r)) return "";
        // The same whole score the screen shows and the average is built
        // from; a credit given in Percentage that is not a quarter says so.
        const s = score4OfMatch(creditOf(r));
        return s.converted ? s.score + " (converted)" : String(s.score);
      }),
      final ? score4Text(review.score4!) : incomplete ? "Incomplete" : "",
      final ? masteryLevel4(review.score4!).level : incomplete ? "Incomplete" : "",
      review.counted.length + "/" + questions.length,
      review.needsGrading ? String(review.needsGrading) : "",
    ];
  });
  return [header, ...rows].map((row) => row.map(csvField).join(",")).join("\n");
}

/**
 * A reteach group made from one wrong answer.
 *
 * The instructional groups this app already builds are statistical: every
 * student sorted by the standard they are weakest in. Useful, and a different
 * thing from what a teacher sees while grading. Nine children who all wrote
 * "9.2" did not make nine mistakes -- they made one, and it has a name. That
 * group is worth ten minutes on Monday in a way that "nine students are weak at
 * 7.RP.3" is not, because the second does not say what to actually teach.
 *
 * The grouping is free. It comes out of answers already read and already
 * grouped for batch grading; this only writes down what that grouping means.
 *
 * Named after the mistake rather than the standard, because that is the thing
 * the teacher is about to address and the thing they will recognise in the
 * list. The standard rides along so "plan a lesson" knows where to go.
 */
export function reteachGroup(
  classId: string,
  question: Question,
  group: Pick<AnswerGroup, "answer" | "studentIds">,
): Group {
  const wrote = group.answer.trim();
  return {
    id: crypto.randomUUID(),
    classId,
    name: wrote
      ? "Q" + question.number + ": wrote “" + wrote + "”"
      : "Q" + question.number + ": left blank",
    standard: question.standard || "",
    studentIds: [...new Set(group.studentIds)],
  };
}

/**
 * Adds a reteach group, replacing an earlier one for the same mistake rather
 * than stacking duplicates each time a teacher presses the button. Groups for
 * other classes and other questions are left alone -- unlike the suggested
 * groups, which are regenerated wholesale, this is one deliberate addition.
 */
export function withReteachGroup(groups: Group[], group: Group): Group[] {
  return [...groups.filter((g) => !(g.classId === group.classId && g.name === group.name)), group];
}

/** One point on a student's overall progress line: everything recorded on a
 * given day, averaged. */
export type ProgressPoint = {
  date: string;
  score: number;
  records: number;
  standards: string[];
  /** The day holds a writing score, counted at its rubric level. */
  writing: boolean;
};

/**
 * A student's progress across every standard, not one at a time.
 *
 * The per-standard history answers "is this child getting better at 7.RP.3",
 * which is the right question once you know which standard to ask about. The
 * question a teacher actually opens a student page with -- is this child doing
 * better than they were -- had no answer anywhere, because the evidence was
 * only ever sliced one standard at a time.
 *
 * Same day, same point: several records on one afternoon are one lesson's worth
 * of evidence, not several days of progress, and plotting them as separate
 * points draws a line that slopes on nothing.
 *
 * Costs nothing. Every record here was written when a teacher confirmed
 * grading they had already paid for.
 */
export function progressOverTime(student: Student, tests: EvidenceTests): ProgressPoint[] {
  const byDate = new Map<string, { scores: StandardScore[]; standards: Set<string> }>();
  for (const e of student.evidence) {
    if (!e.date) continue;
    const day = byDate.get(e.date) || { scores: [], standards: new Set<string>() };
    day.scores.push(recordScore(tests, student.id, e));
    if (e.standard) day.standards.add(e.standard);
    byDate.set(e.date, day);
  }
  return [...byDate.entries()]
    .map(([date, day]) => ({
      date,
      // Averaged as Overall is, then one percentage line so that days compare:
      // a day of writing alone is its 0–4 average at that rubric level.
      score: Math.round(averageScores(day.scores)!.percent),
      records: day.scores.length,
      standards: [...day.standards].sort(),
      writing: day.scores.some((s) => s.score4 !== null),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The standard worth showing first on a student's page.
 *
 * It used to be whichever standard the catalog happened to list first, so a
 * student with a term's worth of evidence on one standard could open onto a
 * different one and show "Start their learning story" -- an empty state for a
 * child who is not short of evidence at all. Their most recent record is both
 * more useful and more honest.
 */
export function defaultFocusFor(student: Student | undefined, fallback: string) {
  if (!student) return fallback;
  const latest = [...student.evidence]
    .filter((e) => e.standard)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return latest?.standard || fallback;
}

/**
 * What re-reading or revising a test would throw away. A re-read replaces the
 * questions with new ones (new ids), and saving a revision rebuilds the
 * assessment, so every student answer graded against the old questions -- or,
 * on a writing assessment, every rubric score -- is cleared, along with what it
 * added to the students' standards progress. On 13 Oct a pilot teacher re-read
 * a test and its 10 graded answers went without a word. Every such action asks
 * first when this is not zero.
 *
 * Counts only rows that belong to a question or rubric trait the assessment
 * still has, so the number matches what the teacher can see.
 */
export function gradesClearedByReread(a: Assessment | undefined) {
  const writing = a?.elaArea === "writing";
  const ids = new Set([
    ...(a?.questions ?? []).map((q) => q.id),
    ...(a && writing ? rubricDimensions(a).map((d) => d.id) : []),
  ]);
  const responses = (a?.responses ?? []).filter((r) => ids.has(r.questionId));
  return {
    answers: responses.length,
    students: new Set(responses.map((r) => r.studentId)).size,
    confirmed: responses.filter((r) => r.verified).length,
    writing,
  };
}

/** The confirm step's wording, in one place so every path says the same.
 * `action` is what the teacher pressed: a re-read, or a save of a revision. */
export function rereadWarning(
  risk: ReturnType<typeof gradesClearedByReread>,
  action: "read" | "save" = "read",
) {
  const plural = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
  const lead =
    action === "read"
      ? "Reading the test again replaces its questions"
      : risk.writing
        ? "Saving this replaces the writing assessment and its rubric"
        : "Saving this revision replaces the test's questions";
  const what = risk.writing
    ? "the essay scores for " + plural(risk.students, "student", "students")
    : "the " +
      plural(risk.answers, "graded answer", "graded answers") +
      " from " +
      plural(risk.students, "student", "students");
  return {
    title: risk.writing
      ? "Clear the essay scores for " + plural(risk.students, "student", "students") + "?"
      : "Clear " + plural(risk.answers, "graded answer", "graded answers") + "?",
    body:
      lead +
      ", so " +
      what +
      // Rubric rows are students x traits, so a count of them beside a count of
      // students would read as a contradiction; essays say students only.
      (risk.confirmed && !risk.writing ? " (" + risk.confirmed + " confirmed by you)" : "") +
      " will be cleared, along with what they added to those students' standards progress." +
      " That work would need to be graded again, and any photos already deleted would need to be scanned again.",
    keep: "Keep my grades",
    go: action === "read" ? "Clear grades and read again" : "Clear grades and save",
  };
}
