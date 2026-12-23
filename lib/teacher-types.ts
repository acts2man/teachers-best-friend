export type Subject = "Math" | "ELA" | "Mixed";
/** The three ELA areas a teacher picks from when the subject is ELA. Reading and
 * Language grade against an answer key (the same match/blank/other verdicts as
 * Math); Writing is scored against a rubric. See lib/ela.ts. */
export type ElaArea = "reading" | "writing" | "language";
export type Standard = {
  code: string;
  title: string;
  subject: Subject;
  grade: number;
  domain: string;
  cluster: string;
  summary: string;
  skills: string[];
  prerequisites: string[];
  next: string[];
  vocabulary: string[];
  misconception: string;
  example: string;
  dok: number;
  source: string;
  framework: string;
  wording?: string;
  officialCode?: string;
};
export type Evidence = {
  id: string;
  standard: string;
  score: number;
  date: string;
  source: string;
  assessmentId?: string;
};
export type Student = {
  id: string;
  classId: string;
  name: string;
  color: string;
  evidence: Evidence[];
  notes: string;
};
export type Question = {
  /** How many separate answers the question asks for (the worksheet read sets
   * it; absent means one). Grading is told this number, and an answer read with
   * fewer parts is re-asked once and then sent to Unsure (Ricky, 12 Oct 2026). */
  answerParts?: number;
  /** The standard is the AI's SECOND choice, filled in because its first was
   * not in the teacher's list (lib/standard-match.ts). Not yet checked: it has
   * no alignment score (the AI scored only its first choice), stays out of
   * the alignment average, is never shown as a strong fit, and "Looks good —
   * confirm all" leaves it for the teacher. Confirming or replacing the
   * standard clears it. Its own field, not text in the editable reasoning
   * (#129 round 3). Absent means the AI's first choice, or the teacher's. */
  secondChoice?: boolean;
  id: string;
  number: number;
  text: string;
  passage: string;
  answer: string;
  standard: string;
  secondary: string;
  skill: string;
  dok: number;
  costas?: 1 | 2 | 3;
  alignment: number;
  improvement?: string;
  confidence: number;
  level: "On grade" | "Below grade" | "Above grade" | "Unrelated";
  reasoning: string;
  verified: boolean;
  excluded: boolean;
  /** What this question is worth, set by the teacher. Absent means the
   * assessment's total split evenly, or 1 (see questionPoints). */
  points?: number;
  /**
   * A second, independent solve of an answer the APP worked out (no teacher
   * key uploaded). "differs" means the two solves disagree and the teacher has
   * not yet settled it -- the key cannot be confirmed until they do.
   * "resolved" is a disagreement the teacher settled. Absent when the key came
   * from the teacher or was never checked. See lib/key-check.ts.
   */
  keyCheck?: KeyCheck;
};
export type KeyCheck = {
  /** The checker's own answer for this question ("" when it could not tell). */
  answer: string;
  status: "agrees" | "differs" | "resolved";
};
export type StudentResponse = {
  id: string;
  studentId: string;
  questionId: string;
  answer: string;
  correct: boolean;
  match?: number;
  misconception: string;
  confidence: number;
  verified: boolean;
  /** An optional teacher-chosen error type for a wrong-or-partial answer, set in
   * Grade by question. One per answer group; empty/absent means untagged. See
   * lib/error-types.ts for the list. */
  errorType?: string;
  /** Writing only: the raw rubric level the teacher confirmed for this dimension
   * (0..dimension.max). `match` still carries the percentage (score/max*100) so
   * mastery and the gradebook read it the same as any other response; this keeps
   * the level the teacher actually sees ("3 of 4"). */
  rubricScore?: number;
  /** Writing only: the AI's one-line reason, tied to the student's writing, for
   * the level it suggested. Shown beside the score for the teacher to weigh. */
  rubricReason?: string;
  /**
   * The student's final answer alone, as the grading pass read it -- the
   * number, choice or value with working and units stripped ("11163" for
   * "5,753 + 2,250 + 3,160 = 11,163 people"). Grade by question groups on this,
   * so students who reached the same answer by writing it differently land in
   * one group. Absent on answers graded before it existed.
   */
  finalAnswer?: string;
  /** Roughly where on which scanned page this answer sits, as fractions of the
   * page, so Grade by question can show a cropped photo of just this answer. */
  answerRegion?: AnswerRegion;
  /** The error type the grading pass suggests for a wrong answer, from the
   * subject's list. Only a suggestion: the teacher approves or changes it, and
   * it is not `errorType` until they do. */
  suggestedErrorType?: string;
  /** The teacher pulled this answer out of its group in Grade by question
   * ("Grade on their own"). It is then its own group for good, whatever
   * credit it gets, and nothing done to the group -- the green "Confirm N"
   * bar included -- touches it (#126 round 3; Ricky's question 8). Absent
   * means grouped as usual. */
  gradedAlone?: boolean;
  /** Grading may have put another paper's answers here (lib/answer-mixups.ts):
   * the name the grading pass read on this student's pages fits neither the
   * student nor the name read off the pile. Grade by question says "Answers
   * may belong to another page — check" until the teacher moves the answers
   * or says they are right. Absent means nothing to check. */
  checkPages?: boolean;
};
export type AnswerRegion = {
  uploadId: string;
  x: number;
  y: number;
  width: number;
  height: number;
};
/** One row of a writing rubric: a trait scored 0..max with a descriptor the
 * teacher can edit, and the standard its scores count toward for mastery. */
export type RubricDimension = {
  id: string;
  name: string;
  max: number;
  descriptor: string;
  standard: string;
};
export type Assessment = {
  id: string;
  classId: string;
  title: string;
  subject: Subject;
  /** For ELA assessments, which of the three areas this is. Absent on Math and
   * on ELA assessments made before areas existed -- those keep working as the
   * answer-key flow they already were. */
  elaArea?: ElaArea;
  grade: number;
  framework: string;
  createdAt: string;
  status: "Ready" | "Needs review" | "Draft";
  questions: Question[];
  responses: StudentResponse[];
  uploadIds: string[];
  source: "sample" | "manual" | "ai";
  passage?: string;
  /** Writing only: the genre being scored. Picks the default rubric. */
  genre?: "informational" | "narrative" | "response";
  /** Writing only: the rubric the AI scores against and the teacher can edit.
   * Absent on every non-writing assessment. */
  rubric?: RubricDimension[];
  targetStandards: string[];
  answerKeyUploadIds?: string[];
  assignmentUploadIds?: string[];
  studentUploadIds?: Record<string, string[]>;
  answerKeyVerified?: boolean;
  classIds?: string[];
  // What the whole assessment is worth, if the teacher sets it (e.g. 20). When
  // present, a whole-test score is shown both ways: the percentage and points
  // out of this total. Optional -- absent means percentage only, as before.
  pointsPossible?: number;
  /** How the test is graded (lib/grading-mode.ts): "sbg" is Standards-Based,
   * every question out of 4. Absent is Percentage -- every test made before
   * modes existed, and any test switched back. */
  gradingMode?: "sbg";
  /** The day the test was given, "YYYY-MM-DD" (lib/school-year.ts): set to
   * the day its class set is graded, editable on the test. Absent on a test
   * from before 27 Oct 2026 (read as the day it was created). */
  dateGiven?: string;
  /** Where classes sharing this test took it on different days: class id to
   * "YYYY-MM-DD". A class not listed here uses dateGiven. */
  classDates?: Record<string, string>;
  /** Student ids in the order their work was scanned, so the matching screen,
   * the review list and Grade by question follow the pile on the teacher's
   * desk. Absent until a class scan is saved. */
  studentOrder?: string[];
};
export type Classroom = {
  id: string;
  name: string;
  grade: number;
  framework: string;
  demo: boolean;
  /** How every new test in this class is graded (Ricky, 27 Oct 2026), chosen
   * when the class is created. Absent on a class made before then: see
   * classGradingMode (lib/grading-mode.ts). */
  gradingMode?: "percentage" | "sbg";
};
export type Lesson = {
  id: string;
  classId: string;
  standard: string;
  title: string;
  duration: number;
  modality: string;
  notes: string;
  date: string;
  completed: boolean;
  studentIds: string[];
  origin: "template" | "ai" | "edited";
  framework?: string;
  grade?: number;
  assessmentId?: string;
  custom?: {
    objective: string;
    materials: string[];
    phases: { time: string; name: string; text: string }[];
    /** `check`: what a second AI solve got for the question (lib/lesson-check.ts). */
    practice: { q: string; a: string; check?: string }[];
    exit: { q: string; a: string; check?: string }[];
    /** The lesson flow in each teaching approach (Ricky, 27 Oct 2026): one
     * generate writes all three, and the teacher switches between them. The
     * practice, exit ticket, game and task above stay one set. Absent on a
     * lesson from before: `materials` and `phases` are its one flow. */
    flows?: Partial<Record<TeachingApproach, LessonFlow>>;
    /** Game-Based Learning, after the exit ticket. */
    game?: { title: string; materials: string[]; steps: string[]; connection: string };
    /** Performance Task, last: 15-20 minutes, small collaborative groups. */
    performanceTask?: {
      title: string;
      minutes: number;
      groupSize: string;
      scenario: string;
      steps: string[];
      success: string[];
    };
  };
};
/** The three teaching approaches a lesson flow comes in ("Kinesthetic" is
 * shown as "Hands-on"). */
export type TeachingApproach = "Visual" | "Kinesthetic" | "Auditory";
export type LessonFlow = { materials: string[]; phases: { time: string; name: string; text: string }[] };
export type Resource = {
  id: string;
  title: string;
  category: string;
  standard: string;
  content: string;
  uploadId?: string;
  pages?: string;
  classId?: string;
};
export type Group = {
  id: string;
  classId: string;
  name: string;
  standard: string;
  studentIds: string[];
};
export type Workspace = {
  classes: Classroom[];
  activeClassId: string;
  students: Student[];
  assessments: Assessment[];
  lessons: Lesson[];
  resources: Resource[];
  customStandards: Standard[];
  // Read-only: standards an admin has unlocked for every teacher (see
  // app/admin/standards). Never written back by sync_workspace — a
  // teacher's own saves only ever touch customStandards.
  sharedStandards: Standard[];
  groups: Group[];
  settings: {
    teacherName: string;
    school: string;
    reduceMotion: boolean;
    theme?: string;
    /** The grading mode the teacher used last, which a new test starts in
     * (lib/grading-mode.ts). */
    lastGradingMode?: "percentage" | "sbg";
    /** The school year, as the year it starts (2026 = 2026–27): chosen at
     * sign-up, editable in Settings (lib/school-year.ts). Absent: the
     * current one. */
    schoolYear?: number;
    /** The class and test the teacher last saved work on, for Overview's
     * "Pick up where you left off" (lib/last-worked-on.ts). Stored whole with
     * settings: no column. */
    lastWorkedOn?: { classId: string; assessmentId: string; at: string };
    /** First-login onboarding (lib/onboarding.ts). "new" only on an account
     * created since it shipped; absent on every earlier one, which is never
     * sent through it. */
    onboarding?: { status: "new" | "started" | "skipped" | "done"; at: string; hideSteps?: boolean; home?: string };
  };
};
export type Priority = {
  standard: Standard;
  students: Student[];
  mastery: number;
  score: number;
  tier: string;
};
