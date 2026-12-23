"use client";
import { plainCell } from "@/lib/csv-safe";
import { clampParts, partsAfterKeyEdit, withParts } from "@/lib/answer-parts";
import { isSecondChoice } from "@/lib/standard-match";
import { useEffect, useRef, useState } from "react";
import { REQUIRE_CONFIRM_MATCHES } from "@/lib/grading-settings";
import { useSearchParams } from "next/navigation";
import { LAST_WORKED_ON_KEY } from "@/lib/last-worked-on";
import { useTouring } from "./onboarding/tour-store";
import { uprightPage } from "@/lib/image-prep";
import { uploadFile } from "@/lib/upload-client";
import { analyzeRequest } from "@/lib/analyze-client";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Plus,
  Upload,
  Camera,
  FileText,
  Check,
  CheckCheck,
  ScanLine,
  Lightbulb,
  LoaderCircle,
  X,
  Search,
  Download,
  Eye,
  AlertCircle,
  Target,
  Users,
  Pencil,
  Trash2,
  Printer,
  Mail,
  BookOpen,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { clearClassScanSession, describeFailure, deleteUploads, keptInScanMessage } from "@/lib/connection";
import { useTeacher } from "./teacher-context";
import { logAppEvent } from "@/lib/app-events-client";
import { draftFromTraits, readFailureNotice, rubricReadNotice, uploadFailureNotice, type ReadTrait } from "@/lib/rubric-read";
import {
  Collapsible,
  Action,
  PageTitle,
  SectionTitle,
  Pick,
  Pill,
  Score,
  Meter,
  Ring,
  EmptyState,
  Modal,
  Insight,
  downloadText,
  printContent,
  emailContent,
  TextLink,
  Avatar,
  LevelPill,
  LevelStudents,
} from "./teacher-shared";
import { masteryLevel, MASTERY_LEVELS, MASTERY_LEVELS_NOTE, SCORE4_RANGES, levelClass, masteryLevel4, rubricLevel } from "@/lib/mastery-levels";
import {
  classAnalysis,
  dokGrid,
  classAnalysisReport,
  notListedNote,
  standardsNotListed,
  assessmentErrorTypes,
  forStudents,
  type ErrorTypeTally,
} from "@/lib/teacher-class-analysis";
import { catalogFor } from "@/lib/teacher-catalog";
import { gradeLabel } from "@/lib/grade-labels";
import { elaAreaLabel, usesPassage } from "@/lib/ela";
import { writingPassage, writingSource } from "@/lib/writing-source";
import {
  alignmentSuggestions,
  costaBreakdown,
  costaFor,
  costasLevels,
  dokBreakdown,
  responseMatch,
  type CognitiveRow,
} from "@/lib/teacher-metrics";
import {
  activeQuestions,
  groupAnswers,
  alignmentIsStrong,
  assignStandardToRange,
  confirmAllQuestions,
  confirmQuestion,
  pointsText,
  questionPoints,
  setQuestionPoints,
  totalPoints,
  parsePointsTotal,
  editAssessmentMeta,
  assignmentNextStep,
  preparationGaps,
  applyAnswerKey,
  questionsMissingStandard,
  assignStandardToUntagged,
  applyRubricEdit,
  rubricDimensions,
  writingRows,
  writingScored,
  writingConfirmed,
  replaceWritingResponses,
  writingReplaceWarning,
  confirmedGradesAtRisk,
  setWritingScore,
  confirmWritingScores,
  answersToDecide,
  autoGradedToConfirm,
  confirmResponses,
  gradesClearedByReread,
} from "@/lib/teacher-workflow";
import { questionsToReview } from "@/lib/assessment-library";
import { ConfirmReread, ConfirmRescan } from "./confirm-reread";
import { openQuestionForGrading, StudentResponseReview } from "./teacher-review";
import { AnswerKeyReview } from "./teacher-answer-key";
import { ScanCamera } from "./scan-camera";
import { ClassScanPanel } from "./teacher-class-scan";
import { DokGrid } from "./dok-grid";
import { WritingTraitGrid } from "./writing-trait-grid";
import { isWritingAssessment } from "@/lib/ela";
import { genreLabel, isSimplifiedBand } from "@/lib/writing-rubrics";
import {
  writingClassAnalysis,
  type WritingDimensionSummary,
} from "@/lib/teacher-class-analysis";
import { classGradingMode, gradingModeLabel, gradingModeOf, SBG_QUESTION_POINTS, score4Text } from "@/lib/grading-mode";
import { dateGivenOf, dayOf, hasDateGiven, isDateString, localDateString, withClassDate, withFirstWorkDated } from "@/lib/school-year";
import type { Classroom, RubricDimension } from "@/lib/teacher-types";
import {
  alignment,
  questionAlignment,
  offListQuestions,
  makeManualQuestions,
  reconcileEvidence,
  withRecordedDate,
} from "@/lib/teacher-data";
import { extractUploadedPdfText } from "@/lib/pdf-text";
import { frameworkLabel } from "@/lib/states";
import {
  assessmentFitsClass,
  classesFor,
  shareAssessmentWith,
  deleteAssessment,
  removeFromClass,
  uploadsNoLongerUsed,
} from "@/lib/teacher-classes";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type {
  Assessment,
  Question,
  StudentResponse,
  Subject,
} from "@/lib/teacher-types";

/** How long a header "+ Add student work" tap waits for the Student-work
 * panel to mount and load before it gives up and leaves the teacher at the
 * in-panel camera button. */
const CAMERA_TAP_HOLD_MS = 3000;

export function AssessmentView() {
  const { w, classroom, assessments, students, save, busy, aiReady, go } = useTeacher();
  const params = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null),
    [query, setQuery] = useState(""),
    [subject, setSubject] = useState("All subjects"),
    [tab, setTab] = useState("questions"),
    [edit, setEdit] = useState<Question | null>(null),
    [responseEdit, setResponseEdit] = useState<StudentResponse | null>(null),
    // Standards by range (Ricky): tag questions [from]-[to] with one standard.
    [rangeFrom, setRangeFrom] = useState("1"),
    [rangeTo, setRangeTo] = useState(""),
    [rangeStandard, setRangeStandard] = useState(""),
    [studentFilter, setStudentFilter] = useState("all"),
    [newText, setNewText] = useState(""),
    [adding, setAdding] = useState(false),
    [reading, setReading] = useState(false),
    [readNotice, setReadNotice] = useState(""),
    [linking, setLinking] = useState<string[] | null>(null),
    // The "Edit assessment" modal (rename + points possible), and the delete
    // confirmation. editMeta holds the draft while the modal is open.
    [editMeta, setEditMeta] = useState<{ title: string; points: string } | null>(
      null,
    ),
    [deleting, setDeleting] = useState(false),
    // "Remove from this class", on a test more than one class uses.
    [leaving, setLeaving] = useState(false),
    // "Read document again" on a test that already has graded answers waits
    // here for the teacher to say the grades may go (see ConfirmReread).
    [confirmingReread, setConfirmingReread] = useState(false),
    // Writing uploads (Michael, Nov 2026): the class-set camera is the default,
    // with the one-student-at-a-time panel as the secondary option.
    [writingUpload, setWritingUpload] = useState<"class" | "single">("class");
  // "+ Add student work" (page header, every test type) opens the class-set
  // camera in ONE tap when the scan panel is mounted and ready. A tap it cannot
  // honour this instant is held for at most 3 seconds (pendingCameraTap below)
  // and otherwise never remembered. The panel reports an opener plus a live
  // readiness `state` up through `onCameraControl`; the header calls the opener
  // directly when `state === "ready"`, and otherwise navigates to the
  // student-work tab and holds the tap; only if the hold runs out is the
  // camera button brought into view. There is no stored
  // request, counter or ack to strand, replay, or inherit by the wrong test:
  // a tap that cannot open the camera within the short hold is dropped in
  // favour of navigating. (This replaces the `{ id, n }` request mechanism,
  // whose replay caused three rounds of camera bugs -- review of #222.)
  const [cameraControl, setCameraControl] = useState<
    { state: "ready" | "blocked" | "unready" | "loading"; open: () => void } | null
  >(null);
  // A header tap made while the Student-work panel is not mounted yet (the
  // test opens on Questions/Rubric) or is still loading its scan session.
  // Michael, 14 Dec 2026: tapping the camera "still drops it down" -- the tap
  // only switched tabs and scrolled to the in-panel camera button, so a second
  // tap was needed. Held for this ONE test, for at most
  // CAMERA_TAP_HOLD_MS, and only while the Student-work tab stays up; spent
  // the first time the panel reports it can open (or that it can't), so it can
  // never open the camera after a close, on another test, after a reload (a
  // ref, never stored), or seconds later out of nowhere. Not a queue: a
  // second tap replaces it.
  const pendingCameraTap = useRef<{ id: string; until: number } | null>(null);
  const autoRead = useRef<string | null>(null);
  useEffect(() => {
    setSelected(params.get("id"));
    setTab(params.get("tab") || "questions");
    // A link that names a student ("Back to student work", the one-student
    // scan's "ready to review") opens that student. On a writing test that is
    // the one-student panel: the class-set camera, the default since 17 Nov,
    // has no per-student view, so the link landed on an empty camera step.
    // Any other address (the next test, the list) is back on the camera, so
    // the one-student panel does not stick to the next writing test opened.
    setWritingUpload(params.get("student") ? "single" : "class");
  }, [params]);
  useEffect(() => {
    // Leaving the Student-work tab, or switching tests, drops a held tap.
    const held = pendingCameraTap.current;
    if (held && (tab !== "responses" || held.id !== selected)) pendingCameraTap.current = null;
  }, [tab, selected]);
  useEffect(() => {
    const held = pendingCameraTap.current;
    if (!held || !cameraControl) return;
    if (held.id !== selected || Date.now() > held.until) {
      pendingCameraTap.current = null;
      return;
    }
    if (cameraControl.state === "ready" || cameraControl.state === "blocked") {
      pendingCameraTap.current = null;
      cameraControl.open();
    } else if (cameraControl.state === "unready") {
      pendingCameraTap.current = null;
    }
  }, [cameraControl, selected]);
  // Overview's "Pick up where you left off" (lib/last-worked-on.ts): a test
  // opened on this device counts, even if nothing is saved on it.
  const openedId = params.get("id");
  const openedHere = !!openedId && w.assessments.some((a) => a.id === openedId);
  // Not one the walkthrough opened: that is not work to come back to.
  const touring = useTouring();
  const toured = useRef<string | null>(null);
  useEffect(() => {
    if (touring) toured.current = openedId;
    if (!openedId || !openedHere || toured.current === openedId) return;
    try {
      localStorage.setItem(
        LAST_WORKED_ON_KEY,
        JSON.stringify({ classId: classroom.id, assessmentId: openedId, at: new Date().toISOString() }),
      );
    } catch {}
  }, [openedId, openedHere, classroom.id, touring]);
  // Picked from the Assessment library: "skip straight to upload student
  // work" (Ricky, 27 Oct 2026), so the class-set upload is brought into view
  // -- on a phone it sits below the test's summary.
  const fromLibrary = params.get("from") === "library";
  useEffect(() => {
    if (!fromLibrary || !selected) return;
    let tries = 0;
    const id = window.setInterval(() => {
      const el = document.querySelector(".student-review-space");
      if (el || ++tries > 40) window.clearInterval(id);
      el?.scrollIntoView({ block: "start" });
    }, 50);
    return () => window.clearInterval(id);
  }, [fromLibrary, selected]);
  const a = assessments.find((x) => x.id === selected);
  // Michael, 15 Dec 2026: "why do we need both buttons? one is enough." On the
  // Student-work tab the class-set panel shows its own camera button ("Scan
  // student work") on its scan step, so the header's "+ Add student work" is
  // hidden there -- one camera button on screen at a time. It stays on every
  // other tab (one tap opens the camera), on a saved matching screen ("blocked":
  // the panel shows no camera button then, so the header is the way to add
  // pages), and in writing's one-student view (it switches back to the class
  // set). `null` on this tab means the panel is mounting: hidden, so it never
  // flashes up for a frame.
  const panelCameraShown =
    tab === "responses" &&
    !(!!a && isWritingAssessment(a) && writingUpload === "single") &&
    (cameraControl === null || cameraControl.state === "ready" || cameraControl.state === "loading");
  // The classes this test is used in (shared, or from the Assessment library).
  const usedBy = a ? classesFor(w, a) : [];
  const otherNames = usedBy.filter((c) => c.id !== classroom.id).map((c) => c.name).join(", ");
  const inClass = new Set(students.map((s) => s.id));
  const ownAnswers = a ? a.responses.filter((r) => inClass.has(r.studentId)).length : 0;
  // Questions on standards outside the assessment's list (Michael, 19 Oct):
  // said apart, no longer counted as 0 in the alignment.
  const offList = a ? offListQuestions(a) : { n: 0, m: 0 };
  const catalog = a ? catalogFor(w, a.grade, a.framework) : [];
  const documents = a
    ? a.assignmentUploadIds?.length
      ? a.assignmentUploadIds
      : a.uploadIds
    : [];
  const suggestions = a ? alignmentSuggestions(a, catalog) : [];
  const clearQuestions =
    a?.questions.filter(
      (q) =>
        !q.verified &&
        !q.excluded &&
        q.standard &&
        q.skill &&
        q.confidence >= 90 &&
        q.alignment >= 80 &&
        q.level === "On grade" &&
        a.targetStandards.includes(q.standard) &&
        // Never the AI's unchecked second choice (it also has no score).
        !isSecondChoice(q),
    ) || [];
  async function saveAssessment(changed: Assessment, message: string) {
    // The first work on a test sets its date given, whichever way it came in
    // (typed answers and writing scores too): its evidence is dated by it.
    const before = w.assessments.find((x) => x.id === changed.id);
    const next = withRecordedDate(w.students, withFirstWorkDated(before, changed));
    return save(
      {
        ...w,
        assessments: w.assessments.map((x) => (x.id === next.id ? next : x)),
        students: reconcileEvidence(w.students, next),
      },
      message,
    );
  }
  /** Tag questions [from]-[to] with one standard, then set up for the next
   * range (Ricky's "1-5 are this, 6-10 are that"). */
  async function applyRange() {
    const from = parseInt(rangeFrom, 10);
    const to = parseInt(rangeTo, 10);
    if (!a || !rangeStandard || !Number.isFinite(from) || !Number.isFinite(to)) return;
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const n = activeQuestions(a).filter((q) => q.number >= lo && q.number <= hi).length;
    if (!n) {
      toast.error("No questions in that range.");
      return;
    }
    const saved = await saveAssessment(
      assignStandardToRange(a, from, to, rangeStandard),
      "Tagged " + n + (n === 1 ? " question" : " questions") + " with " + rangeStandard,
    );
    if (saved) {
      // Line up the next range to start right after this one.
      setRangeFrom(String(hi + 1));
      setRangeTo("");
      setRangeStandard("");
    }
  }
  async function readDocument(target = a, fresh = false) {
    if (!target || reading || !documents.length) return;
    setReadNotice("");
    if (!target.targetStandards.length) {
      setReadNotice(
        "Choose the intended standards on the Standards report tab, then read the document.",
      );
      return;
    }
    setReading(true);
    try {
      if (aiReady) {
        const d = await analyzeRequest({
          mode: "assignment",
          text: "",
          uploadIds: documents,
          grade: target.grade,
          subject: target.subject,
          framework: target.framework,
          targetStandards: target.targetStandards,
          freshRead: fresh,
        });
        const questions = d.result.questions as Question[];
        if (!questions.length)
          throw new Error(
            "No questions were recognized. Try a clearer scan, or add the questions manually.",
          );
        await saveAssessment(
          {
            ...target,
            questions,
            responses: [],
            source: "ai",
            status: "Needs review",
            answerKeyVerified: false,
            title:
              target.title === "Untitled assessment" && d.result.title
                ? d.result.title
                : target.title,
          },
          questions.length + " questions read from your document",
        );
        // A longer or multi-page read sometimes comes back with no standard on
        // any question. Say so plainly and point at the one-tap fix below,
        // rather than leaving a silent 0% and a locked next step.
        const untagged = questions.filter((q) => !q.standard && !q.excluded);
        if (untagged.length === questions.length && questions.length > 0)
          setReadNotice(
            "The read didn't tag these questions with a standard. Assign your intended standard to all of them below, or open a question to set it, then confirm.",
          );
      } else {
        let text = "";
        for (const id of documents) text += (await extractUploadedPdfText(id)) + "\n\n";
        const questions = makeManualQuestions(text);
        if (!questions.length)
          throw new Error(
            "No typed text was found in the document. Photographs need an AI connection to read, or you can add the questions manually.",
          );
        await saveAssessment(
          { ...target, questions, responses: [], status: "Needs review" },
          questions.length + " questions read from the PDF",
        );
      }
    } catch (e) {
      setReadNotice(
        describeFailure(e, "The document couldn’t be read."),
      );
    } finally {
      setReading(false);
    }
  }
  // A freshly uploaded assessment reads its own questions automatically so
  // the teacher never enters them a second time.
  useEffect(() => {
    if (
      a &&
      !a.questions.length &&
      documents.length > 0 &&
      a.source !== "sample" &&
      a.targetStandards.length > 0 &&
      autoRead.current !== a.id
    ) {
      autoRead.current = a.id;
      readDocument(a);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a?.id, a?.questions.length, documents.length, aiReady]);
  function exportAssessment() {
    if (!a) return;
    downloadText(
      a.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".csv",
      "Question,Text,Standard,Skill,DOK,Costa's level,Alignment,Improvement,Confidence,Grade level,Verified\n" +
        a.questions
          .map((q) =>
            [
              q.number,
              q.text,
              q.standard,
              q.skill,
              q.dok,
              costaFor(q),
              q.alignment,
              q.improvement || "",
              q.confidence,
              q.level,
              q.verified,
            ]
              .map((x) => '"' + plainCell(x).replace(/"/g, '""') + '"')
              .join(","),
          )
          .join("\n"),
      "text/csv",
    );
  }
  async function verifyQuestion() {
    if (!a || !edit) return;
    if (!edit.excluded && (!edit.standard || !edit.skill.trim())) {
      toast.error("Choose a standard and name the skill before accepting.");
      return;
    }
    const previous = a.questions.find((q) => q.id === edit.id)!;
    // Worked out once, here, from the saved question -- not on every keystroke,
    // which lost the count the moment a half-typed key had one part (#125
    // review). A count the teacher set in the box is kept as they set it.
    const saved =
      previous.answer.trim() !== edit.answer.trim() && edit.answerParts === previous.answerParts
        ? withParts(edit, partsAfterKeyEdit(previous, edit.answer))
        : edit;
    // Confirming a question settles its standard: the AI's "second choice" or
    // "not in your list" note has done its job, and a second choice becomes
    // the teacher's own pick (confirmQuestion).
    const questions = a.questions.map((q) => (q.id === edit.id ? confirmQuestion(saved) : q));
    const contentChanged =
      previous.answer !== edit.answer ||
      previous.text !== edit.text ||
      previous.passage !== edit.passage ||
      (previous.answerParts ?? 1) !== (saved.answerParts ?? 1);
    const next = {
      ...a,
      questions,
      ...(contentChanged
        ? {
            answerKeyVerified: false,
            responses: a.responses.map((r) =>
              r.questionId === edit.id
                ? { ...r, verified: false, confidence: 0 }
                : r,
            ),
          }
        : {}),
      status: questions.every((q) => q.verified || q.excluded)
        ? ("Ready" as const)
        : ("Needs review" as const),
    };
    if (await saveAssessment(next, "Your standards decision is saved"))
      setEdit(null);
  }
  async function saveResponse() {
    if (!a || !responseEdit) return;
    if (responseEdit.correct && !responseEdit.answer.trim()) {
      toast.error("Enter the student’s answer before marking it correct.");
      return;
    }
    if (!preparationGaps(a).ready) {
      toast.error("Confirm the assessment standards and answer key first.");
      return;
    }
    const r = {
      ...responseEdit,
      match: responseMatch(responseEdit),
      verified: true,
      confidence: 100,
    };
    const responses = [
      ...a.responses.filter(
        (x) =>
          !(x.studentId === r.studentId && x.questionId === r.questionId) &&
          x.id !== r.id,
      ),
      r,
    ];
    const next = { ...a, responses };
    if (await saveAssessment(next, "Response confirmed")) setResponseEdit(null);
  }
  // Rename the assessment and set what it is worth. Points possible is optional:
  // a blank clears it (back to percentage-only). A non-empty title is required.
  async function saveMeta() {
    if (!a || !editMeta) return;
    // Standards-Based: every question is locked at 4 points, so there is no
    // total to set -- only the name changes.
    if (gradingModeOf(a) === "sbg") {
      const renamed = editMeta.title.trim().slice(0, 200);
      if (!renamed) {
        toast.error("Give the assessment a name.");
        return;
      }
      if (
        await save(
          { ...w, assessments: w.assessments.map((x) => (x.id === a.id ? { ...a, title: renamed } : x)) },
          "Assessment updated",
        )
      )
        setEditMeta(null);
      return;
    }
    // Trim to the database's 1-200 char limit so a long name can never fail the
    // save with assessments_title_check.
    const title = editMeta.title.trim().slice(0, 200);
    if (!title) {
      toast.error("Give the assessment a name.");
      return;
    }
    // Decimals are kept (2.5 stays 2.5). A new total is split evenly across
    // the questions, replacing any per-question points; an unchanged total
    // leaves them alone (editAssessmentMeta).
    const points = parsePointsTotal(editMeta.points);
    if (points === null) {
      toast.error("Points possible must be a number above zero (2.5 is fine), or blank.");
      return;
    }
    const next = editAssessmentMeta(a, title, points);
    if (
      await save(
        { ...w, assessments: w.assessments.map((x) => (x.id === a.id ? next : x)) },
        "Assessment updated",
      )
    )
      setEditMeta(null);
  }
  // Delete the assessment and everything derived from it, then remove its
  // uploaded pages from storage. See deleteAssessment for exactly what goes.
  /** "Remove from this class" (review of #202): the other classes keep it. */
  async function removeHere() {
    if (!a) return;
    const out = removeFromClass(w, a.id, classroom.id);
    if (!out) return;
    if (await save(out.workspace, "“" + a.title + "” removed from " + classroom.name)) {
      setLeaving(false);
      setSelected(null);
      go("/assessments");
      const { failed: kept, keptInScan } = await deleteUploads(out.uploadIds);
      if (kept)
        toast.error(kept + (kept === 1 ? " scanned page" : " scanned pages") + " couldn't be deleted just now. They'll be removed automatically.");
      if (keptInScan) toast.warning(keptInScanMessage(keptInScan));
    }
  }
  async function removeAssessment() {
    if (!a) return;
    const { workspace, uploadIds } = deleteAssessment(w, a.id);
    if (await save(workspace, "“" + a.title + "” was deleted")) {
      setDeleting(false);
      setSelected(null);
      go("/assessments");
      // Its own scan in progress goes with it: a scan of a deleted test can
      // never be saved, and left behind it would keep the test's photos
      // (review of #189). Only this test's: another test's scan may share a
      // file and is never touched.
      await clearClassScanSession(a.id);
      const { failed: kept, keptInScan } = await deleteUploads(uploadIds);
      if (kept)
        toast.error(
          kept +
            (kept === 1 ? " scanned page" : " scanned pages") +
            " couldn't be deleted just now. They'll be removed automatically.",
        );
      if (keptInScan) toast.warning(keptInScanMessage(keptInScan));
    }
  }
  // The share dialog (review of #191): a class graded the same way as this
  // test, or one it is already in.
  const sharesWith = (c: Classroom) =>
    !!a && (c.id === a.classId || (a.classIds || []).includes(c.id) || classGradingMode(w, c) === gradingModeOf(a));
  const otherModeClasses = w.classes.filter((c) => !sharesWith(c)).length;
  const filtered = assessments.filter(
    (x) =>
      (subject === "All subjects" || x.subject === subject) &&
      x.title.toLowerCase().includes(query.toLowerCase()),
  );
  // The walkthrough opens a ready sample test, never one of the teacher's own:
  // opening those can start an AI read (lib/onboarding.ts).
  const tourTest = filtered.find((x) => x.source === "sample" && preparationGaps(x).ready)?.id;
  return (
    <>
      {!a ? (
        <>
          <PageTitle
            eyebrow="EVERY QUESTION TELLS A STORY"
            title="Assessments"
            description="Keep each assessment, its answer key, and student work together."
          >
            <Action onClick={() => go("/scan")}>
              <Plus size={17} />
              New assessment
            </Action>
          </PageTitle>
          <div className="filter-bar">
            <label className="search-box">
              <Search size={17} />
              <input
                aria-label="Search assessments"
                placeholder="Find an assessment…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <Pick
              label="Filter subject"
              value={subject}
              onChange={setSubject}
              options={["All subjects", "Math", "ELA", "Mixed"]}
            />
            <span className="result-count">{filtered.length} assessments</span>
          </div>
          <div className="panel assignment-directory">
            {filtered.map((item) => {
              const prep = preparationGaps(item),
                next = assignmentNextStep(item);
              return (
                <button
                  className="assignment-list-row"
                  key={item.id}
                  data-tour={item.id === tourTest ? "open-test" : undefined}
                  onClick={() => go(next.href)}
                >
                  <span className="document-icon">
                    <FileText size={22} />
                  </span>
                  <div className="assignment-row-copy">
                    <h2>{item.title}</h2>
                    <p>
                      {item.subject}
                      {elaAreaLabel(item.elaArea)
                        ? " · " + elaAreaLabel(item.elaArea)
                        : ""}{" "}
                      · {gradeLabel(item.grade, item.subject)} ·{" "}
                      {item.questions.length} questions · {item.framework}
                    </p>
                    <span className="assignment-row-detail">
                      {!item.questions.length
                        ? "Awaiting questions"
                        : alignment(item) === null
                          ? "Alignment —"
                          : alignment(item) + "% alignment"} ·{" "}
                      {preparationGaps(item).keyConfirmed
                        ? questionsToReview(item) > 0
                          ? "Key confirmed · " + questionsToReview(item) + " to review"
                          : "Key confirmed"
                        : "Key needed"} ·{" "}
                      {new Set(item.responses.map((response) => response.studentId)).size} students
                    </span>
                  </div>
                  <div className="assignment-row-next">
                    <Pill tone={prep.ready ? "green" : "amber"}>
                      {prep.ready ? "Ready for student work" : "Needs setup"}
                    </Pill>
                    <span>
                      {next.label}
                      <ArrowRight size={16} />
                    </span>
                  </div>
                </button>
              );
            })}
            {!filtered.length && (
              <EmptyState
                title={
                  query
                    ? "No matching assessments"
                    : "Add your first assessment"
                }
                description="Upload an assessment or paste questions to begin."
              >
                <Action onClick={() => go("/scan")}>
                  New assessment
                  <ArrowRight size={16} />
                </Action>
              </EmptyState>
            )}
          </div>
        </>
      ) : (
        <>
          <button className="back-link" onClick={() => go("/assessments")}>
            <ArrowLeft size={16} />
            All assessments
          </button>
          <PageTitle
            eyebrow={
              a.subject.toUpperCase() +
              (elaAreaLabel(a.elaArea)
                ? " · " + elaAreaLabel(a.elaArea).toUpperCase()
                : "") +
              " · " +
              gradeLabel(a.grade, a.subject).toUpperCase() +
              " · " +
              a.framework.toUpperCase()
            }
            title={a.title}
            description={
              a.source === "sample"
                ? "An illustrative assessment with fictional student responses."
                : a.source === "ai"
                  ? "AI suggestions are ready for your professional review."
                  : isWritingAssessment(a)
                    ? "Check the rubric, then add each student’s writing."
                    : "Review the questions, then connect them to your standards."
            }
          >
            <Action
              variant="secondary"
              onClick={() =>
                setEditMeta({
                  title: a.title,
                  points: String(totalPoints(a)),
                })
              }
            >
              <Pencil size={16} />
              Edit
            </Action>
            <Action
              variant="secondary"
              onClick={() => go("/scan?assessment=" + a.id)}
            >
              <Upload size={16} />
              Upload revision
            </Action>
            <Action variant="secondary" onClick={exportAssessment}>
              <Download size={16} />
              Export report
            </Action>
            {usedBy.length > 1 && (
              <Action variant="secondary" onClick={() => setLeaving(true)}>
                <Users size={16} />
                Remove from this class
              </Action>
            )}
            <Action variant="secondary" onClick={() => setDeleting(true)}>
              <Trash2 size={16} />
              Delete
            </Action>
            {/* Last in the row: when it hides on Student work, nothing slides
                under the finger that just tapped it (review, 15 Dec 2026). */}
            {!panelCameraShown && (
            <Action
              onClick={() => {
                // Act now, or just navigate -- never remember (review of #222).
                // The Student-work tab holds the class-set panel for every
                // subject (writing's ClassScanPanel here, math/reading's inside
                // StudentResponseReview). When that panel is already mounted and
                // can open the camera now, open it THIS instant through the opener
                // it handed up -- the same shutter its own "Scan student work"
                // opens. That is both "ready" (on the scan step) AND "blocked" (a
                // saved matching screen is up): adding pages no longer throws the
                // matching away (the four add/undo paths preserve it), so a
                // teacher mid-match scans in ONE tap like everyone else, rather
                // than being bounced to a scroll (Michael: the top button "still
                // doesn't work" because it only scrolled). Otherwise ("unready" or
                // "loading") switch to the Student-work tab, holding this one tap
                // for up to 3 seconds so the camera opens once the panel is ready
                // (pendingCameraTap). Past that the panel is brought into view
                // and the tap is dropped in favour of navigating, never queued
                // or replayed onto a later screen or the wrong test.
                if (isWritingAssessment(a)) setWritingUpload("class");
                if (cameraControl?.state === "ready" || cameraControl?.state === "blocked") {
                  pendingCameraTap.current = null;
                  cameraControl.open();
                  return;
                }
                // Not openable this instant: hold this one tap briefly (see
                // pendingCameraTap) so the camera opens as soon as the panel
                // mounts and its session loads, instead of a second tap. Only
                // if the hold runs out unopened is she scrolled to the in-panel
                // camera button (bringPanelIntoView).
                // Bring the panel into view -- ONLY when the held tap runs out
                // without opening the camera (a session slower than the hold).
                // Michael, 15 Dec 2026, on the live one-tap fix: the top button
                // "still scrolls down, but now opens it" -- the scroll ran at
                // once, under the camera, so closing it left him at the bottom.
                // Targets the in-panel camera button when the panel is on its
                // scan step, otherwise the matching screen, falling back to the
                // tab strip; retries briefly in case the panel is still mounting.
                const bringPanelIntoView = () => {
                let tries = 0;
                const id = window.setInterval(() => {
                  const cam = document.querySelector(".class-scan-panel .guided-primary");
                  if (cam) {
                    cam.scrollIntoView({ behavior: "smooth", block: "center" });
                    window.clearInterval(id);
                    return;
                  }
                  const tabs = document.querySelector(".assessment-tabs");
                  // A saved matching screen is up (no scan-step camera button):
                  // scroll the tab strip to the top so her matched pages below
                  // it come into view.
                  if (tabs && document.querySelector(".class-scan-groups")) {
                    tabs.scrollIntoView({ behavior: "smooth", block: "start" });
                    window.clearInterval(id);
                    return;
                  }
                  if (++tries > 40) {
                    tabs?.scrollIntoView({ behavior: "smooth", block: "start" });
                    window.clearInterval(id);
                  }
                }, 50);
                };
                // Any touch, click or key press after this tap -- the in-panel
                // camera button, a file picker, a tab, closing a camera she
                // opened herself -- means the teacher has taken over, so the
                // hold is dropped then (review: tapping the in-panel button and
                // closing the camera inside the window used to be followed by
                // the held tap reopening it). Added during this click, so this
                // tap's own pointerdown has already passed.
                if (a) {
                  const hold = { id: a.id, until: Date.now() + CAMERA_TAP_HOLD_MS };
                  pendingCameraTap.current = hold;
                  const drop = () => {
                    if (pendingCameraTap.current === hold) pendingCameraTap.current = null;
                    document.removeEventListener("pointerdown", drop, true);
                    document.removeEventListener("keydown", drop, true);
                  };
                  document.addEventListener("pointerdown", drop, true);
                  document.addEventListener("keydown", drop, true);
                  window.setTimeout(() => {
                    // Still held at the deadline: the panel never got ready in
                    // time. Fall back to showing her the in-panel camera
                    // button. Spent (opened) or dropped (she touched the page)
                    // means no scroll.
                    const unspent = pendingCameraTap.current === hold;
                    drop();
                    if (unspent) bringPanelIntoView();
                  }, CAMERA_TAP_HOLD_MS);
                } else bringPanelIntoView();
                // The tab strip switches tabs in local state only, so the URL
                // can already say Student work while Rubric/Questions shows;
                // set the tab directly so the skipped navigation below still
                // brings the panel up (review: the tap used to do nothing then).
                setTab("responses");
                const u = new URL(window.location.href);
                u.searchParams.set("tab", "responses");
                // Only navigate if this actually changes the address. `go` to
                // the same path is a history pushState (lib/navigate.ts), so a
                // teacher who taps this twice -- or taps it while already on
                // the Student-work tab -- used to stack up Back presses that
                // each land on the same screen. On Android, Back is how you
                // leave a page, so that reads as this button having broken it.
                const here =
                  window.location.pathname + window.location.search + window.location.hash;
                const target = u.pathname + u.search + u.hash;
                if (target !== here) go(target);
              }}
              // Disabled only when the test isn't set up yet (main's
              // pre-existing behaviour). A saved matching screen does NOT disable
              // it and no longer only scrolls: the tap opens the camera in one
              // tap, and the pages scanned there are added to the matching
              // without discarding it (keep-matching work).
              disabled={!preparationGaps(a).ready}
            >
              <Plus size={16} />
              Add student work
            </Action>
            )}
          </PageTitle>
          <AlertDialog open={leaving} onOpenChange={(v) => !v && setLeaving(false)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove “{a.title}” from {classroom.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  {classroom.name}’s answers to this test
                  {ownAnswers ? " (" + ownAnswers + (ownAnswers === 1 ? " answer" : " answers") + ")" : ""}, their scanned
                  pages and what the test added to their reports are removed. {otherNames} keep
                  {usedBy.length - 1 === 1 ? "s" : ""} the test and all of
                  {usedBy.length - 1 === 1 ? " its" : " their"} students’ work.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Keep it in {classroom.name}</AlertDialogCancel>
                <AlertDialogAction className="action danger" disabled={busy} onClick={removeHere}>
                  Remove from {classroom.name}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Modal
            open={!!editMeta}
            onClose={() => setEditMeta(null)}
            title="Edit assessment"
            description="Rename it, and set what the whole test is worth."
          >
            {editMeta && (
              <form
                className="form-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveMeta();
                }}
              >
                <label className="block-label">
                  Assessment name
                  <input
                    value={editMeta.title}
                    autoFocus
                    onChange={(e) =>
                      setEditMeta({ ...editMeta, title: e.target.value })
                    }
                  />
                </label>
                {gradingModeOf(a) === "sbg" ? (
                  <p className="field-help">
                    Standards-Based: every question is worth {SBG_QUESTION_POINTS} points
                    ({pointsText(totalPoints(a))} in all). This is set when the test is
                    created and can&rsquo;t be changed.
                  </p>
                ) : (<>
                <label className="block-label">
                  Points possible (optional)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="e.g. 20"
                    value={editMeta.points}
                    onChange={(e) =>
                      setEditMeta({ ...editMeta, points: e.target.value })
                    }
                  />
                </label>
                <p className="field-help">
                  Scores show both ways — 90% and 18/20. A new total is split evenly
                  across the questions; to make one question worth more than another,
                  set its points in the question list.
                </p>
                </>)}
                <Action type="submit" disabled={busy || !editMeta.title.trim()}>
                  <Check size={16} />
                  Save assessment
                </Action>
              </form>
            )}
          </Modal>
          <ConfirmReread
            assessment={a}
            open={confirmingReread}
            onCancel={() => setConfirmingReread(false)}
            onConfirm={() => {
              setConfirmingReread(false);
              readDocument(a, true);
            }}
          />
          <AlertDialog
            open={deleting}
            onOpenChange={(v) => !v && setDeleting(false)}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete “{a.title}”?</AlertDialogTitle>
                {usedBy.length > 1 && (
                  <p className="delete-shared-warning" role="alert">
                    Used by {usedBy.length} classes ({usedBy.map((c) => c.name).join(", ")}) — deleting it deletes
                    every class’s student work. To take it out of {classroom.name} only, use Remove from this class.
                  </p>
                )}
                <AlertDialogDescription>
                  This permanently deletes the assessment, its questions, every
                  student’s answers and the evidence those answers produced, and
                  all of its scanned pages. Your students and your other
                  assessments stay. This can’t be undone — export a copy from
                  “Export report” or Settings first if you need one.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>
                  Keep assessment
                </AlertDialogCancel>
                <AlertDialogAction
                  className="action danger"
                  disabled={busy}
                  onClick={removeAssessment}
                >
                  Delete assessment
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {/* A writing test is rubric-scored, not key-graded (Michael, 2 Dec
              2026): it showed the math summary -- alignment, questions to
              review, answer key -- which a writing test has none of. Show the
              rubric, how many essays are scored, and how many pages are in. */}
          <div className="assignment-status-bar">
            {isWritingAssessment(a) ? (
              <>
                <div>
                  <span>Rubric traits</span>
                  <strong>{rubricDimensions(a).length}</strong>
                </div>
                <div>
                  <span>Students scored</span>
                  <strong>{students.filter((s) => writingScored(a, s.id)).length}</strong>
                  {students.some((s) => writingConfirmed(a, s.id)) && (
                    <small className="off-list-note">
                      {students.filter((s) => writingConfirmed(a, s.id)).length} confirmed by you
                    </small>
                  )}
                </div>
                <div>
                  <span>Pages added</span>
                  {/* This class's students only, like "Student work" below. */}
                  <strong>
                    {students.reduce((n, s) => n + (a.studentUploadIds?.[s.id]?.length || 0), 0)}
                  </strong>
                </div>
              </>
            ) : (
              <>
                <div>
                  <span>Standards alignment</span>
                  <strong title={alignment(a) === null ? "No AI alignment score yet" : undefined}>
                    {alignment(a) === null ? "—" : alignment(a) + "%"}
                  </strong>
                  {offList.n > 0 && (
                    <small className="off-list-note">
                      {offList.n} of {offList.m} questions use standards outside your list
                    </small>
                  )}
                </div>
                <div>
                  <span>Questions to review</span>
                  <strong>
                    {a.questions.filter((q) => !q.verified && !q.excluded).length}
                  </strong>
                </div>
                <div>
                  <span>Answer key</span>
                  <strong>
                    {preparationGaps(a).keyConfirmed ? "Confirmed" : "Check key"}
                  </strong>
                </div>
                <div>
                  <span>Student work</span>
                  <strong>
                    {/* This class's students only: a test used in more than one
                        class (the share dialog, the Assessment library) holds
                        every class's work, and Class B was told "24 added" for
                        the first class's 24. */}
                    {new Set(a.responses.filter((r) => students.some((s) => s.id === r.studentId)).map((r) => r.studentId)).size} added
                  </strong>
                </div>
              </>
            )}
          </div>
          {/* How this test is graded (lib/grading-mode.ts): switchable any
              time, and switching changes no stored grade. */}
          <div className="grading-mode-row">
            <span>Grading</span>
            {/* Shown, not switched: the mode is chosen once, when the test is
                set up (Ricky, 20 Oct 2026). */}
            <strong className="grading-mode-shown">{gradingModeLabel(a)}</strong>
          </div>
          {/* The day this test was given (lib/school-year.ts): set to the day
              its class set was graded, editable here. The class super grid
              splits the year by it. */}
          {classesFor(w, a).map((c, _, using) => (
            <label className="date-given-row" key={c.id}>
              <span>Date given{using.length > 1 ? " to " + c.name : ""}</span>
              <input
                type="date"
                aria-label={"Date given" + (using.length > 1 ? " to " + c.name : "")}
                value={dateGivenOf(a, c.id)}
                max={localDateString()}
                disabled={busy}
                onChange={(e) => {
                  const day = e.target.value;
                  if (!isDateString(day) || day === dateGivenOf(a, c.id)) return;
                  // Its evidence is dated by this day, so it moves with it.
                  void saveAssessment(
                    withClassDate(a, c.id, day, using.length > 1),
                    "Date given" + (using.length > 1 ? " to " + c.name : "") + " set to " + dayOf(day).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }),
                  );
                }}
              />
              {!hasDateGiven(a, c.id) && <small>Not recorded yet: this is the day the test was created.</small>}
              {using.length > 1 && hasDateGiven(a, c.id) && !isDateString(a.classDates?.[c.id]) && (
                <small>The test&rsquo;s date. Change it if this class took it another day.</small>
              )}
            </label>
          ))}
          {w.classes.length > 1 && (
            <div className="linked-classes">
              <Users size={14} />
              <span>Used in</span>
              {classesFor(w, a).map((c) => (
                <Pill key={c.id} tone={c.id === a.classId ? "green" : "neutral"}>
                  {c.name}
                </Pill>
              ))}
              <button
                className="text-link"
                onClick={() =>
                  setLinking(classesFor(w, a).map((c) => c.id))
                }
              >
                Change
                <ArrowRight size={14} />
              </button>
            </div>
          )}
          {(a.assignmentUploadIds || a.uploadIds).length > 0 && (
            <div className="source-documents">
              <span>Source documents</span>
              {(a.assignmentUploadIds || a.uploadIds).map((id, i) => (
                <a
                  key={id}
                  href={"/api/uploads/" + id}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileText size={14} />
                  Document {i + 1}
                  <ArrowUpRight size={13} />
                </a>
              ))}
            </div>
          )}
          {isWritingAssessment(a) ? (
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="page-tabs assessment-tabs">
                <TabsTrigger value="questions">1. Rubric</TabsTrigger>
                <TabsTrigger value="responses">2. Student writing</TabsTrigger>
                <TabsTrigger value="analysis">Class analysis</TabsTrigger>
              </TabsList>
              <TabsContent value="questions">
                <WritingRubricPanel assessment={a} onSave={saveAssessment} />
                {/* A narrative is the student's own story, not writing about one. */}
                {(a.genre !== "narrative" || a.passage) && <PassagePanel key={a.id} assessment={a} onSave={saveAssessment} />}
              </TabsContent>
              <TabsContent value="responses">
                {writingUpload === "class" ? (
                  // The writing class set runs on the SAME class-scan machinery
                  // as a math/reading test (camera, name match, scan session,
                  // resume, page reservations, the matching-screen pile edits);
                  // only grading branches to the rubric path (review of PR #218).
                  <ClassScanPanel
                    key={a.id}
                    assessment={a}
                    onUseSingle={() => setWritingUpload("single")}
                    onCameraControl={setCameraControl}
                  />
                ) : (
                  <WritingReview
                    assessment={a}
                    students={students}
                    onSave={saveAssessment}
                    onUseClassSet={() => setWritingUpload("class")}
                  />
                )}
              </TabsContent>
              <TabsContent value="analysis">
                <WritingTraitGrid
                  assessment={a}
                  students={students}
                  go={go}
                  reteachStandards={new Set(catalog.map((s) => s.code))}
                />
                <WritingClassPanel assessment={a} students={students} go={go} />
              </TabsContent>
            </Tabs>
          ) : (
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="page-tabs assessment-tabs" data-tour="test-tabs">
              <TabsTrigger value="questions">1. Assessment review</TabsTrigger>
              <TabsTrigger value="key" data-tour="tab-key">2. Answer key</TabsTrigger>
              <TabsTrigger value="responses" data-tour="tab-work">3. Student work</TabsTrigger>
              <TabsTrigger value="coverage">Standards report</TabsTrigger>
              <TabsTrigger value="analysis">Class analysis</TabsTrigger>
            </TabsList>
            <TabsContent value="questions">
              {usesPassage(a) && (
                <PassagePanel key={a.id} assessment={a} onSave={saveAssessment} />
              )}
              {!a.targetStandards.length && (
                <div className="review-notice">
                  <Target size={18} />
                  <p>
                    Choose the intended standards to measure this assessment’s
                    alignment.
                  </p>
                  <button
                    className="text-link"
                    onClick={() => setTab("coverage")}
                  >
                    Choose standards
                    <ArrowRight size={16} />
                  </button>
                </div>
              )}
              {reading && (
                <div className="read-document-status" role="status">
                  <LoaderCircle className="spin" size={18} />
                  <p>
                    Reading the questions from your document. This takes a
                    moment for a multi-page assessment.
                  </p>
                </div>
              )}
              {readNotice && (
                <div className="review-notice" role="alert">
                  <AlertCircle size={18} />
                  <p>{readNotice}</p>
                  {!a.targetStandards.length && (
                    <button
                      className="text-link"
                      onClick={() => setTab("coverage")}
                    >
                      Choose standards
                      <ArrowRight size={16} />
                    </button>
                  )}
                </div>
              )}
              {a.targetStandards.length > 0 &&
                questionsMissingStandard(a).length > 0 && (
                  <div className="review-notice" role="alert">
                    <Target size={18} />
                    <p>
                      {questionsMissingStandard(a).length} question
                      {questionsMissingStandard(a).length === 1 ? "" : "s"} came
                      back without a standard, so the student-work step is
                      waiting. Assign one of your intended standards to all of
                      them, or open a question to set its own.
                    </p>
                    <div className="review-heading-actions">
                      {a.targetStandards.map((code) => (
                        <Action
                          key={code}
                          variant="secondary small"
                          disabled={busy}
                          onClick={() =>
                            saveAssessment(
                              assignStandardToUntagged(a, code),
                              "Assigned " +
                                code +
                                " to " +
                                questionsMissingStandard(a).length +
                                " untagged question" +
                                (questionsMissingStandard(a).length === 1 ? "" : "s"),
                            )
                          }
                        >
                          Assign {code} to untagged
                        </Action>
                      ))}
                    </div>
                  </div>
                )}
              {catalog.length > 0 && activeQuestions(a).length > 1 && (
                <div className="range-assign">
                  <span className="range-assign-label">
                    Tag a block of questions with one standard
                  </span>
                  <div className="range-assign-row">
                    <label>
                      From Q
                      <input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={rangeFrom}
                        onChange={(e) => setRangeFrom(e.target.value)}
                        aria-label="First question in the range"
                      />
                    </label>
                    <label>
                      to Q
                      <input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={rangeTo}
                        onChange={(e) => setRangeTo(e.target.value)}
                        aria-label="Last question in the range"
                      />
                    </label>
                    <Pick
                      label="Standard for this block"
                      value={rangeStandard}
                      onChange={setRangeStandard}
                      options={[
                        { value: "", label: "Choose a standard" },
                        ...catalog.map((s) => ({ value: s.code, label: s.code + " · " + s.title })),
                      ]}
                    />
                    <Action
                      variant="secondary small"
                      disabled={busy || !rangeStandard || !rangeFrom.trim() || !rangeTo.trim()}
                      onClick={applyRange}
                    >
                      Apply
                    </Action>
                  </div>
                  <span className="range-assign-hint">
                    Do each block, then “Looks good — confirm all” to the answer key.
                  </span>
                </div>
              )}
              <div className="panel report-table measures-table">
                <SectionTitle
                  title="Check what each question measures"
                  description="Confirm the suggestions that fit. Open a question to adjust its standard or reasoning."
                >
                  <div className="review-heading-actions">
                    {/* The speed lane: one action confirms every question,
                        strong or not. Red ones are a suggestion to look at,
                        not a gate the teacher has to open one by one. */}
                    {activeQuestions(a).some((q) => !q.verified && q.standard) && (
                      <Action
                        disabled={busy}
                        onClick={async () => {
                          const { assessment: next, confirmed, missingStandard, secondChoice } =
                            confirmAllQuestions(a);
                          const saved = await saveAssessment(
                            next,
                            confirmed +
                              (confirmed === 1 ? " question" : " questions") +
                              " confirmed" +
                              (secondChoice
                                ? " · " + secondChoice + " are the AI's second choice — open each to check"
                                : "") +
                              (missingStandard
                                ? " · " + missingStandard + " still need a standard"
                                : ""),
                          );
                          if (saved && !missingStandard && next.status === "Ready")
                            setTab("key");
                        }}
                      >
                        <CheckCheck size={16} />
                        Looks good — confirm all
                      </Action>
                    )}
                    {clearQuestions.length > 0 && (
                      <Action
                        variant="secondary small"
                        disabled={busy}
                        onClick={async () => {
                          const ids = new Set(clearQuestions.map((q) => q.id));
                          const questions = a.questions.map((q) =>
                            ids.has(q.id) ? confirmQuestion(q) : q,
                          );
                          const allReviewed = questions.every(
                            (q) => q.verified || q.excluded,
                          );
                          const saved = await saveAssessment(
                            {
                              ...a,
                              questions,
                              status: allReviewed ? "Ready" : "Needs review",
                            },
                            clearQuestions.length +
                              " aligned questions confirmed",
                          );
                          // Ricky asked not to be left on a finished step hunting
                          // for the next tab. Once every question is reviewed, the
                          // answer key is the next thing to do, so go straight
                          // there.
                          if (saved && allReviewed) setTab("key");
                        }}
                      >
                        <CheckCheck size={16} />
                        Confirm {clearQuestions.length} clear matches
                      </Action>
                    )}
                    {documents.length > 0 && (
                      <Action
                        variant="secondary small"
                        disabled={reading || busy}
                        onClick={() =>
                          gradesClearedByReread(a).answers > 0
                            ? setConfirmingReread(true)
                            : readDocument(a, a.questions.length > 0)
                        }
                      >
                        {reading ? (
                          <LoaderCircle className="spin" size={15} />
                        ) : (
                          <ScanLine size={15} />
                        )}
                        {a.questions.length
                          ? "Read document again"
                          : "Read questions from document"}
                      </Action>
                    )}
                    <Action
                      variant="secondary small"
                      onClick={() => setAdding(true)}
                    >
                      <Plus size={15} />
                      Add questions
                    </Action>
                  </div>
                </SectionTitle>
                {a.questions.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Question</TableHead>
                        <TableHead>Skill & standard</TableHead>
                        <TableHead>Depth</TableHead>
                        <TableHead>Alignment</TableHead>
                        <TableHead>Review</TableHead>
                        <TableHead>Points</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {a.questions.map((q) => (
                        <TableRow
                          className={q.excluded ? "excluded" : ""}
                          key={q.id}
                        >
                          <TableCell>
                            <button
                              className="question-cell"
                              onClick={() => setEdit({ ...q })}
                            >
                              <span className="question-number">
                                {String(q.number).padStart(2, "0")}
                              </span>
                              <span>{q.text}</span>
                              {/* On a phone the alignment column is off to the
                                  side of a scrolling table; the speed lane's
                                  green/red shows under the question instead. */}
                              {!q.excluded && (
                                <span
                                  className={
                                    "align-inline " +
                                    (alignmentIsStrong(q) ? "align-strong" : "align-weak-score")
                                  }
                                >
                                  {!q.verified && isSecondChoice(q)
                                    ? "Not scored · AI’s 2nd choice — check"
                                    : questionAlignment(q) === null
                                      ? "You chose it"
                                      : questionAlignment(q) + "%"}
                                </span>
                              )}
                            </button>
                          </TableCell>
                          <TableCell>
                            <strong className="cell-title">
                              {q.skill || "Choose a skill"}
                            </strong>
                            <span className="cell-meta">
                              {q.standard || "Not assigned"}
                            </span>
                            {!q.verified && isSecondChoice(q) && (
                              <Pill tone="amber">AI&rsquo;s 2nd choice — check</Pill>
                            )}
                          </TableCell>
                          <TableCell data-label="Depth">
                            <Pill>DOK {q.dok}</Pill>
                            <span className="cell-meta">
                              Costa {costaFor(q)}
                            </span>
                          </TableCell>
                          <TableCell data-label="Alignment">
                            {q.excluded ? (
                              <Score
                                value={questionAlignment(q)}
                                title="Assigned by you"
                              />
                            ) : !q.verified && isSecondChoice(q) ? (
                              // The AI scored its first choice, not this one:
                              // no score to show, and nothing to average.
                              <span className="align-weak">
                                <span className="cell-meta">Not scored</span>
                                <button
                                  type="button"
                                  className="align-strengthen"
                                  onClick={() => setEdit({ ...q })}
                                >
                                  Check it
                                </button>
                              </span>
                            ) : alignmentIsStrong(q) ? (
                              <span
                                className="align-strong"
                                title={
                                  questionAlignment(q) === null
                                    ? "Assigned by you"
                                    : "Strong alignment"
                                }
                              >
                                <Check size={13} />
                                {questionAlignment(q) === null
                                  ? "You chose it"
                                  : questionAlignment(q) + "%"}
                              </span>
                            ) : (
                              <span className="align-weak">
                                <span className="align-weak-score">
                                  {questionAlignment(q)}%
                                </span>
                                <button
                                  type="button"
                                  className="align-strengthen"
                                  onClick={() => setEdit({ ...q })}
                                >
                                  Strengthen?
                                </button>
                              </span>
                            )}
                            <span className="cell-meta">{q.level}</span>
                          </TableCell>
                          <TableCell data-label="Review">
                            {q.excluded ? (
                              <Pill>Excluded</Pill>
                            ) : q.verified ? (
                              <Pill tone="green">
                                <Check size={12} />
                                Reviewed
                              </Pill>
                            ) : (
                              <Pill tone="amber">Needs review</Pill>
                            )}
                          </TableCell>
                          <TableCell data-label="Points">
                            {q.excluded ? (
                              <span className="cell-meta">—</span>
                            ) : gradingModeOf(a) === "sbg" ? (
                              // Locked at 4 on a Standards-Based test.
                              <span className="locked-points" title="Every question is out of 4 on a Standards-Based test">
                                {SBG_QUESTION_POINTS}
                              </span>
                            ) : (
                              <QuestionPoints
                                key={q.id + ":" + questionPoints(a, q)}
                                value={questionPoints(a, q)}
                                number={q.number}
                                disabled={busy}
                                onChange={(points) =>
                                  saveAssessment(
                                    setQuestionPoints(a, q.id, points),
                                    "Q" + q.number + " is worth " + pointsText(points) +
                                      (points === 1 ? " point" : " points"),
                                  )
                                }
                              />
                            )}
                          </TableCell>
                          <TableCell>
                            <button
                              className="icon-button"
                              aria-label={"Review question " + q.number}
                              onClick={() => setEdit({ ...q })}
                            >
                              <ArrowUpRight size={18} />
                            </button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState
                    title={
                      reading
                        ? "Reading your document…"
                        : documents.length
                          ? "The questions haven’t been read yet"
                          : "Add questions to start reviewing"
                    }
                    description={
                      documents.length
                        ? "Your document is saved. Read the questions from it, or paste them manually."
                        : "Paste the questions, or upload a revised assessment."
                    }
                  >
                    {documents.length > 0 && (
                      <Action
                        disabled={reading || busy}
                        onClick={() =>
                          gradesClearedByReread(a).answers > 0
                            ? setConfirmingReread(true)
                            : readDocument()
                        }
                      >
                        <ScanLine size={16} />
                        Read questions from document
                      </Action>
                    )}
                    <Action
                      variant={documents.length ? "secondary" : ""}
                      onClick={() => setAdding(true)}
                    >
                      Add questions manually
                    </Action>
                  </EmptyState>
                )}
              </div>
              {activeQuestions(a).length > 0 && (
                <p className="cell-meta points-total" role="status">
                  Total: {pointsText(totalPoints(a))} point{totalPoints(a) === 1 ? "" : "s"} — the
                  sum of the questions.{" "}
                  {gradingModeOf(a) === "sbg"
                    ? "Standards-Based: every question is out of " + SBG_QUESTION_POINTS + ", and that can't be changed."
                    : <>Change a question&rsquo;s points in the list above.</>}
                </p>
              )}
              {(() => {
                // Every question reviewed and tagged, standards chosen: the
                // questions step is finished and the answer key is next. Offer
                // the move explicitly for a teacher who verified questions one
                // at a time rather than with "Confirm clear matches".
                const active = activeQuestions(a);
                const questionsReviewed =
                  active.length > 0 &&
                  a.targetStandards.length > 0 &&
                  active.every((q) => q.verified && q.standard);
                if (!questionsReviewed || preparationGaps(a).keyConfirmed)
                  return null;
                return (
                  <div className="setup-footer">
                    <span>Questions reviewed. Next, confirm your answer key.</span>
                    <Action onClick={() => setTab("key")}>
                      Continue to answer key
                      <ArrowRight size={17} />
                    </Action>
                  </div>
                );
              })()}
            </TabsContent>
            <TabsContent value="coverage">
              <div className="coverage-layout">
                <section className="panel">
                  <SectionTitle
                    title="The full standards picture"
                    description="Coverage is compared with this assessment’s intended standards."
                  />
                  {catalog.map((s) => {
                    const count = a.questions.filter(
                      (q) =>
                        !q.excluded &&
                        (q.standard === s.code || q.secondary === s.code),
                    ).length;
                    const target = a.targetStandards.includes(s.code);
                    return (
                      <div className="coverage-row" key={s.code}>
                        <Checkbox
                          aria-label={
                            "Include " + s.code + " as intended standard"
                          }
                          checked={target}
                          onCheckedChange={(v) =>
                            saveAssessment(
                              {
                                ...a,
                                targetStandards: v
                                  ? [...a.targetStandards, s.code]
                                  : a.targetStandards.filter(
                                      (c) => c !== s.code,
                                    ),
                              },
                              "Intended standards updated",
                            )
                          }
                        />
                        <div>
                          <strong>{s.title}</strong>
                          <span>{s.code}</span>
                        </div>
                        <Meter
                          value={Math.min(
                            100,
                            (count / Math.max(1, a.questions.length)) * 100,
                          )}
                          tone={count ? "green" : "orange"}
                        />
                        <span>{count} question{count === 1 ? "" : "s"}</span>
                        <Pill
                          tone={
                            !count && target
                              ? "amber"
                              : count >= 3
                                ? "green"
                                : "neutral"
                          }
                        >
                          {!target
                            ? "Optional"
                            : !count
                              ? "Missing"
                              : count === 1
                                ? "Limited"
                                : count >= 5
                                  ? "Heavy"
                                  : "Covered"}
                        </Pill>
                      </div>
                    );
                  })}
                  {!catalog.length && (
                    <EmptyState
                      title="Add your standards"
                      description="Create standards for this grade and framework to compare coverage."
                    >
                      <Action onClick={() => go("/standards")}>
                        Open standards library
                      </Action>
                    </EmptyState>
                  )}
                  {!!suggestions.length && (
                    <div className="alignment-guidance">
                      <div>
                        <Lightbulb size={19} />
                        <div>
                          <strong>Ways to improve alignment</strong>
                          <span>
                            Start with the questions that have the largest
                            effect.
                          </span>
                        </div>
                      </div>
                      {suggestions.slice(0, 6).map((suggestion) => (
                        <button
                          key={suggestion.key}
                          onClick={() => {
                            const question = a.questions.find(
                              (item) => item.id === suggestion.questionId,
                            );
                            if (question) setEdit({ ...question });
                            else setAdding(true);
                          }}
                        >
                          <span>{suggestion.title}</span>
                          <p>{suggestion.detail}</p>
                          <ArrowRight size={15} />
                        </button>
                      ))}
                      <Action
                        variant="secondary small"
                        onClick={() => go("/scan?assessment=" + a.id)}
                      >
                        <Upload size={15} />
                        Check a revised assessment
                      </Action>
                    </div>
                  )}
                </section>
                <section className="panel">
                  <SectionTitle
                    title="Cognitive demand"
                    description="Content coverage and depth are different questions."
                  />
                  {[1, 2, 3, 4].map((d, i) => {
                    const count = a.questions.filter(
                      (q) => !q.excluded && q.dok === d,
                    ).length;
                    return (
                      <div className="dok-row" key={d}>
                        <div>
                          <strong>DOK {d}</strong>
                          <span>
                            {
                              [
                                "Recall",
                                "Skill & concept",
                                "Strategic thinking",
                                "Extended reasoning",
                              ][i]
                            }
                          </span>
                        </div>
                        <Meter
                          value={
                            (count /
                              Math.max(
                                1,
                                a.questions.filter((q) => !q.excluded).length,
                              )) *
                            100
                          }
                          tone={i === 0 ? "orange" : "green"}
                        />
                        <span>{count}</span>
                      </div>
                    );
                  })}
                  <div className="demand-divider" />
                  <h3 className="demand-subtitle">
                    Costa’s Levels of Questioning
                  </h3>
                  {costasLevels.map((level, i) => {
                    const count = a.questions.filter(
                      (question) =>
                        !question.excluded &&
                        costaFor(question) === level.level,
                    ).length;
                    return (
                      <div className="dok-row" key={level.level}>
                        <div>
                          <strong>
                            Level {level.level} · {level.name}
                          </strong>
                          <span>{level.description}</span>
                        </div>
                        <Meter
                          value={
                            (count /
                              Math.max(
                                1,
                                a.questions.filter((q) => !q.excluded).length,
                              )) *
                            100
                          }
                          tone={i === 0 ? "orange" : "green"}
                        />
                        <span>{count}</span>
                      </div>
                    );
                  })}
                  <Insight>
                    Use a model-and-explain task or an error-analysis question
                    when a standard calls for reasoning.
                  </Insight>
                </section>
              </div>
            </TabsContent>
            <TabsContent value="key">
              <AnswerKeyReview
                assessment={a}
                onSave={saveAssessment}
                onConfirmed={() => setTab("responses")}
              />
            </TabsContent>
            <TabsContent value="responses">
              <StudentResponseReview
                assessment={a}
                onEdit={setResponseEdit}
                onSave={saveAssessment}
                onCameraControl={setCameraControl}
              />
            </TabsContent>
            <TabsContent value="analysis">
              {REQUIRE_CONFIRM_MATCHES && autoGradedToConfirm(a).length > 0 ? (
                <ConfirmMatchesFirst assessment={a} onSave={saveAssessment} />
              ) : REQUIRE_CONFIRM_MATCHES && answersToDecide(a).length > 0 ? (
                // Every answer is decided before the class picture is shown: an
                // undecided one is silently uncounted otherwise (#126 review).
                <DecideFirst
                  count={answersToDecide(a).length}
                  onGo={() => {
                    // Straight to the first question with a decision waiting,
                    // not the top of a long tab (#126 review: at 360x640 the
                    // teacher landed with nothing open).
                    const first = activeQuestions(a).find((q) => groupAnswers(a, q.id).some((g) => g.needsDecision));
                    if (first) openQuestionForGrading(first.id);
                    setTab("responses");
                  }}
                />
              ) : (
                <ClassAnalysisPanel assessment={a} students={students} catalog={catalog} go={go} />
              )}
            </TabsContent>
          </Tabs>
          )}
        </>
      )}
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        <SheetContent className="review-sheet">
          <SheetHeader>
            <SheetTitle>Question {edit?.number} · Review alignment</SheetTitle>
            <SheetDescription>
              Check the question, its expected answer, and the standard it
              measures.
            </SheetDescription>
          </SheetHeader>
          {edit && usedBy.length > 1 && (
            <p className="review-notice shared-edit-warning" data-tone="warn" role="note">
              This test is used by {usedBy.length} classes ({usedBy.map((c) => c.name).join(", ")}). A change here
              changes the question for all of them, and every class’s answers to it are graded against it.
            </p>
          )}
          {edit && (
            <div className="sheet-scroll form-stack">
              {edit.passage && (
                <div className="passage">
                  <span>ASSOCIATED PASSAGE</span>
                  <p>{edit.passage}</p>
                </div>
              )}
              <label>
                Question
                <textarea
                  value={edit.text}
                  onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                />
              </label>
              <details className="review-advanced">
                <summary>Reading passage & further detail</summary>
                <label>
                  Associated passage (optional)
                  <textarea
                    value={edit.passage}
                    onChange={(e) =>
                      setEdit({ ...edit, passage: e.target.value })
                    }
                    placeholder="Keep the passage connected to this question."
                  />
                </label>
              </details>
              <label>
                Answer key
                <textarea
                  value={edit.answer}
                  onChange={(e) => setEdit({ ...edit, answer: e.target.value })}
                />
              </label>
              <label>
                Answer parts
                <Pick
                  label="Answer parts"
                  value={String(edit.answerParts ?? 1)}
                  onChange={(v) => setEdit(withParts(edit, clampParts(v)))}
                  options={Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "1 (one answer)" : String(i + 1) }))}
                />
                <span className="cell-meta">
                  How many separate answers this question asks for. An answer read with a different number goes to Unsure for you.
                </span>
              </label>
              <div className="suggestion-reason">
                <span>
                  <Lightbulb size={16} />
                  {a?.source === "ai"
                    ? "AI suggestion"
                    : a?.source === "sample"
                      ? "Illustrative analysis"
                      : "Teacher analysis"}{" "}
                  · {edit.confidence}% confidence
                </span>
                <p>{edit.reasoning}</p>
              </div>
              {!edit.verified && isSecondChoice(edit) && (
                // Said here from the field, so the reason survives the
                // teacher editing the note out of the reasoning (#129 round 3).
                <div className="alignment-improvement">
                  <Lightbulb size={17} />
                  <div>
                    <strong>The AI&rsquo;s second choice — check it</strong>
                    <p>
                      The AI&rsquo;s first choice isn&rsquo;t in your standards list, so this is
                      its runner-up. It has no alignment score: the AI scored its first choice,
                      not this one. Keep it if it fits, or choose another.
                    </p>
                  </div>
                </div>
              )}
              {edit.alignment < 80 && !(!edit.verified && isSecondChoice(edit)) && (
                <div className="alignment-improvement">
                  <Lightbulb size={17} />
                  <div>
                    <strong>How to bring this closer</strong>
                    <p>
                      {edit.improvement ||
                        (a
                          ? alignmentSuggestions(a, catalog).find(
                              (item) => item.questionId === edit.id,
                            )?.detail
                          : "")}
                    </p>
                  </div>
                </div>
              )}
              <label>
                Primary standard
                <Pick
                  label="Primary standard"
                  value={edit.standard}
                  onChange={(standard) => setEdit({ ...edit, standard })}
                  options={[
                    { value: "", label: "Choose a standard" },
                    ...catalog.map((s) => ({
                      value: s.code,
                      label: s.code + " · " + s.title,
                    })),
                  ]}
                />
              </label>
              <label>
                Skill being assessed
                <input
                  value={edit.skill}
                  onChange={(e) => setEdit({ ...edit, skill: e.target.value })}
                  placeholder="e.g. Multiply using partial products"
                />
              </label>
              <details className="review-advanced">
                <summary>Secondary standard, depth & alignment</summary>
                <label>
                  Secondary standard
                  <Pick
                    label="Secondary standard"
                    value={edit.secondary}
                    onChange={(secondary) => setEdit({ ...edit, secondary })}
                    options={[
                      { value: "", label: "None" },
                      ...catalog.map((s) => ({
                        value: s.code,
                        label: s.code + " · " + s.title,
                      })),
                    ]}
                  />
                </label>
                <div className="form-grid">
                  <label>
                    Cognitive demand
                    <Pick
                      label="DOK"
                      value={String(edit.dok)}
                      onChange={(dok) => setEdit({ ...edit, dok: Number(dok) })}
                      options={["1", "2", "3", "4"]}
                    />
                  </label>
                  <label>
                    Costa’s level
                    <Pick
                      label="Costa's level"
                      value={String(costaFor(edit))}
                      onChange={(costas) =>
                        setEdit({
                          ...edit,
                          costas: Number(costas) as 1 | 2 | 3,
                        })
                      }
                      options={costasLevels.map((level) => ({
                        value: String(level.level),
                        label: `Level ${level.level} · ${level.name}`,
                      }))}
                    />
                  </label>
                  <label>
                    Instructional level
                    <Pick
                      label="Instructional level"
                      value={edit.level}
                      onChange={(level) =>
                        setEdit({ ...edit, level: level as Question["level"] })
                      }
                      options={[
                        "On grade",
                        "Below grade",
                        "Above grade",
                        "Unrelated",
                      ]}
                    />
                  </label>
                </div>
                <label>
                  Alignment · {edit.alignment}%
                  <Slider
                    aria-label="Alignment score"
                    min={0}
                    max={100}
                    step={1}
                    value={[edit.alignment]}
                    onValueChange={(v) => setEdit({ ...edit, alignment: v[0] })}
                  />
                </label>
                <label>
                  Reason for your decision
                  <textarea
                    value={edit.reasoning}
                    onChange={(e) =>
                      setEdit({ ...edit, reasoning: e.target.value })
                    }
                  />
                </label>
              </details>
              <label className="checkbox-label">
                <Checkbox
                  checked={edit.excluded}
                  onCheckedChange={(v) => setEdit({ ...edit, excluded: !!v })}
                />
                Mark not applicable / exclude from report
              </label>
              <Action disabled={busy} onClick={verifyQuestion}>
                <Check size={16} />
                Accept & save decision
              </Action>
            </div>
          )}
        </SheetContent>
      </Sheet>
      <Modal
        open={!!linking}
        onClose={() => setLinking(null)}
        title="Use this assessment in"
        description="Questions and the answer key are shared. Each class keeps its own student work and evidence."
      >
        {linking && a && (
          <div className="form-stack">
            <div className="link-classes">
              {/* One test has one mode (review of #191): only classes graded
                  the same way are offered -- plus any it is already in, so
                  it can still be taken out of them. */}
              {w.classes.filter((c) => sharesWith(c)).map((c) => (
                <label key={c.id} className={c.id === a.classId ? "locked" : ""}>
                  <Checkbox
                    checked={c.id === a.classId || linking.includes(c.id)}
                    disabled={c.id === a.classId}
                    onCheckedChange={(v) =>
                      setLinking((previous) =>
                        v
                          ? [...(previous || []), c.id]
                          : (previous || []).filter((x) => x !== c.id),
                      )
                    }
                  />
                  {c.name}
                  {c.id === a.classId && (
                    <span className="cell-meta">created here</span>
                  )}
                  {c.id !== a.classId && !assessmentFitsClass(a, c) && (
                    // Not a refusal. A teacher giving a seventh-grade test to a
                    // fourth-grade group for intervention is doing something
                    // sensible; they just need to know the standards will not
                    // line up, because the class analysis will look empty
                    // rather than broken.
                    <span className="cell-meta">
                      {c.grade === 0 ? "Kindergarten" : "Grade " + c.grade}
                      {c.framework !== a.framework ? " · " + frameworkLabel(c.framework) : ""}
                      {" — standards won’t match"}
                    </span>
                  )}
                </label>
              ))}
              {otherModeClasses > 0 && (
                <p className="field-help">
                  {otherModeClasses === 1 ? "1 other class is" : otherModeClasses + " other classes are"} graded{" "}
                  {gradingModeOf(a) === "sbg" ? "as a Percentage" : "Standards-Based"}, so{" "}
                  {otherModeClasses === 1 ? "it can't" : "they can't"} share this test. To use it in{" "}
                  {gradingModeOf(a) === "sbg" ? "a Percentage" : "a Standards-Based"} class, upload it again as a new test.
                </p>
              )}
            </div>
            <Action
              disabled={busy}
              onClick={async () => {
                const shared = shareAssessmentWith({ ...a, classIds: [] }, linking);
                const count = new Set([a.classId, ...(shared.classIds || [])]).size;
                if (
                  await saveAssessment(
                    shared,
                    "Assessment shared with " + count + (count === 1 ? " class" : " classes"),
                  )
                )
                  setLinking(null);
              }}
            >
              <Check size={16} />
              Save classes
            </Action>
          </div>
        )}
      </Modal>
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add questions"
        description="Separate each question with a blank line."
      >
        <div className="form-stack">
          <label>
            Questions
            <textarea
              className="question-paste"
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
            />
          </label>
          <Action
            disabled={!newText.trim() || busy}
            onClick={async () => {
              if (!a) return;
              const qs = makeManualQuestions(newText).map((q, i) => ({
                ...q,
                number: a.questions.length + i + 1,
              }));
              if (
                await saveAssessment(
                  {
                    ...a,
                    questions: [...a.questions, ...qs],
                    status: "Needs review",
                  },
                  "Questions added",
                )
              ) {
                setAdding(false);
                setNewText("");
              }
            }}
          >
            Add for review
            <ArrowRight size={16} />
          </Action>
        </div>
      </Modal>
      <Modal
        open={!!responseEdit}
        onClose={() => setResponseEdit(null)}
        title="Check & confirm this answer"
        description="Compare the student’s work with the answer key, then confirm your decision."
      >
        <div className="form-stack">
          {responseEdit && a && (
            <>
              <label>
                Student
                <Pick
                  label="Student"
                  value={responseEdit.studentId}
                  onChange={(studentId) => {
                    const existing = a.responses.find(
                      (r) =>
                        r.studentId === studentId &&
                        r.questionId === responseEdit.questionId,
                    );
                    setResponseEdit(
                      existing
                        ? { ...existing }
                        : {
                            ...responseEdit,
                            studentId,
                            id: crypto.randomUUID(),
                            answer: "",
                            correct: false,
                            misconception: "",
                            verified: false,
                          },
                    );
                  }}
                  options={students.map((s) => ({
                    value: s.id,
                    label: s.name,
                  }))}
                />
              </label>
              <label>
                Question
                <Pick
                  label="Question"
                  value={responseEdit.questionId}
                  onChange={(questionId) => {
                    const existing = a.responses.find(
                      (r) =>
                        r.studentId === responseEdit.studentId &&
                        r.questionId === questionId,
                    );
                    setResponseEdit(
                      existing
                        ? { ...existing }
                        : {
                            ...responseEdit,
                            questionId,
                            id: crypto.randomUUID(),
                            answer: "",
                            correct: false,
                            misconception: "",
                            verified: false,
                          },
                    );
                  }}
                  options={a.questions
                    .filter((q) => !q.excluded)
                    .map((q) => ({
                      value: q.id,
                      label: "Q" + q.number + " · " + q.text.slice(0, 55),
                    }))}
                />
              </label>
              <div className="passage">
                <p>
                  {
                    a.questions.find((q) => q.id === responseEdit.questionId)
                      ?.text
                  }
                </p>
                <strong>
                  Answer key:{" "}
                  {a.questions.find((q) => q.id === responseEdit.questionId)
                    ?.answer || "Not recorded"}
                </strong>
              </div>
              <label>
                Student’s response
                <textarea
                  value={responseEdit.answer}
                  onChange={(e) =>
                    setResponseEdit({ ...responseEdit, answer: e.target.value })
                  }
                />
              </label>
              <label>
                Answer and standard match · {responseMatch(responseEdit)}%
                <Slider
                  aria-label="Answer and standard match percentage"
                  min={0}
                  max={100}
                  step={5}
                  value={[responseMatch(responseEdit)]}
                  onValueChange={(value) =>
                    setResponseEdit({
                      ...responseEdit,
                      match: value[0],
                      correct: value[0] === 100,
                    })
                  }
                />
              </label>
              <label className="checkbox-label">
                <Checkbox
                  checked={responseEdit.correct}
                  onCheckedChange={(v) =>
                    setResponseEdit({
                      ...responseEdit,
                      correct: !!v,
                      match: v
                        ? 100
                        : responseMatch(responseEdit) === 100
                          ? 0
                          : responseMatch(responseEdit),
                    })
                  }
                />
                Response is correct
              </label>
              <label>
                Likely misconception or observation
                <textarea
                  value={responseEdit.misconception}
                  onChange={(e) =>
                    setResponseEdit({
                      ...responseEdit,
                      misconception: e.target.value,
                    })
                  }
                  placeholder="Record what you observed. Avoid diagnosing from one answer."
                />
              </label>
              <Action disabled={busy} onClick={saveResponse}>
                <Check size={16} />
                Confirm this answer
              </Action>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}

/**
 * The shared reading passage: photograph the story once, keep the text.
 *
 * A comprehension question cannot be marked honestly without the text it is
 * about -- asked "why did the character change his mind", a model holding only
 * the question and the teacher's key is guessing. The obvious fix, attaching
 * the photographed pages to every student's grading, would pay to read the same
 * story once per child. Reading it once here and carrying the text instead
 * costs a fraction of that and gives every student the whole story.
 */
// The writing rubric, viewed and edited on the assessment. Starts from the
// California default for the genre and grade; the teacher can rewrite any
// trait's descriptor or change its max here.
function WritingRubricPanel({
  assessment: a,
  onSave,
}: {
  assessment: Assessment;
  onSave: (next: Assessment, message: string) => Promise<boolean | void>;
}) {
  const { busy, aiReady } = useTeacher();
  const [draft, setDraft] = useState<RubricDimension[]>(a.rubric ?? []);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (id: string, patch: Partial<RubricDimension>) =>
    setDraft((rows) => rows.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const dirty = JSON.stringify(draft) !== JSON.stringify(a.rubric ?? []);
  const edit = applyRubricEdit(a, draft);

  // Read the teacher's own rubric (photo or PDF) into editable traits. The AI
  // suggests a matching standard per trait; nothing is scored against it until
  // the teacher reviews and saves it, so this only fills the draft below.
  async function readRubric(list: FileList | null) {
    if (!list?.length || reading) return;
    const incoming = Array.from(list).slice(0, 4);
    setReading(true);
    setNotice("");
    // Traits read earlier and not saved yet: a later failure must say they are
    // still there rather than read as if nothing was read (Michael, 3 Nov).
    const unsaved = dirty ? draft.length : 0;
    try {
      const ids: string[] = [];
      const refused: string[] = [];
      for (const raw of incoming) {
        try {
          const file = await uprightPage(raw);
          const d = await uploadFile(file);
          ids.push(d.id);
        } catch (e) {
          // That file, by name, in the server's own words -- and the others
          // still go. A photo is never reported as "This PDF".
          const reason = describeFailure(e, "it couldn’t be uploaded.");
          refused.push(uploadFailureNotice(raw.name || "Your file", reason));
          logAppEvent("api_failure", {
            message: reason,
            assessmentId: a.id,
            detail: { endpoint: "/api/uploads", method: "POST", mode: "rubric", image: raw.type.startsWith("image/"), pdf: raw.type === "application/pdf" },
          });
        }
      }
      if (!ids.length) {
        setNotice(readFailureNotice(refused.join(" "), unsaved));
        return;
      }
      let d: { result: Record<string, unknown> };
      try {
        d = await analyzeRequest({
          mode: "rubric",
          uploadIds: ids,
          grade: a.grade,
          subject: a.subject,
          framework: a.framework,
        });
      } catch (e) {
        const reason = describeFailure(e, "Your rubric couldn’t be read.");
        logAppEvent("ai_failure", { message: reason, assessmentId: a.id, detail: { mode: "rubric", kind: "error" } });
        setNotice(readFailureNotice([...refused, reason].join(" "), unsaved));
        return;
      }
      const traits = ((d.result.traits ?? []) as ReadTrait[]).filter((t) => t && typeof t.name === "string");
      if (!traits.length) {
        setNotice(
          readFailureNotice(
            [...refused, "No rubric traits could be read from that file. Try a clearer photo, or edit the traits below by hand."].join(" "),
            unsaved,
          ),
        );
        return;
      }
      // Traits with no standard are kept, blank, for the teacher to set.
      setDraft(draftFromTraits(traits, () => crypto.randomUUID()));
      setNotice([...refused, rubricReadNotice(traits)].join(" "));
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  return (
    <div className="panel">
      <SectionTitle
        title="Writing rubric"
        description={
          "The AI scores each trait against this rubric and you confirm every score. " +
          (genreLabel(a.genre) ? genreLabel(a.genre) + " writing." : "")
        }
      />
      {aiReady && (
        <div className="key-source-actions">
          <Action
            variant="secondary"
            disabled={busy || reading}
            onClick={() => fileRef.current?.click()}
          >
            {reading ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Upload size={17} />
            )}
            Upload or photograph your rubric
          </Action>
          <input
            ref={fileRef}
            className="sr-only"
            type="file"
            multiple
            accept="application/pdf,image/jpeg,image/png,image/webp"
            aria-label="Upload your own writing rubric"
            onChange={(e) => readRubric(e.target.files)}
          />
          <span className="field-help">
            Reads your own rubric into the traits below. The state rubric is the
            default until you do. Uses one credit, like reading a test.
          </span>
        </div>
      )}
      {reading && (
        <div className="read-document-status" role="status">
          <LoaderCircle className="spin" size={18} />
          <p>Reading your rubric…</p>
        </div>
      )}
      {notice && (
        <p className="key-notice" role="status">
          {notice}
        </p>
      )}
      {isSimplifiedBand(a.grade) && (
        <div className="review-notice">
          <Target size={18} />
          <p>
            Smarter Balanced doesn’t publish a K–2 writing rubric, so this is a
            simple, age-appropriate version we wrote. Edit any trait to match how
            you score.
          </p>
        </div>
      )}
      {draft.map((d) => (
        <div className="class-scan-row" key={d.id}>
          <div className="class-scan-row-main">
            <label className="full">
              Trait
              <input
                className="class-scan-name-input"
                value={d.name}
                aria-label={"Trait name"}
                onChange={(e) => set(d.id, { name: e.target.value })}
              />
            </label>
            <label className="full">
              What each level means
              <textarea
                rows={3}
                value={d.descriptor}
                aria-label={d.name + " descriptor"}
                onChange={(e) => set(d.id, { descriptor: e.target.value })}
              />
            </label>
            <label>
              Top score
              <input
                className="class-scan-name-input"
                type="number"
                min={1}
                max={6}
                value={d.max}
                aria-label={d.name + " top score"}
                onChange={(e) =>
                  set(d.id, {
                    max: Math.max(1, Math.min(6, Math.round(Number(e.target.value) || 1))),
                  })
                }
              />
            </label>
            <label>
              Standard
              <input
                className={"class-scan-name-input" + (d.standard ? "" : " needs-standard")}
                value={d.standard}
                placeholder="Set a standard, e.g. W.5.2"
                aria-label={d.name + " standard"}
                onChange={(e) => set(d.id, { standard: e.target.value.trim() })}
              />
              {!d.standard && <span className="field-help">No standard yet: set one, or leave it blank (it is still scored).</span>}
            </label>
          </div>
        </div>
      ))}
      {dirty && edit.removed + edit.reopened > 0 && (
        <div className="review-notice" role="status">
          <Target size={18} />
          <p>
            {edit.removed > 0 &&
              "Saving removes " +
                edit.removed +
                (edit.removed === 1 ? " score" : " scores") +
                " you already confirmed: the trait is gone, or the score is above its new top score. "}
            {edit.reopened > 0 &&
              edit.reopened +
                (edit.reopened === 1 ? " confirmed score" : " confirmed scores") +
                " will need confirming again, because the top score changed."}
          </p>
        </div>
      )}
      <div className="review-heading-actions">
        <Action
          disabled={busy || !dirty}
          onClick={() =>
            onSave(
              edit.assessment,
              edit.reopened
                ? "Rubric saved. Confirm " + edit.reopened + (edit.reopened === 1 ? " score" : " scores") + " again"
                : "Rubric saved",
            )
          }
        >
          <Check size={16} /> Save rubric
        </Action>
        {dirty && (
          <Action variant="secondary" onClick={() => setDraft(a.rubric ?? [])}>
            Undo changes
          </Action>
        )}
      </div>
    </div>
  );
}

// Grading writing: per student, upload the essay (one piece, however many
// pages), let the AI suggest a level and reason per rubric trait, and confirm or
// change each. Replaces the answer-group flow, which does not fit an essay.
function WritingReview({
  assessment: a,
  students,
  onSave,
  onUseClassSet,
}: {
  assessment: Assessment;
  students: import("@/lib/teacher-types").Student[];
  onSave: (next: Assessment, message: string) => Promise<boolean | void>;
  /** Back to the class-set camera (the default "Add student work"). */
  onUseClassSet?: () => void;
}) {
  const { aiReady, busy } = useTeacher();
  const params = useSearchParams();
  // The student a link names, when it is in this class; else the first one.
  const named = params.get("student");
  const namedHere = !!named && students.some((s) => s.id === named);
  const [selected, setSelected] = useState(namedHere ? named! : students[0]?.id || "");
  // Follows the link when it changes (adjusted during render, React's pattern
  // for state that tracks a prop); never overrides a student the teacher
  // picked by hand from the same link.
  const [followed, setFollowed] = useState(named);
  if (named !== followed) {
    setFollowed(named);
    if (namedHere) setSelected(named!);
  }
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const student = students.find((s) => s.id === selected);
  const rows = selected ? writingRows(a, selected) : [];
  const hasScores = selected ? writingScored(a, selected) : false;
  // G18: new writing for a student with confirmed trait scores asks first --
  // keep them, replace them, or cancel -- before anything is uploaded or
  // scored. The choice rides to replaceWritingResponses through this ref (the
  // file picker opens straight after it, before a state update would land).
  const risk = confirmedGradesAtRisk(a, selected ? [selected] : []);
  const [askReplace, setAskReplace] = useState(false);
  const replaceConfirmed = useRef(false);
  // Where the new writing comes from: the file picker, or the app's own
  // camera (Michael, 4 Nov 2026: on Android the picker opened the phone's
  // camera, not the app's with its framing guide and blur check).
  const source = useRef<"files" | "camera">("files");
  const [cameraOpen, setCameraOpen] = useState(false);
  const open = (from: "files" | "camera") =>
    from === "camera" ? setCameraOpen(true) : input.current?.click();
  function chooseWriting(from: "files" | "camera" = "files") {
    source.current = from;
    if (risk.answers > 0) setAskReplace(true);
    else {
      replaceConfirmed.current = false;
      open(from);
    }
  }
  function pickFiles(replace: boolean) {
    setAskReplace(false);
    replaceConfirmed.current = replace;
    open(source.current);
  }

  async function gradeEssay(list: FileList | File[] | null) {
    if (!list || !selected) return;
    const incoming = Array.from(list);
    if (incoming.length > 12) {
      toast.error("Add up to twelve pages for one essay at a time.");
      return;
    }
    setUploading(true);
    setStatus("Uploading the writing…");
    const ids: string[] = [];
    try {
      for (let i = 0; i < incoming.length; i++) {
        // Every page goes up whole. Page 1 used to lose its top 18% so the
        // essay the AI scores carried no name, and with it the first lines of
        // writing on a phone photo. Since the 28 Sep decision the AI may see a
        // name written on the page; the scoring prompt says to ignore it and
        // never report it (docs/student-data-flow.md section 4).
        const file = await uprightPage(incoming[i]);
        const d = await uploadFile(file);
        ids.push(d.id);
      }
    } catch (e) {
      toast.error(describeFailure(e, "The writing couldn’t be uploaded."));
      setUploading(false);
      setStatus("");
      if (input.current) input.current.value = "";
      return;
    }
    if (input.current) input.current.value = "";
    const withFiles: Assessment = {
      ...a,
      uploadIds: [...new Set([...a.uploadIds, ...ids])],
      studentUploadIds: {
        ...a.studentUploadIds,
        [selected]: [...new Set([...(a.studentUploadIds?.[selected] || []), ...ids])],
      },
    };
    if (!aiReady) {
      await onSave(withFiles, "Writing saved — scoring needs the AI connection");
      setUploading(false);
      setStatus("");
      return;
    }
    setStatus("Scoring the writing against your rubric…");
    try {
      const d = await analyzeRequest({
        mode: "writing",
        text: "",
        uploadIds: ids,
        grade: a.grade,
        subject: a.subject,
        framework: a.framework,
        assessmentId: a.id,
        studentId: selected,
      });
      const keep = !replaceConfirmed.current && confirmedGradesAtRisk(withFiles, [selected]).answers > 0;
      const scored = replaceWritingResponses(
        withFiles,
        selected,
        d.result.responses as import("@/lib/teacher-types").StudentResponse[],
        replaceConfirmed.current,
      );
      replaceConfirmed.current = false;
      await onSave(
        scored,
        keep
          ? "Suggested scores ready for the traits you have not confirmed — your confirmed scores are kept"
          : "Suggested scores ready — confirm or change each one",
      );
    } catch (e) {
      const kept = (await onSave(withFiles, "Writing saved")) !== false;
      toast.error(
        describeFailure(e, "The writing couldn’t be scored.") +
          (kept ? " The pages are saved; you can score by hand below." : ""),
      );
    } finally {
      setUploading(false);
      setStatus("");
    }
  }

  if (!students.length)
    return (
      <EmptyState
        title="No students yet"
        description="Add students to this class, then their writing can be scored here."
      />
    );

  return (
    <div className="panel">
      <SectionTitle
        title="Student writing"
        description="One student at a time. Upload the whole piece; the AI suggests a level and a reason for each trait, and you decide."
      />
      {onUseClassSet && (
        <Action variant="secondary small" onClick={onUseClassSet}>
          <Camera size={15} />
          Scan the whole class instead
        </Action>
      )}
      <div className="review-student-toolbar">
        <label>
          Student
          <Pick
            label="Student to score"
            value={selected}
            onChange={setSelected}
            options={students.map((s) => ({
              value: s.id,
              label: s.name + (writingConfirmed(a, s.id) ? " ✓" : ""),
            }))}
          />
        </label>
        {student && (
          <div className="review-heading-actions">
            {/* Named types, not image/*: on Android "image/*" lets the browser
                go straight to the phone's camera, and the app camera is the
                button beside this one. */}
            <input
              ref={input}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              multiple
              hidden
              aria-label={"Upload writing for " + (student?.name ?? "this student")}
              onChange={(e) => gradeEssay(e.target.files)}
            />
            <Action disabled={uploading || busy} onClick={() => chooseWriting("camera")}>
              <Camera size={16} />
              {hasScores ? "Retake writing" : "Take a photo"}
            </Action>
            <Action variant="secondary" disabled={uploading || busy} onClick={() => chooseWriting("files")}>
              {uploading ? <LoaderCircle className="spin" size={16} /> : <Upload size={16} />}
              {hasScores ? "Replace writing" : "Add writing"}
            </Action>
            {cameraOpen && student && (
              <ScanCamera
                mode="single"
                title={student.name}
                assessmentId={a.id}
                onComplete={(groups) => {
                  setCameraOpen(false);
                  const files = groups.flat();
                  if (files.length) void gradeEssay(files);
                }}
                onCancel={() => setCameraOpen(false)}
                // A browser that will not give the page the camera: the file
                // picker, as every other "take a photo" button does
                // (tests/in-app-camera.test.mjs) -- never the phone's camera.
                onFallback={() => {
                  setCameraOpen(false);
                  input.current?.click();
                }}
              />
            )}
            <ConfirmRescan
              risk={risk}
              open={askReplace}
              wording={writingReplaceWarning}
              onCancel={() => setAskReplace(false)}
              onKeep={() => pickFiles(false)}
              onReplace={() => pickFiles(true)}
            />
            {hasScores && !writingConfirmed(a, selected) && (
              <Action
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  onSave(confirmWritingScores(a, selected), "Scores confirmed")
                }
              >
                <CheckCheck size={16} /> Confirm all suggested
              </Action>
            )}
          </div>
        )}
      </div>
      {status && <p className="cell-meta">{status}</p>}
      {!hasScores && !uploading && (
        <p className="cell-meta">
          No writing scored for {student?.name || "this student"} yet. Add the
          pages above.
        </p>
      )}
      {rows.map(({ dimension, response }) => (
        <div className="class-scan-row" key={dimension.id}>
          <div className="class-scan-row-main">
            <strong>{dimension.name}</strong>
            {response?.rubricReason && (
              <span className="cell-meta">{response.rubricReason}</span>
            )}
            <div className="review-heading-actions">
              {Array.from({ length: dimension.max + 1 }, (_, level) => (
                <Action
                  key={level}
                  variant={
                    response?.rubricScore === level && response?.verified
                      ? "small"
                      : "secondary small"
                  }
                  disabled={busy}
                  onClick={() =>
                    onSave(
                      setWritingScore(a, selected, dimension.id, level),
                      dimension.name + " set to " + level + " of " + dimension.max,
                    )
                  }
                >
                  {level}
                  {/* A 4-point trait's scores are named like the levels
                      (Ricky, 20 Oct 2026): 1 Beginning to 4 Exceeding. */}
                  {dimension.max === 4 && level > 0 && " " + rubricLevel(level, 4).level}
                </Action>
              ))}
              <span className="cell-meta">of {dimension.max}</span>
              {response?.rubricScore !== undefined && (
                <Pill tone={"level-" + rubricLevel(response.rubricScore, dimension.max).tone}>
                  {response.rubricScore} {rubricLevel(response.rubricScore, dimension.max).level}
                </Pill>
              )}
              {response?.verified ? (
                // Neutral, not green: it sits right beside the trait's score
                // pill, which is green when the score is Proficient (Ricky, 1 Dec
                // 2026) -- a green "Confirmed" there could read as a level.
                <Pill tone="neutral">
                  <Check size={13} /> Confirmed
                </Pill>
              ) : response?.rubricScore !== undefined ? (
                <Pill tone="amber">Suggested {response.rubricScore}</Pill>
              ) : (
                <Pill>Score this</Pill>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// The class picture for a writing assessment: each rubric trait with the class
// average, and the students who are strong, still working toward it, or not yet scored.
function WritingClassPanel({
  assessment: a,
  students,
  go,
}: {
  assessment: Assessment;
  students: import("@/lib/teacher-types").Student[];
  go: (url: string) => void;
}) {
  const scoredAny = forStudents(a, students).responses.some(
    (r) => r.verified && r.rubricScore !== undefined,
  );
  if (!scoredAny)
    return (
      <EmptyState
        title="No confirmed writing yet"
        description="Score and confirm at least one student's writing on the Student writing tab. The class picture appears here instantly."
      />
    );
  const rows: WritingDimensionSummary[] = writingClassAnalysis(a, students);
  return (
    <div className="panel">
      <SectionTitle
        title="Class analysis"
        description="Each rubric trait across the class, from your confirmed scores — no extra AI step."
      />
      <div className="student-groups-grid skill-gap-groups">
        {rows.map((row) => (
          <section className="panel student-group-card skill" key={row.dimension.id}>
            <header>
              <span className="group-icon">
                <Target size={21} />
              </span>
              {/* The trait's level from the 0–4 cuts, not the average as a
                  percentage (2 of 4 is Approaching). */}
              <Pill tone={row.level ? "level-" + row.level.tone : "neutral"}>
                Avg {row.averageLabel}
                {row.level && " · " + row.level.level}
              </Pill>
            </header>
            <h2>{row.dimension.name}</h2>
            {row.averagePercent !== null && row.level && (
              <Meter value={row.averagePercent} tone={"level-" + row.level.tone} />
            )}
            <LevelStudents byLevel={row.byLevel} ranges={SCORE4_RANGES} onOpen={(member) => go("/students?id=" + member.id)} />
            {row.notScored.length > 0 && (
              <span className="cell-meta">
                {row.notScored.length} student{row.notScored.length === 1 ? "" : "s"} not
                yet scored on this trait
              </span>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function PassagePanel({
  assessment: a,
  onSave,
}: {
  assessment: Assessment;
  onSave: (next: Assessment, message: string) => Promise<boolean | void>;
}) {
  const { w, aiReady, busy } = useTeacher();
  const [reading, setReading] = useState(false);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  // A writing test keeps the question beside the story (lib/writing-source.ts).
  const writing = isWritingAssessment(a);
  const { question, story } = writing ? writingSource(a.passage) : { question: "", story: a.passage || "" };
  const passageOf = (next: { question?: string; story?: string }) =>
    writing ? writingPassage({ question, story, ...next }) : (next.story ?? "");
  const scored = writing && a.responses.some((r) => r.rubricScore !== undefined);
  const [draft, setDraft] = useState(story);
  const [asked, setAsked] = useState(question);
  const input = useRef<HTMLInputElement>(null);
  // Reading takes a while: a rubric saved meanwhile must not be put back.
  const latest = useRef({ a, passageOf, onSave });
  useEffect(() => {
    latest.current = { a, passageOf, onSave };
  });
  const [cameraOpen, setCameraOpen] = useState(false);
  const words = story.trim() ? story.trim().split(/\s+/).length : 0;

  async function read(list: FileList | File[] | null) {
    if (!list?.length || reading) return;
    const files = Array.from(list);
    if (files.length > 12) {
      toast.error("Up to twelve pages of a passage at a time.");
      return;
    }
    setReading(true);
    try {
      setStatus("Uploading " + files.length + (files.length === 1 ? " page…" : " pages…"));
      const ids: string[] = [];
      for (const raw of files) {
        const page = await uprightPage(raw);
        const d = await uploadFile(page);
        ids.push(d.id);
      }
      setStatus("Reading the passage…");
      const result = await analyzeRequest({
        mode: "passage",
        uploadIds: ids,
        grade: a.grade,
        subject: a.subject,
        framework: a.framework,
        assessmentId: a.id,
      });
      const text = String(result.result.text || "").trim();
      if (!text) throw new Error("No text could be read from those pages.");
      await latest.current.onSave(
        { ...latest.current.a, passage: latest.current.passageOf({ story: text }) },
        writing ? "Story read — it now goes with every student's writing" : "Passage read — it now goes with every student's grading",
      );
      setDraft(text);
      // The text is out of them; the photographs have nothing left to give.
      // But one upload row can now be shared by identical files (#176): the
      // same PDF that made this test, read again as its passage, IS the
      // test's own file. Only what nothing else uses is deleted.
      const { keptInScan } = await deleteUploads(uploadsNoLongerUsed(w, ids));
      if (keptInScan) toast.warning(keptInScanMessage(keptInScan));
    } catch (e) {
      toast.error(describeFailure(e, "The passage couldn't be read."));
    } finally {
      setReading(false);
      setStatus("");
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="panel">
      <SectionTitle
        title={writing ? "Question and story" : "Reading passage"}
        description={
          writing
            ? "If students are writing about something they read, add the question and the story. Without them the AI can’t tell whether an answer is right or its evidence is really in the story."
            : "For comprehension questions. Photograph the story once — the text is kept and goes with every student's grading, so the AI marks answers against what they actually read."
        }
      >
        <div className="review-heading-actions">
          <input
            ref={input}
            type="file"
            className="sr-only"
            multiple
            accept="application/pdf,image/jpeg,image/png,image/webp"
            aria-label="Upload pages of the passage"
            onChange={(e) => read(e.target.files)}
          />
          {cameraOpen && (
            <ScanCamera
              mode="single"
              title="Reading passage"
              assessmentId={a.id}
              onComplete={(groups) => {
                setCameraOpen(false);
                const captured = groups.flat();
                if (captured.length) read(captured);
              }}
              onCancel={() => setCameraOpen(false)}
              onFallback={() => {
                setCameraOpen(false);
                input.current?.click();
              }}
            />
          )}
          <Action
            variant="secondary small"
            disabled={reading || busy || !aiReady}
            onClick={() => setCameraOpen(true)}
          >
            {reading ? <LoaderCircle className="spin" size={15} /> : <Camera size={15} />}
            Photograph the story
          </Action>
          <Action
            variant="secondary small"
            disabled={reading || busy || !aiReady}
            onClick={() => input.current?.click()}
          >
            <Upload size={15} />
            Upload pages
          </Action>
        </div>
      </SectionTitle>
      {writing && (
        <div className="writing-question">
          <label>
            The question students answered
            <textarea
              rows={2}
              value={asked}
              maxLength={1000}
              placeholder="e.g. How does Nadia change in the story? Use details to support your answer."
              onChange={(e) => setAsked(e.target.value)}
            />
          </label>
          <Action
            variant="secondary small"
            disabled={busy || reading || writingSource(writingPassage({ question: asked, story: "" })).question === question}
            onClick={() => onSave({ ...a, passage: passageOf({ question: asked }) }, asked.trim() ? "Question saved" : "Question removed")}
          >
            <Check size={15} />
            Save question
          </Action>
        </div>
      )}
      {scored && (question || story) && (
        <p className="cell-meta">Writing you have already scored keeps its scores. Score it again to use a question or story you added since.</p>
      )}
      {status && (
        <div className="read-document-status" role="status">
          <LoaderCircle className="spin" size={18} />
          <p>{status}</p>
        </div>
      )}
      {!story && !status && (
        <p className="cell-meta">
          {writing
            ? "No story yet. Leave it out if this writing is not about a text."
            : "No passage yet. Without one, a comprehension answer is judged against your answer key alone."}
        </p>
      )}
      {story && (
        <>
          <p className="cell-meta">
            {words.toLocaleString()}{" "}
            {words === 1 ? "word" : "words"} — sent with every student&rsquo;s {writing ? "writing" : "grading"}.
          </p>
          <details className="review-advanced" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
            <summary>Read or edit the {writing ? "story" : "passage"}</summary>
            <textarea
              aria-label={writing ? "The story" : "The reading passage"}
              value={draft}
              rows={12}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="review-heading-actions">
              <Action
                variant="secondary small"
                disabled={busy || reading || draft === story}
                onClick={() => onSave({ ...a, passage: passageOf({ story: draft.trim() }) }, writing ? "Story updated" : "Passage updated")}
              >
                <Check size={15} />
                Save changes
              </Action>
              <Action
                variant="secondary small"
                disabled={busy || reading}
                onClick={() => {
                  setDraft("");
                  onSave({ ...a, passage: passageOf({ story: "" }) }, writing ? "Story removed" : "Passage removed");
                }}
              >
                <X size={15} />
                Remove {writing ? "story" : "passage"}
              </Action>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

/** Renders one list of error types, each with the students who made it. Shared
 * by the assessment-wide summary and the per-standard cards. */
function ErrorTypeList({
  tallies,
  go,
}: {
  tallies: ErrorTypeTally[];
  go: (url: string) => void;
}) {
  if (!tallies.length) return null;
  return (
    <div className="error-type-list">
      {tallies.map((t) => (
        <div className="error-type-row" key={t.errorType}>
          <span className="cell-meta">
            {t.errorType} ({t.count})
          </span>
          <div className="group-members">
            {t.students.map((member) => (
              <button key={member.id} onClick={() => go("/students?id=" + member.id)}>
                <Avatar student={member} size="small" />
                <span>{member.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * DOK (1-4) and Costa (1-3) breakdown: % correct at each level present on the
 * assessment, with question counts. Renders nothing until something is graded at
 * a level. Shared by the class view (all responses) and the student view (one
 * student's).
 */
function CognitiveBreakdown({
  questions,
  responses,
  heading,
  showDok = true,
}: {
  questions: Question[];
  responses: import("@/lib/teacher-types").StudentResponse[];
  heading: string;
  /** False where the DOK grid already shows DOK (class analysis). */
  showDok?: boolean;
}) {
  const dok = showDok ? dokBreakdown(questions, responses) : [];
  const costa = costaBreakdown(questions, responses);
  if (!dok.length && !costa.length) return null;
  const group = (title: string, rows: CognitiveRow[]) =>
    rows.length ? (
      <div className="cognitive-group">
        <span className="cell-meta">{title}</span>
        {rows.map((r) => (
          <div className="cognitive-row" key={r.name}>
            <span className="cognitive-level">{r.name}</span>
            {r.percentCorrect !== null && (
              <Meter
                value={r.percentCorrect}
                tone={levelClass(r.percentCorrect)}
              />
            )}
            <span className="cell-meta">
              {r.percentCorrect === null
                ? "Not yet graded"
                : r.percentCorrect + "% correct"}{" "}
              · {r.questions} question{r.questions === 1 ? "" : "s"} · {r.assessed}{" "}
              graded
            </span>
          </div>
        ))}
      </div>
    ) : null;
  return (
    <div className="panel cognitive-breakdown">
      <span className="cell-meta">{heading}</span>
      {group("Webb DOK", dok)}
      {group("Costa's levels", costa)}
    </div>
  );
}

function ClassAnalysisPanel({
  assessment: whole,
  students,
  catalog,
  go,
}: {
  assessment: Assessment;
  students: import("@/lib/teacher-types").Student[];
  catalog: import("@/lib/teacher-types").Standard[];
  go: (url: string) => void;
}) {
  // This class's students' answers only. A test used by more than one class
  // (shared, or picked from the Assessment library) holds every class's work;
  // the other class's graded answers used to make this one's analysis look
  // started, and its ungraded ones to say "still being graded" here (review
  // of #202). Everything below reads this scoped copy: the error types, DOK
  // rows and printed report used to count the other class's answers as well.
  const a = forStudents(whole, students);
  const own = a.responses;
  const graded = own.some((r) => r.verified);
  if (!graded)
    return (
      <EmptyState
        title="No graded responses yet"
        description="Review at least one student's work on the Student work tab. Class analysis appears here instantly, computed from that grading — no extra AI step."
      />
    );
  const analysis = classAnalysis(a, students, catalog);
  const leftOut = notListedNote(standardsNotListed(a, catalog));
  if (!analysis.length)
    return (
      <EmptyState
        title="No standards to analyze yet"
        description={leftOut || "Assign standards to this assessment's questions, then class analysis appears here."}
      />
    );
  const report = classAnalysisReport(a, analysis, leftOut);
  const errorTypes = assessmentErrorTypes(a, students);
  // Answers across the class that have been read but not yet decided by the
  // teacher. They are not counted as zero anywhere; this just says the class
  // picture is still being graded so a partial is not read as final.
  const activeIds = new Set(activeQuestions(a).map((q) => q.id));
  const stillGrading = own.filter(
    (r) => activeIds.has(r.questionId) && !r.verified,
  ).length;
  const fileName =
    a.title.trim().replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 60) ||
    "assessment";
  return (
    <div className="panel">
      <SectionTitle
        title="Class analysis"
        description="Computed instantly from this assessment's graded responses — grouped by standard so you know who needs what."
      >
        <div className="review-heading-actions">
          <Action
            variant="secondary small"
            onClick={() => printContent(a.title + " · Class analysis", report)}
          >
            <Printer size={15} />
            Print
          </Action>
          <Action
            variant="secondary small"
            onClick={() => downloadText(fileName + "-class-analysis.txt", report)}
          >
            <Download size={15} />
            Download report
          </Action>
          <Action
            variant="secondary small"
            onClick={() => emailContent(a.title + " · Class analysis", report)}
          >
            <Mail size={15} />
            Email to me
          </Action>
        </div>
      </SectionTitle>
      {stillGrading > 0 && (
        <div className="review-notice" data-tone="warn" role="status">
          <AlertCircle size={18} />
          <p>
            {stillGrading} answer{stillGrading === 1 ? "" : "s"} across the class
            still need grading. These aren’t counted as zero — the picture below
            is from graded answers only and will change as you finish.
          </p>
        </div>
      )}
      {leftOut && (
        <div className="review-notice" data-tone="warn" role="status">
          <AlertCircle size={18} />
          <p>{leftOut}</p>
        </div>
      )}
      {/* Every section and every group under a standard folds, open by
          default, with a one-line summary when closed (Ricky, 19 and 29 Oct). */}
      {errorTypes.length > 0 && (
        <Collapsible
          className="analysis-section"
          title="Most common error types across this assessment"
          summary={
            errorTypes.length +
            (errorTypes.length === 1 ? " type" : " types") +
            " · most common: " +
            errorTypes[0].errorType +
            " (" +
            errorTypes[0].count +
            ")"
          }
        >
          <div className="panel error-type-summary">
            <ErrorTypeList tallies={errorTypes} go={go} />
          </div>
        </Collapsible>
      )}
      {/* The DOK grid (docs/design/grading-modes-and-dok-grid.md 2.1) replaces
          the one-line-per-DOK rows here; Costa's levels stay below it. */}
      <Collapsible
        className="analysis-section"
        title="Depth of knowledge"
        summary={analysis.length + (analysis.length === 1 ? " standard" : " standards") + " by DOK 1–4"}
      >
        <DokGrid {...dokGrid(a, students, catalog)} assessment={a} students={students} go={go} />
      </Collapsible>
      <Collapsible className="analysis-section" title="Costa's levels" summary="Gathering, processing, applying">
        <CognitiveBreakdown
          questions={a.questions}
          responses={own}
          heading="Costa's levels across this assessment"
          showDok={false}
        />
      </Collapsible>
      <div className="student-groups-grid skill-gap-groups">
        {analysis.map((row) => (
          <section className="panel student-group-card skill" key={row.standard.code}>
            <header>
              <span className="group-icon">
                <Target size={21} />
              </span>
              <Pill
                tone={row.instruction === "Whole class" ? "amber" : "neutral"}
              >
                {row.instruction === "No reteach needed"
                  ? "No reteach needed"
                  : "Reteach: " + row.instruction.toLowerCase()}
              </Pill>
            </header>
            <Collapsible
              className="standard-card-body"
              title={<h2>{row.standard.title}</h2>}
              summary={
                row.standard.code +
                " · " +
                (row.average4 !== null
                  ? score4Text(row.average4) + " out of 4 · " + masteryLevel4(row.average4).level
                  : row.averagePercent === null
                    ? "not yet graded"
                    : row.averagePercent + "% · " + masteryLevel(row.averagePercent).level) +
                " · " +
                (row.instruction === "No reteach needed" ? "no reteach needed" : "reteach: " + row.instruction.toLowerCase())
              }
            >
            {row.average4 !== null ? (
              // Standards-Based: the class's 0–4 average on this standard,
              // one decimal, with its level on the 0–4 cuts.
              <>
                <p>
                  {row.standard.code} · Class average {score4Text(row.average4)} out of 4{" "}
                  <span className={"pill level-" + masteryLevel4(row.average4).tone}>
                    {masteryLevel4(row.average4).level}
                  </span>
                </p>
                <Meter value={(row.average4 / 4) * 100} tone={"level-" + masteryLevel4(row.average4).tone} />
              </>
            ) : (
              <>
                <p>
                  {row.standard.code} ·{" "}
                  {row.averagePercent === null
                    ? "Not yet graded"
                    : "Class average " + row.averagePercent + "%"}{" "}
                  <LevelPill percent={row.averagePercent} />
                </p>
                {row.averagePercent !== null && (
                  <Meter value={row.averagePercent} tone={levelClass(row.averagePercent)} />
                )}
              </>
            )}
            <LevelStudents
              collapsible
              ranges={row.average4 !== null ? SCORE4_RANGES : undefined}
              byLevel={row.byLevel}
              onOpen={(member) =>
                go("/students?id=" + member.id + "&standard=" + row.standard.code)
              }
            />
            {row.notGraded.length > 0 && (
              <span className="cell-meta">
                {row.notGraded.length} student{row.notGraded.length === 1 ? "" : "s"} not
                yet graded on this standard
              </span>
            )}
            {row.errorTypes.length > 0 && (
              <>
                <span className="cell-meta">Error types</span>
                <ErrorTypeList tallies={row.errorTypes} go={go} />
              </>
            )}
            {MASTERY_LEVELS.some((l) => row.byLevel[l.level].length > 0) && (
              <div className="review-heading-actions">
                {/* Each level's recommendation and next step
                    (lib/mastery-levels.ts), for the students at that level:
                    the same lesson generation, with the level's intent. */}
                {MASTERY_LEVELS.filter((l) => row.byLevel[l.level].length > 0).map((l) => (
                  <div className="level-next-step" key={l.level}>
                    <span className={"pill level-advice level-" + l.tone}>{l.advice}</span>
                    <Action
                      variant="secondary small"
                      onClick={() =>
                        go(
                          "/lessons?standard=" +
                            encodeURIComponent(row.standard.code) +
                            "&assessment=" +
                            a.id +
                            "&students=" +
                            row.byLevel[l.level].map((member) => member.id).join(",") +
                            "&intent=" +
                            l.nextStep.intent,
                        )
                      }
                    >
                      <BookOpen size={15} />
                      {l.nextStep.label} · {l.level} ({row.byLevel[l.level].length})
                    </Action>
                  </div>
                ))}
                {row.reteach.length > 0 && (
                  <Action
                    variant="secondary small"
                    onClick={() =>
                      go(
                        "/lessons?standard=" +
                          encodeURIComponent(row.standard.code) +
                          "&assessment=" +
                          a.id +
                          "&intent=reteach",
                      )
                    }
                  >
                    Reteach whole class
                  </Action>
                )}
              </div>
            )}
            </Collapsible>
          </section>
        ))}
      </div>
      <p className="method-note group-method-note">
        {MASTERY_LEVELS_NOTE} A student&apos;s level is their average match on
        this assessment&apos;s reviewed questions for that standard. Only
        teacher-confirmed responses count.
      </p>
    </div>
  );
}

/**
 * One question's worth, editable in place. Saves when the teacher leaves the
 * box or presses Enter, and only if the number actually changed and is sane.
 */
function QuestionPoints({
  value,
  number,
  disabled,
  onChange,
}: {
  value: number;
  number: number;
  disabled: boolean;
  onChange: (points: number) => void;
}) {
  const [text, setText] = useState(pointsText(value));
  function commit() {
    const n = Number(text);
    if (!Number.isFinite(n) || n <= 0 || n > 1000) {
      setText(pointsText(value));
      if (text.trim()) toast.error("Points must be a number above zero.");
      return;
    }
    if (Math.abs(n - value) > 0.001) onChange(n);
  }
  return (
    <input
      className="question-points"
      type="number"
      min="0.25"
      step="0.25"
      inputMode="decimal"
      aria-label={"Points for question " + number}
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/**
 * Class analysis waits until every answer that matches the key is confirmed
 * (REQUIRE_CONFIRM_MATCHES, Ricky 11 Oct 2026): one tap here does it, and the
 * analysis appears.
 */
/** Class analysis is held back while any answer still waits for the teacher. */
function DecideFirst({ count, onGo }: { count: number; onGo: () => void }) {
  return (
    <div className="panel grade-done" role="status">
      <Check size={22} />
      <div>
        <strong>One step before class analysis</strong>
        <p>
          {count} answer{count === 1 ? " still needs" : "s still need"} your decision. Until {count === 1 ? "it is" : "they are"} graded,
          the class results would leave {count === 1 ? "it" : "them"} out.
        </p>
      </div>
      <Action onClick={onGo}>Grade {count === 1 ? "it" : "them"} now</Action>
    </div>
  );
}

function ConfirmMatchesFirst({
  assessment: a,
  onSave,
}: {
  assessment: Assessment;
  onSave: (next: Assessment, message: string) => Promise<boolean | void>;
}) {
  const ids = autoGradedToConfirm(a);
  const [busy, setBusy] = useState(false);
  return (
    <div className="panel grade-done" role="status">
      <Check size={22} />
      <div>
        <strong>One step before class analysis</strong>
        <p>
          {ids.length} answer{ids.length === 1 ? "" : "s"} match your key and are marked correct. Confirm
          them and the class results are ready.
        </p>
      </div>
      <Action
        className="confirm-matches"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onSave(confirmResponses(a, ids), ids.length + (ids.length === 1 ? " answer" : " answers") + " that match the key confirmed");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Check size={16} /> Confirm {ids.length} answer{ids.length === 1 ? "" : "s"} that match the key
      </Action>
    </div>
  );
}
