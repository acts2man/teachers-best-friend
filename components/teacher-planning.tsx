"use client";
import { MathText } from "./math-text";
import { mathTextToHtml } from "@/lib/math-text";
import { supportsMathML } from "@/lib/mathml-support";
import { readJson } from "@/lib/utils";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { uprightPage } from "@/lib/image-prep";
import { uploadFile } from "@/lib/upload-client";
import { useSearchParams } from "next/navigation";
import { AnalyzeError, analyzeRequest, isRetryableAnalyzeError, resumeScan } from "@/lib/analyze-client";
import { OUT_OF_CREDITS_FOR_LESSON, hasCreditForLesson, startGenerate } from "@/lib/lesson-billing";
import { refundLesson } from "@/lib/lesson-refund-client";
import { hasUnsavedLesson } from "@/lib/lesson-dirty";
import { toast } from "sonner";
import {
  ArrowRight,
  ArrowUpRight,
  Plus,
  ChartColumn,
  Check,
  Clock,
  Lightbulb,
  Eye,
  Hand,
  Headphones,
  Printer,
  Download,
  CalendarDays,
  BookOpen,
  Dices,
  Play,
  Pause,
  RotateCcw,
  Search,
  Upload,
  FileText,
  ShieldCheck,
  Trash2,
  UserX,
  Settings,
  Target,
  LoaderCircle,
  CheckCircle2,
  Users,
  Pencil,
  Sparkles,
  Undo2,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { describeFailure } from "@/lib/connection";
import { logAppEvent } from "@/lib/app-events-client";
import { useTeacher } from "./teacher-context";
import { CreditsSettingsCard } from "./credits-meter";
import {
  PageTitle,
  SectionTitle,
  Action,
  Pick,
  Pill,
  Avatar,
  AvatarStack,
  EmptyState,
  Insight,
  Modal,
  TextLink,
  printContent,
  printHtml,
} from "./teacher-shared";
import { Checkbox } from "@/components/ui/checkbox";
import { ClassSuperGrid } from "./class-super-grid";
import { classSuperGrid, classCommonErrors, preteachFocus, superGridCellErrors, weakestStandard } from "@/lib/super-grid";
import { score4Text } from "@/lib/grading-mode";
import { localDateString, schoolYearLabel, schoolYearOptions, teacherSchoolYear } from "@/lib/school-year";
import { studentObservation } from "@/lib/read-notes";
import { catalogFor } from "@/lib/teacher-catalog";
import { SharedStandardsNotice, useSharedStandards } from "./shared-standards";
import {
  exitCheckStudents,
  hasCuratedLesson,
  lessonContent,
  adaptations,
  resourceCatalog,
  generateMessage,
  generateOutcome,
  flowFor,
  hasFlow,
  withFlow,
  lessonPrintText,
  practicePrintText,
  approachLabel,
  TEACHING_APPROACHES,
  writingTraitReteachNote,
  lessonAudience,
  type LessonContent,
} from "@/lib/teacher-lessons";
import { answerNote, lessonProblems, lessonSlips, withChecks, type Found } from "@/lib/lesson-check";
import { priorities } from "@/lib/teacher-data";
import { MASTERY_LEVELS, lessonIntent as intentFrom } from "@/lib/mastery-levels";
import { forStudents, lessonFocus, studentMistakes } from "@/lib/teacher-class-analysis";
import { themes, themeById } from "@/lib/themes";
import type { Lesson, LessonFlow, Resource, Student, Standard, TeachingApproach } from "@/lib/teacher-types";

function tomorrow() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localDateString(d);
}
export function AreaModel() {
  const [n, setN] = useState(23),
    [factor, setFactor] = useState(4),
    [step, setStep] = useState(3),
    [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(
      () =>
        setStep((s) => {
          if (s >= 3) {
            setPlaying(false);
            return 3;
          }
          return s + 1;
        }),
      1400,
    );
    return () => clearInterval(id);
  }, [playing]);
  const tens = Math.floor(n / 10) * 10,
    ones = n % 10;
  return (
    <div className="area-model">
      <div className="area-model-header">
        <div>
          <span className="eyebrow">SEE THE THINKING</span>
          <h3>One product. Two useful parts.</h3>
        </div>
        <button
          className="icon-button"
          aria-label="Restart the area model"
          onClick={() => {
            setStep(0);
            setPlaying(true);
          }}
        >
          <RotateCcw size={17} />
        </button>
      </div>
      <div className="model-equation">
        {n} <span>×</span> {factor} <span>=</span>{" "}
        <strong>{step === 3 ? n * factor : "?"}</strong>
      </div>
      <div className="model-diagram">
        <span className="factor-label">{factor}</span>
        <div
          className="model-sections"
          style={{
            gridTemplateColumns: tens + "fr " + Math.max(ones, 1) + "fr",
          }}
        >
          <div className={"tens-region " + (step >= 1 ? "reveal" : "")}>
            <span>{tens}</span>
            <strong>
              {step >= 1 ? tens + " × " + factor : "Tens"}
              <small>{step >= 2 ? "= " + tens * factor : ""}</small>
            </strong>
          </div>
          <div className={"ones-region " + (step >= 1 ? "reveal" : "")}>
            <span>{ones}</span>
            <strong>
              {step >= 1 ? ones + " × " + factor : "Ones"}
              <small>{step >= 2 ? "= " + ones * factor : ""}</small>
            </strong>
          </div>
        </div>
        <p className="model-result">
          {step === 0
            ? "First, split the number into tens and ones."
            : step === 1
              ? "Multiply each part by the same factor."
              : step === 2
                ? "Now combine your partial products."
                : tens * factor + " + " + ones * factor + " = " + n * factor}
        </p>
        <div className="model-controls">
          <label>
            Number <strong>{n}</strong>
            <Slider
              aria-label="Number to multiply"
              value={[n]}
              min={11}
              max={49}
              step={1}
              onValueChange={(v) => {
                setN(v[0]);
                setStep(3);
              }}
            />
          </label>
          <label>
            Groups <strong>{factor}</strong>
            <Slider
              aria-label="Number of groups"
              value={[factor]}
              min={2}
              max={9}
              step={1}
              onValueChange={(v) => {
                setFactor(v[0]);
                setStep(3);
              }}
            />
          </label>
          <Action
            variant="secondary small"
            onClick={() => {
              if (playing) setPlaying(false);
              else {
                setStep(0);
                setPlaying(true);
              }
            }}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}{" "}
            {playing ? "Pause" : "Walk me through it"}
          </Action>
        </div>
      </div>
    </div>
  );
}

/** A promise's value and how long it took, in whole milliseconds. */
async function timed<T>(run: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const started = performance.now();
  const value = await run();
  return { value, ms: Math.round(performance.now() - started) };
}

// The URL params that mean "a lesson/standard is open" (so the Start panel is
// hidden). A plain Lesson Planning menu click carries none of these.
const OPEN_PARAM_KEYS = ["standard", "assessment", "lesson", "intent", "student", "students", "tab", "start", "dok", "cluster"];
// The sidebar sets this (sessionStorage for a remount, a window event for a
// same-view tap) when "Lesson Planning" is tapped, so a stale ?lesson= the
// force-static router kept on the /lessons URL is dropped instead of re-opening
// the last lesson (Ricky, 17 Nov 2026: came back to planning and it was stuck
// on the previous lesson). An in-app "open this lesson" never sets it.
export const LESSONS_FRESH_KEY = "tbf:lessons-fresh";
// Tapping "Lesson Planning" while already on /lessons does not remount the
// view, so the sessionStorage flag above would never be read. The sidebar
// fires this window event instead, and the mounted lessons view returns to the
// Start panel in place -- through the same unsaved-work confirm as the button.
export const LESSONS_MENU_TAP = "tbf:lessons-menu-tap";
// A lesson generate is running (aiBusy). The planner dispatches this window
// event (detail: boolean) whenever that changes; the app shell listens so it
// can disable the classroom switcher while a lesson is being written --
// switching classes mid-generate spent the credit and dropped the lesson
// (Ricky, 7 Nov 2026). Scoped to this tab, like LESSONS_MENU_TAP.
export const LESSON_GENERATING_EVENT = "tbf:lesson-generating";
// A standard to open on the lessons view, handed over through sessionStorage
// instead of the URL. The force-static router can keep a stale ?lesson= on
// /lessons (gap 9), so a cross-page `go("/lessons?standard=X")` from another
// screen is not reliable -- the stale lesson wins (Classes → Class insights →
// "Plan the next lesson", Ricky). The caller stores the code here and goes to
// the bare /lessons (which starts fresh); the view strips the stale query to
// bare, then pushes ?standard= as a SAME-PAGE history push, which the router
// does keep in step with useSearchParams.
export const LESSONS_OPEN_STANDARD = "tbf:lessons-open-standard";

export function ReteachView() {
  const { w, classroom, students, save, busy, aiReady, go, quota } = useTeacher();
  const params = useSearchParams(),
    savedPlan = w.lessons.find((l) => l.id === params.get("lesson")),
    sourceAssessment = w.assessments.find(
      (a) => a.id === (params.get("assessment") || savedPlan?.assessmentId),
    ),
    contextGrade =
      sourceAssessment?.grade ??
      savedPlan?.grade ??
      (params.has("grade") ? Number(params.get("grade")) : classroom.grade),
    contextFramework =
      sourceAssessment?.framework ||
      savedPlan?.framework ||
      params.get("framework") ||
      classroom.framework,
    catalog = catalogFor(w, contextGrade, contextFramework);
  useSharedStandards(contextFramework, contextGrade);
  const [audience, setAudience] = useState(params.get("student") || ""),
    [standard, setStandard] = useState(params.get("standard") || ""),
    // What the lesson is for: each mastery level's next step (the class
    // analysis links here with ?intent=). No intent is a reteach lesson.
    lessonIntent = intentFrom(params.get("intent")),
    intentStep = MASTERY_LEVELS.find((l) => l.nextStep.intent === lessonIntent)!.nextStep,
    // Planned from a cell of the DOK grid (?dok=2 or ?dok=2,3): the lesson is
    // pitched at those levels and aimed at the class's common error types
    // there -- fixed-list names and counts only (lessonFocus).
    dokLevels = (params.get("dok") || "")
      .split(",")
      .map(Number)
      .filter((d) => Number.isInteger(d) && d >= 1 && d <= 4),
    // The cell the lesson was planned from: its errors are the ones to address,
    // even for an extension pitched a level up.
    errorsFrom = (params.get("errorsFrom") || "")
      .split(",")
      .map(Number)
      .filter((d) => Number.isInteger(d) && d >= 1 && d <= 4),
    [modality, setModality] = useState("Visual"),
    [duration, setDuration] = useState("15"),
    [tab, setTab] = useState("build"),
    [lessonTab, setLessonTab] = useState("lesson"),
    [edited, setEdited] = useState(false),
    [editing, setEditing] = useState(false),
    // The lesson on screen was generated since the saved plan was opened or saved.
    // Holds that lesson (or an empty marker), so a save that finishes after a
    // newer one has arrived does not clear it.
    [regenerated, setRegenerated] = useState<object | null>(null),
    [notes, setNotes] = useState(""),
    // The editable "Focus" line (review of #219 round 2): the gap the lesson
    // targets -- the observed misconception, a writing trait's rubric wording,
    // or a reopened plan's saved focus. Prefilled, teacher-editable, and sent as
    // the request's `text` (never the theme). Kept separate from `notes`, which
    // is now only the theme/backdrop.
    [focusText, setFocusText] = useState(""),
    [date, setDate] = useState(tomorrow()),
    [ownCustom, setCustom] = useState<Lesson["custom"]>(),
    // What a second check found, by question, and the questions still out with it.
    [found, setFound] = useState<Found>({}),
    [checking, setChecking] = useState<string[]>([]),
    // "Plan your Next Unit" (Ricky, 13 Nov 2026): the other NEXT-unit standards
    // the lesson also covers, beyond the one in `standard`. Chosen in
    // NextUnitStart; sent as alsoStandards.
    [nextUnitAlso, setNextUnitAlso] = useState<string[]>([]),
    [aiBusy, setAiBusy] = useState(false),
    // How long the last generate took, end to end (shown under the plan).
    [generateMs, setGenerateMs] = useState<number | null>(null),
    // "Add question" in practice or the exit ticket, while it runs.
    [addingTo, setAddingTo] = useState<"practice" | "exit" | null>(null),
    [savedId, setSavedId] = useState<string | null>(null),
    [checkLesson, setCheckLesson] = useState<Lesson | null>(null),
    [exitScores, setExitScores] = useState<Record<string, string>>({}),
    [answerKeys, setAnswerKeys] = useState(false),
    [deleteId, setDeleteId] = useState<string | null>(null),
    [confirmNew, setConfirmNew] = useState(false),
    // The focus skill a teacher is switching to while a lesson is unsaved: the
    // discard confirm names it, and accepting runs reset() with it (review of
    // #216). null means the confirm is the plain "start a new plan" one.
    [pendingFocus, setPendingFocus] = useState<string | null>(null);
  // A generate can outlive the lesson it was started for: the teacher switches
  // to another standard or plan while it runs, and the result would otherwise
  // land on whatever is open when it returns -- on a credit already spent
  // (review of #216). Every generate captures this token at the start; moving
  // on (the params effect, a focus change, a new plan) bumps it, and a result
  // whose token is stale is dropped instead of applied. A ref, never read
  // during render, so the react-compiler lint stays happy.
  const runTokenRef = useRef(0);
  // The check lands after the lesson is on screen: beside the questions it was
  // asked about, whatever has been edited, saved or opened since.
  const custom = useMemo(() => ownCustom && withChecks(ownCustom, found), [ownCustom, found]);
  // False once the view has unmounted (a cross-page navigation). A generate
  // that finishes after that must not claim its lesson is ready to save, since
  // the lesson is gone with the view (review of #216).
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  const suggestedIds = (params.get("students") || "")
    .split(",")
    .filter((id) => students.some((student) => student.id === id));
  const plans = w.lessons.filter((l) => l.classId === classroom.id),
    s = catalog.find((s) => s.code === standard);
  // A plain "Lesson Planning" menu tap (sessionStorage flag consumed once, on
  // mount). When true, any ?lesson=/?standard= still on the URL is a stale one
  // the force-static router kept, not a lesson the teacher just opened, so it is
  // ignored and stripped below rather than re-opening the last lesson.
  const [freshEntry] = useState(() => {
    try {
      if (sessionStorage.getItem(LESSONS_FRESH_KEY)) {
        sessionStorage.removeItem(LESSONS_FRESH_KEY);
        return true;
      }
    } catch {
      // No sessionStorage (private mode) -- just never a fresh-strip entry.
    }
    return false;
  });
  const hasOpenParam = OPEN_PARAM_KEYS.some((k) => params.has(k));
  // We are still clearing a stale param from a fresh menu entry. Stays true only
  // until the strip lands (params go empty), so a lesson opened deliberately
  // afterwards in this same mount is not suppressed.
  const [stripping, setStripping] = useState(freshEntry);
  const suppressStale = stripping && hasOpenParam;
  // Opened from the menu with nothing to plan from yet: the class super grid
  // and the two ways to start (Ricky's menu, 23 Oct 2026). A fresh menu entry
  // that is still shedding a stale param counts as choosing too.
  const choosing = suppressStale || !hasOpenParam;
  const grid = classSuperGrid(w, classroom);
  const weakest = weakestStandard(grid);
  // Standards the class has already been tested on (anywhere on the super
  // grid): "Plan your Next Unit" offers the catalog standards NOT in here.
  const testedStandardCodes = new Set(grid.rows.flatMap((r) => r.cells.flatMap((c) => c.standards.map((st) => st.code))));
  // A pre-teach lesson from the class super grid (?intent=preteach&cluster=
  // &dok=): worked out again here from the class's own grid -- the cluster,
  // the DOK, the cell's weakest standard codes and its error-type names with
  // counts. Nothing else is sent (docs/student-data-flow.md section 4).
  const preteachAt =
    params.get("intent") === "preteach" && params.get("cluster") && dokLevels.length === 1
      ? preteachFocus(grid, params.get("cluster")!, dokLevels[0])
      : null;
  // Only while the Focus skill is still the cell's weakest standard (review
  // of #197): pick another and the extra codes, error counts and banner go --
  // it is then an ordinary lesson for the skill chosen.
  const preteach = preteachAt && standard === preteachAt.standard.code ? preteachAt : null;
  // A DOK next-step lesson from a class super-grid box (?intent=reteach|practice|
  // reinforcement|extension & cluster= & dok=; Ricky, 13 Nov 2026): the chosen
  // standard comes from the URL, and the cluster cell's common error types
  // (fixed-list names + counts) aim the lesson -- the same class-level counts a
  // pre-teach sends. Cleared once the teacher picks a different focus skill, so
  // it is then an ordinary lesson for that skill (like the pre-teach banner).
  const gridFocusAt =
    params.get("cluster") && params.get("intent") !== "preteach" && dokLevels.length === 1 && !sourceAssessment
      ? superGridCellErrors(grid, params.get("cluster")!, dokLevels[0])
      : null;
  const gridFocus = gridFocusAt && standard === params.get("standard") ? gridFocusAt : null;
  // "Plan your Next Unit" (Ricky, 13 Nov 2026): a lesson for a NOT-YET-tested
  // standard the teacher picks, aimed at heading off the class's common errors
  // on the standards it HAS been tested on. The error counts are the class-wide
  // super-grid aggregate (fixed-list names + counts) -- no student, answer or
  // per-student score (docs/student-data-flow.md section 4). classCommonErrors
  // is empty when nothing is tagged yet; the lesson still generates.
  const nextUnit = params.get("start") === "nextunit";
  const classErrors = classCommonErrors(grid);
  const focus =
    dokLevels.length && sourceAssessment && standard
      ? // This class's answers only: a shared test also holds other classes'.
        lessonFocus(forStudents(sourceAssessment, students), standard, dokLevels, errorsFrom)
      : null;
  // The misconception(s) the student(s) actually showed on this standard, read
  // from the source test -- the error signal the one-student "Plan a reteach
  // lesson" (?student=) and the mastery-level group lesson (?students=&intent=)
  // carry to the AI. It rides as the request's own `text` ("Focus: ..."),
  // SEPARATE from the theme box (review of #219). Exactly what main sent: the
  // de-duped misconceptions on this student('s group)'s verified wrong answers
  // for this standard -- no per-student counts, nothing new.
  // The de-duped misconceptions a student (or group) showed on `standardCode`,
  // from their verified wrong answers on `assessment` -- exactly what main put
  // in the notes box and sent as `text`. Used to prefill the editable Focus line
  // for the one-student and group paths, and to rebuild a reopened plan's focus
  // from its studentIds + assessmentId when the saved notes are empty.
  const misconceptionFor = (
    assessment: typeof sourceAssessment,
    standardCode: string,
    student: string | null,
    groupIds: string[],
  ): string => {
    if (!assessment || !standardCode || (!student && !groupIds.length)) return "";
    const observed = assessment.responses
      .filter(
        (r) =>
          (r.studentId === student || groupIds.includes(r.studentId)) &&
          r.verified &&
          !r.correct &&
          assessment.questions.some((q) => q.id === r.questionId && q.standard === standardCode),
      )
      // The app's own "check the original work" notes are not a gap to teach to.
      .map((r) => r.misconception)
      .map(studentObservation)
      .filter(Boolean);
    return [...new Set(observed)].join("; ");
  };
  const traitNoteFor = (
    tr: { trait: string; level: number; max: number; levelName: string; descriptor: string } | null,
  ): string =>
    tr
      ? writingTraitReteachNote({ trait: tr.trait, level: tr.level, max: tr.max, levelLabel: tr.levelName, descriptor: tr.descriptor })
      : "";
  // "Reteach this trait" from the writing trait grid: the trait name, the level
  // the teacher tapped (its max and meaning) and the rubric's description of the
  // trait -- the only writing data sent to the AI, never a student or a per-level
  // count (docs/student-data-flow.md section 4). Parsed once here and reused by
  // the note-prefill effect below (review of #217).
  const parseTraitReteach = (p: { get(k: string): string | null }) => {
    const trait = p.get("trait");
    if (!trait) return null;
    return {
      trait,
      standard: p.get("standard") || "",
      // Not `|| 1`: level 0 is a real tapped level (a confirmed 0), and `0 || 1`
      // would show it as level 1 (review of #217).
      level: Number(p.get("traitLevel") ?? "1"),
      max: Number(p.get("traitMax")) || 4,
      levelName: p.get("traitLevelName") || "",
      // Capped at 400 on the way into the request too (the grid caps it on the
      // way into the URL): a teacher-typed or photo-read rubric description
      // could, rarely, carry a name, and this bounds how much of one can ride
      // along (docs/student-data-flow.md section 4).
      descriptor: (p.get("traitDesc") || "").slice(0, 400),
    };
  };
  const traitReteach = parseTraitReteach(params);
  // The banner shows only while the tapped standard is still the chosen focus;
  // picking a different standard clears it, as the pre-teach banner does (#217).
  const traitBanner = traitReteach && standard === traitReteach.standard ? traitReteach : null;
  useEffect(() => {
    // Moving to another standard, plan or focus abandons any generate still in
    // flight: bump the run token so its result is dropped, not applied here.
    runTokenRef.current++;
    // A fresh menu entry still shedding a stale param: keep the Start panel and
    // do not load the stale lesson. The strip effect below clears the URL, and
    // this effect runs again (params empty) to settle on an empty plan.
    if (suppressStale) return;
    const l = params.get("lesson"),
      st = params.get("standard");
    // The theme box always starts empty; the Focus line is prefilled per path.
    if (l) {
      const p = w.lessons.find((p) => p.id === l);
      if (p) {
        setAudience(p.studentIds.length > 1 ? "saved" : p.studentIds[0] || "");
        setStandard(p.standard);
        setModality(p.modality);
        setDuration(String(p.duration));
        setNotes("");
        // A saved plan's stored notes ARE the focus (that is what main saved and
        // sent as text), so they load into the Focus line, not the theme box
        // (review of #219 round 2). Taken exactly as saved: a focus the teacher
        // cleared stays cleared, as on main, and reopening an unchanged plan is
        // never "unsaved" (review of #219 round 3). saveLesson stores the focus,
        // so a one-student/group plan saved here keeps its focus without a rebuild.
        setFocusText(p.notes ?? "");
        setDate(p.date);
        setCustom(p.custom);
        setSavedId(p.id);
        setEdited(p.origin === "edited");
        setRegenerated(null);
        setEditing(false);
      }
    } else if (st) {
      setStandard(st);
      setCustom(undefined);
      setSavedId(null);
      setEdited(false);
      setEditing(false);
      const student = params.get("student"),
        groupIds = (params.get("students") || "").split(",").filter(Boolean);
      setAudience(groupIds.length ? "suggested" : student || "");
      setNotes("");
      // Prefill the editable Focus line: a writing-trait reteach carries the
      // trait's rubric wording; the one-student (?student=) and group
      // (?students=) paths carry the observed misconception. The teacher can
      // edit it; it rides as `text`. The theme box stays empty (review of #219).
      const tr = parseTraitReteach(params);
      setFocusText(tr ? traitNoteFor(tr) : misconceptionFor(sourceAssessment, st, student, groupIds));
    } else {
      setStandard("");
      setAudience("");
      setCustom(undefined);
      setSavedId(null);
      setNotes("");
      setFocusText("");
      setEdited(false);
      setEditing(false);
    }
    setNextUnitAlso([]);
    setTab(params.get("tab") === "plan" ? "plan" : "build");
  }, [params, savedPlan?.id, sourceAssessment?.id, suppressStale]);
  // On a fresh menu entry, shed any stale ?lesson=/?standard= the force-static
  // router kept on the /lessons URL by pushing the bare /lessons (a same-path
  // pushState, which useSearchParams follows -- the "New lesson plan" button
  // relies on the same). Once the URL is clean, stop suppressing so a lesson
  // opened deliberately afterwards (Saved plans, the grid) still opens.
  useEffect(() => {
    if (!stripping) return;
    if (hasOpenParam) go("/lessons");
    else setStripping(false);
  }, [hasOpenParam, stripping]); // eslint-disable-line react-hooks/exhaustive-deps
  // A standard handed over through sessionStorage (item 8): once the stale
  // query has been stripped to bare /lessons, open it with a SAME-PAGE push,
  // which the force-static router keeps in step with useSearchParams. Consumed
  // once (removed on read).
  useEffect(() => {
    if (stripping) return;
    let code: string | null = null;
    try {
      code = sessionStorage.getItem(LESSONS_OPEN_STANDARD);
      if (code) sessionStorage.removeItem(LESSONS_OPEN_STANDARD);
    } catch {
      // No sessionStorage (private mode): the open simply does not happen.
    }
    if (code) go("/lessons?standard=" + encodeURIComponent(code));
  }, [stripping]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tell the app shell when a lesson is being written, so it can lock the
  // classroom switcher (item 9). Fires on every change, and clears on unmount
  // so a switcher is never left disabled if the planner goes away mid-generate.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(LESSON_GENERATING_EVENT, { detail: aiBusy }));
    return () => {
      if (aiBusy) window.dispatchEvent(new CustomEvent(LESSON_GENERATING_EVENT, { detail: false }));
    };
  }, [aiBusy]);
  const modalityLabel = modality === "Kinesthetic" ? "Hands-on" : modality;
  const content = s
      ? custom || (hasCuratedLesson(s) ? lessonContent(s) : null)
      : null,
    slips = content ? lessonSlips(content) : [],
    group =
      audience === "saved"
        ? students.filter((st) => savedPlan?.studentIds.includes(st.id))
        : audience === "suggested"
          ? students.filter((st) => suggestedIds.includes(st.id))
          : students.filter((st) => st.id === audience);
  // The questions the teacher is looking at, for a check that lands later.
  const onScreenRef = useRef<string[]>([]);
  useEffect(() => {
    onScreenRef.current = tab === "build" && content ? lessonProblems(content) : [];
    return () => { onScreenRef.current = []; };
  });
  // A lesson for one student or a group is also aimed at the kinds of mistake
  // marked on their answers for this standard: fixed-list names, never who made
  // them. A DOK, cluster or next-unit lesson carries the class's counts instead.
  const mistakes =
    s && sourceAssessment && group.length && !focus && !gridFocus && !preteach && !nextUnit && lessonIntent !== "extension"
      ? studentMistakes(sourceAssessment, s.code, group.map((st) => st.id))
      : [];
  // The editable Focus line shows on the paths that carry a gap to target: the
  // one-student reteach (?student=), the mastery-level group (?students=), a
  // writing-trait reteach, and any reopened saved plan (review of #219 round 2).
  const showFocus = !!(params.get("student") || params.get("students") || savedId || traitBanner);
  function printLesson(practiceOnly = false) {
    if (!s || !content) return;
    // Ricky (27 Oct): the answer key prints after the targeted practice and
    // after the exit ticket, then the game and the performance task.
    const material = practiceOnly
      ? practicePrintText(content, answerKeys)
      : lessonPrintText(content, {
          code: s.code,
          duration,
          approach: modality,
          adaptation: adaptations[modality],
          notes: focusText,
          phaseTime: (i) =>
            custom
              ? flowFor(content, modality).phases[i]?.time ?? ""
              : Math.round(([0, 2, 5, 9, 12][i] * Number(duration)) / 15) +
                "–" +
                Math.round(([2, 5, 9, 12, 15][i] * Number(duration)) / 15),
        });
    // Typeset math in print and Save as PDF too (Ricky, 25 Oct): the text
    // is escaped and its powers and fractions become MathML.
    printHtml((practiceOnly ? "Practice · " : "") + s.title, mathTextToHtml(material, { mathml: supportsMathML() }));
  }
  async function saveLesson() {
    // No student or group is a plan for the whole class (Ricky: lesson plans
    // must save with nobody selected).
    if (!s || !content) return;
    const lesson: Lesson = {
      id: savedId || crypto.randomUUID(),
      classId: classroom.id,
      framework: contextFramework,
      grade: contextGrade,
      assessmentId: sourceAssessment?.id,
      standard: s.code,
      title: s.title,
      duration: Number(duration),
      modality,
      // The single persisted free-text field stores the FOCUS (the gap), as it
      // always has -- never the ephemeral theme, which a reopen would otherwise
      // mistake for the focus (review of #219 round 2). No new Lesson field.
      notes: focusText.trim(),
      date,
      // Correcting a lesson that was already taught does not un-teach it. A newly
      // generated lesson, a new date or other students is one still to teach.
      completed:
        !!savedCopy?.completed &&
        !regenerated &&
        savedCopy.date === date &&
        [...savedCopy.studentIds].sort().join() === group.map((s) => s.id).sort().join(),
      studentIds: group.map((s) => s.id),
      origin: custom ? (edited ? "edited" : "ai") : "template",
      ...(custom ? { custom } : {}),
    };
    if (
      await save(
        {
          ...w,
          lessons: savedId
            ? w.lessons.map((l) => (l.id === savedId ? lesson : l))
            : [lesson, ...w.lessons],
        },
        "Your lesson is on the teaching plan",
      )
    ) {
      setSavedId(lesson.id);
      setRegenerated((now) => (now === regenerated ? null : now));
      setTab("plan");
    }
  }
  /** What every request for this lesson carries: the standard, the lesson's
   * shape and its focus (a DOK-grid cell or a pre-teach). */
  function lessonRequestBase() {
    if (!s) return null;
    // The Focus line is the gap to target and rides as `text` exactly as the
    // teacher left it; the theme box is flavour and rides as `theme`, cut to 200
    // characters here as well as in the input, so a reopened plan whose focus is
    // long can never overflow the theme cap (review of #219 round 2).
    const text = focusText.trim();
    const theme = notes.trim().slice(0, 200);
    return {
      mode: "lesson" as const,
      standard: s.code,
      duration: Number(duration),
      text,
      ...(theme ? { theme } : {}),
      framework: contextFramework,
      grade: contextGrade,
      ...(nextUnit
        ? {
            // The next unit's standard(s) the teacher chose, aimed at the
            // class's common error types so far. Only codes + counts (no
            // student data) reach the AI.
            intent: "nextunit" as const,
            alsoStandards: nextUnitAlso,
            errorTypes: classErrors,
          }
        : preteach
          ? {
              intent: "preteach" as const,
              cluster: preteach.cluster,
              alsoStandards: preteach.also,
              dok: [preteach.dok],
              errorTypes: preteach.errorTypes,
            }
          : {
              intent: lessonIntent,
              ...(gridFocus
                ? { cluster: gridFocus.cluster, dok: [gridFocus.dok], errorTypes: gridFocus.errorTypes }
                : focus
                  ? { dok: focus.dok, errorTypes: focus.errorTypes }
                  : mistakes.length
                    ? { mistakes }
                    : {}),
            }),
    };
  }
  // Ricky (27 Oct 2026): one generate writes the lesson flow in all three
  // teaching approaches, side by side -- the full lesson (its flow, plus the
  // one set of practice, exit ticket, game and performance task) in the
  // approach chosen, and the flow alone in the other two -- and the teacher
  // switches between them with the approach tabs.
  async function generateAI() {
    const base = lessonRequestBase();
    if (!base || !aiReady) return;
    // No credits left: nothing is started, not even the two free versions
    // (review of #199) -- they would only be spent on a lesson that cannot be
    // written. Checked BEFORE setAiBusy(true), so the busy state is only ever
    // entered for a Generate that actually runs and is always cleared by the
    // `finally` below -- it can never stick "Building your plan…" on.
    if (quota && !hasCreditForLesson(quota)) {
      toast.error(OUT_OF_CREDITS_FOR_LESSON, { duration: 12000 });
      return;
    }
    setAiBusy(true);
    // The lesson this generate belongs to. If the teacher moves on before it
    // returns (another standard, plan or focus bumps the token), its result is
    // dropped rather than dropped onto whatever is open now (review of #216).
    const token = ++runTokenRef.current;
    try {
      const chosen = (TEACHING_APPROACHES as readonly string[]).includes(modality)
        ? (modality as TeachingApproach)
        : "Visual";
      const others = TEACHING_APPROACHES.filter((x) => x !== chosen);
      // One Generate is one credit (review of #199, lib/lesson-billing.ts):
      // the full lesson is charged, the other two versions are not, and all
      // three carry this id so a failure can be refunded on the server's word.
      const lessonRun = crypto.randomUUID();
      // The full lesson is the charged request. If the browser loses its POST
      // response or a poll mid-flight (status 0 -- a dropped connection, a
      // slept phone), the job is still running and already billed on the
      // server, so retry by the scan id the server already handed back rather
      // than abandoning a paid lesson and leaving its scan 'analyzing' forever
      // with nobody polling it (Ricky, 16 Nov 2026).
      let fullScanId: string | null = null;
      const isMath = s?.subject === "Math";
      const runFull = (onAccepted: () => void) =>
        analyzeRequest(
          { ...base, modality: chosen, lessonPart: "full", lessonRun },
          { onScanId: (id) => { fullScanId = id; onAccepted(); } },
        ).catch((e) => {
          if (fullScanId && isRetryableAnalyzeError(e)) return resumeScan(fullScanId);
          throw e;
        });
      const { value: [full, ...flows], ms } = await timed(() =>
        startGenerate(
          runFull,
          others.map((o) => () => analyzeRequest({ ...base, modality: o, lessonPart: "flow", lessonRun })),
        ),
      );
      // Out of credits: nothing was charged and nothing is shown; say why.
      if (full.status === "rejected" && full.reason instanceof AnalyzeError && full.reason.reason === 402) {
        toast.error(OUT_OF_CREDITS_FOR_LESSON, { duration: 12000 });
        return;
      }
      const outcome = generateOutcome(
        chosen,
        full.status === "fulfilled" ? (full.value.result as LessonContent) : null,
        others.map((o, i): [TeachingApproach, LessonFlow | null] => {
          const r = flows[i];
          return [o, r.status === "fulfilled" ? (r.value.result as LessonFlow) : null];
        }),
      );
      // A version missing while the full lesson came back: its credit goes
      // back (server-checked). The full lesson failing released its own credit
      // already -- nothing to ask for (review of #199).
      const refunded = outcome.missing.length && !outcome.fullMissing ? await refundLesson(lessonRun) : null;
      const message = generateMessage(outcome, refunded);
      // Moved on while this ran -- the teacher switched standard/plan (token
      // bumped) or left the page entirely (the view unmounted). The refund
      // above still settles the billing, but the lesson must not land on
      // whatever is open now. If a lesson actually came back, say it was not
      // kept rather than silently vanish -- and never the misleading "ready …
      // save it" for a lesson the teacher can no longer see (review of #216).
      if (runTokenRef.current !== token || !mountedRef.current) {
        if (outcome.lesson)
          toast.message(
            "A lesson was finished after you left the page, so it wasn’t kept. If a credit was used, contact support and we’ll return it.",
            { duration: 12000 },
          );
        return;
      }
      if (!outcome.lesson) {
        toast.error(message + (full.status === "rejected" ? " (" + describeFailure(full.reason, "") + ")" : ""), { duration: 12000 });
        return;
      }
      setGenerateMs(ms);
      setRegenerated(outcome.lesson);
      setCustom(outcome.lesson);
      setEdited(false);
      setEditing(false);
      setLessonTab("lesson");
      if (outcome.missing.length) toast.warning(message, { duration: 12000 });
      else toast.success(message);
      if (isMath && !outcome.fullMissing) void checkAnswers(outcome.lesson, base);
    } catch (e) {
      // Only if this run is still the one on screen -- a failure for a lesson
      // the teacher has moved on from must not pop a toast on another (#216).
      if (runTokenRef.current === token)
        toast.error(describeFailure(e, "The lesson couldn’t be created."));
    } finally {
      setAiBusy(false);
    }
  }
  /** Solves a math lesson's questions again once they are on screen (GRADE-17).
   * Nothing waits for it, and the teacher hears if it could not run. */
  async function checkAnswers(asked: Parameters<typeof lessonProblems>[0], base: { grade: number; framework: string }) {
    const problems = lessonProblems(asked);
    if (!problems.length) return;
    // Named, because the teacher may have another plan open by then.
    const name = "“" + (s?.title ?? "your lesson") + "”";
    setChecking((now) => [...now, ...problems]);
    const answers = await solveAgain(problems, base.grade, base.framework);
    setChecking((now) => now.filter((q) => !problems.includes(q)));
    if (!answers) {
      toast.message(
        (problems.length === 1 ? "The new question’s answer in " + name + " wasn’t" : "The answers in " + name + " weren’t") +
          " checked a second time. Work " + (problems.length === 1 ? "it" : "them") + " through before you print.",
        { duration: 12000 },
      );
      return;
    }
    const checked: Found = Object.fromEntries(problems.map((q, i) => [q, (answers[i]?.answer ?? "").trim()]));
    setFound((now) => ({ ...now, ...checked }));
    // Saved and moved on, or left the page: no lesson on screen to put a note on.
    const seen = problems.some((q) => onScreenRef.current.includes(q));
    const wrong = seen ? [] : lessonSlips(withChecks(asked, checked)).map((x) => asked[x.section][x.index].q.trim());
    if (wrong.length)
      toast.warning(
        (wrong.length === 1 ? "One printed answer" : wrong.length + " printed answers") + " in " + name + " may be wrong: a second AI check got something else for " +
          wrong.map((q) => "“" + (q.length > 70 ? q.slice(0, 70).trim() + "…" : q) + "”").join(", ") + ". Check before you print.",
        { duration: 20000 },
      );
  }
  /** "Add question" (Ricky, 27 Oct): one more targeted-practice or exit
   * question from the AI, at the same standard and DOK, not repeating the
   * section's own questions. */
  async function addQuestion(section: "practice" | "exit") {
    const base = lessonRequestBase();
    if (!base || !content || !aiReady) return;
    // The lesson this question belongs to: if the teacher switches focus, opens
    // another plan or starts a new one while it is in flight, the token moves
    // and the question is dropped rather than added to a different lesson (#216).
    const token = runTokenRef.current;
    setAddingTo(section);
    try {
      const d = await analyzeRequest({
        ...base,
        modality,
        lessonPart: "question",
        section,
        existing: content[section].slice(0, 20).map((q) => q.q.slice(0, 600)),
      });
      const q = d.result as { q?: string; a?: string };
      if (!q?.q?.trim()) throw new Error("No question came back. Try again.");
      const added = { q: q.q.trim(), a: (q.a ?? "").trim() };
      // Moved on while it ran: drop the question rather than add it to the
      // lesson now on screen (review of #216).
      if (runTokenRef.current !== token) return;
      const next = custom ?? structuredClone(content);
      setCustom({ ...next, [section]: [...next[section], added] });
      setEdited(true);
      toast.success("Question added to the " + (section === "exit" ? "exit ticket" : "targeted practice") + ".");
      if (s?.subject === "Math") void checkAnswers({ practice: [], exit: [], [section]: [added] }, base);
    } catch (e) {
      if (runTokenRef.current === token)
        toast.error(describeFailure(e, "The question couldn’t be added."));
    } finally {
      setAddingTo(null);
    }
  }
  async function recordExit() {
    if (!checkLesson) return;
    const scored = Object.entries(exitScores).filter(([, v]) => v !== "");
    if (!scored.length) return;
    const next = w.students.map((s) => {
      const value = exitScores[s.id];
      if (value === undefined || value === "") return s;
      const id = "exit-" + checkLesson.id + "-" + s.id;
      return {
        ...s,
        evidence: [
          ...s.evidence.filter((e) => e.id !== id),
          {
            id,
            standard: checkLesson.standard,
            score: Number(value) * 50,
            date: localDateString(),
            source: "Exit ticket · " + checkLesson.title,
          },
        ],
      };
    });
    if (
      await save(
        {
          ...w,
          students: next,
          lessons: w.lessons.map((l) =>
            l.id === checkLesson.id ? { ...l, completed: true } : l,
          ),
        },
        "Exit ticket recorded. Your mastery picture is updated.",
      )
    ) {
      setCheckLesson(null);
      setExitScores({});
    }
  }
  function reset(st: string) {
    runTokenRef.current++;
    setStandard(st);
    setCustom(undefined);
    setSavedId(null);
    setNotes("");
    setFocusText("");
    setEdited(false);
    setEditing(false);
  }
  // Work that starting a new plan (or returning to Start) would throw away: a
  // generated lesson not yet saved, an edit in progress, or a saved plan whose
  // content OR its notes/date/duration now differ from the stored copy -- edits
  // kept after "Done editing", an "Add question", or a re-generate (review of
  // #216). A value diff against the saved copy, not `editing`, which missed all.
  const savedCopy = w.lessons.find((l) => l.id === savedId);
  const unsavedWork = hasUnsavedLesson({
    choosing,
    custom,
    savedId,
    editing,
    savedCustom: savedCopy?.custom,
    // `notes` persists the focus now, so the dirty check compares the Focus line
    // (not the ephemeral theme) against the saved copy (review of #219 round 2).
    meta: savedCopy ? { notes: focusText, date, duration: Number(duration) } : undefined,
    savedMeta: savedCopy ? { notes: savedCopy.notes, date: savedCopy.date, duration: savedCopy.duration } : undefined,
  });
  // Switching the focus skill while aiBusy would abandon the running generate
  // and silently spend its credit, so it waits; otherwise a change that would
  // discard unsaved work asks first, the same as "New lesson plan" (review of
  // #216). The actual reset runs from the confirm (or straight away if clean).
  function changeFocus(st: string) {
    if (aiBusy) {
      toast.message("Your lesson is still being written.");
      return;
    }
    if (unsavedWork) {
      setPendingFocus(st);
      setConfirmNew(true);
    } else reset(st);
  }
  // The discard confirm's "do it" action: a focus switch (pendingFocus) runs
  // reset with it; otherwise it starts a new plan. Either way the dialog closes.
  function confirmDiscard() {
    setConfirmNew(false);
    const st = pendingFocus;
    setPendingFocus(null);
    if (st !== null) reset(st);
    else startNewPlan();
  }
  // Return to the "Start a lesson" panel from ANY planning state. Clearing the
  // URL to /lessons (no params) makes `choosing` true again; the effect on
  // `params` resets the in-progress lesson, but clear it here too so there is
  // no flash of the old plan before the navigation lands.
  function startNewPlan() {
    runTokenRef.current++;
    setConfirmNew(false);
    setCustom(undefined);
    setSavedId(null);
    setStandard("");
    setAudience("");
    setNotes("");
    setFocusText("");
    setEdited(false);
    setEditing(false);
    setTab("build");
    go("/lessons");
  }
  function newPlan() {
    if (unsavedWork) setConfirmNew(true);
    else startNewPlan();
  }
  // A "Lesson Planning" tap while already on /lessons (no remount, so the
  // fresh-entry flag is never read): return to the Start panel in place, asking
  // first when there is unsaved work -- the same path as the New lesson plan
  // button (review of #216). Re-subscribes only when unsavedWork flips.
  useEffect(() => {
    const onTap = () => {
      // Mid-generate, the tap must not abandon the running lesson and spend its
      // credit silently -- it waits, like the disabled button (review of #216).
      if (aiBusy) {
        toast.message("Your lesson is still being written.");
        return;
      }
      if (unsavedWork) setConfirmNew(true);
      else startNewPlan();
    };
    window.addEventListener(LESSONS_MENU_TAP, onTap);
    return () => window.removeEventListener(LESSONS_MENU_TAP, onTap);
  }, [unsavedWork, aiBusy]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageTitle
        eyebrow="LET YOUR CLASS DATA SHAPE WHAT YOU TEACH NEXT"
        title="Lesson Planning"
        description="Your class's data in one picture, and two ways to act on it: reteach a standard the class struggled with, or plan the next unit around the gaps they've shown. Generate the plan and keep it here."
      >
        {/* A teacher can start a NEW plan from any state, not only the empty
            /lessons screen. Without this, opening a saved plan or the Saved
            tab (or finishing a Generate) left no visible way back to "Start a
            lesson" and the planner looked stuck (Ricky, 13 Nov 2026). */}
        {!choosing && (
          <Action onClick={newPlan} disabled={aiBusy}>
            <Plus size={16} />
            New lesson plan
          </Action>
        )}
        <Action variant="secondary" onClick={() => (choosing ? go("/lessons?tab=plan") : setTab("plan"))}>
          <CalendarDays size={16} />
          Saved lesson plans<Pill>{plans.length}</Pill>
        </Action>
      </PageTitle>
      {!choosing && <SharedStandardsNotice framework={contextFramework} grade={contextGrade} />}
      {traitBanner && (
        <div className="reteach-context preteach-context">
          <BookOpen size={21} />
          <div>
            <strong>
              Writing trait · {traitBanner.trait} · level {traitBanner.level} of {traitBanner.max}
              {traitBanner.levelName ? " (" + traitBanner.levelName + ")" : ""}
            </strong>
            <p>From the writing trait grid — a reteach lesson for this trait at this level.</p>
            <p className="cell-meta">
              Only the trait name, the level and the rubric&rsquo;s description of the trait are
              sent to the AI — never a student&rsquo;s name, a score count or any writing.
            </p>
          </div>
        </div>
      )}
      {preteach && (
        <div className="reteach-context preteach-context">
          <BookOpen size={21} />
          <div>
            <strong>Pre-teach · {preteach.label} · DOK {preteach.dok}</strong>
            <p>
              From the class super grid: weakest on {[preteach.standard.code, ...preteach.also].join(", ")}
            </p>
            {preteach.errorTypes.length > 0 && (
              <p className="lesson-focus-errors">
                Aimed at: {preteach.errorTypes.map((e) => e.name + " (" + e.count + ")").join(", ")}
              </p>
            )}
            <p className="cell-meta">
              Only these standard codes, the DOK level and the error-type counts are sent to the AI — never a
              student&rsquo;s name or answer.
            </p>
          </div>
        </div>
      )}
      {gridFocus && !preteach && (
        <div className="reteach-context preteach-context">
          <BookOpen size={21} />
          <div>
            <strong>
              {intentStep.label} · {gridFocus.label} · DOK {gridFocus.dok}
            </strong>
            <p>From the class super grid.</p>
            {gridFocus.errorTypes.length > 0 && (
              <p className="lesson-focus-errors">
                Aimed at: {gridFocus.errorTypes.map((e) => e.name + " (" + e.count + ")").join(", ")}
              </p>
            )}
            <p className="cell-meta">
              Only this standard code, the DOK level and the error-type counts are sent to the AI — never a
              student&rsquo;s name or answer.
            </p>
          </div>
        </div>
      )}
      {(sourceAssessment || group.length > 1) && (
        <div className="reteach-context">
          <BookOpen size={21} />
          <div>
            <strong>
              {group.length > 1
                ? group.length + " students"
                : group[0]?.name || "Student support"}{" "}
              · {s?.title || standard}
            </strong>
            <p>
              {sourceAssessment
                ? "Student work from " + sourceAssessment.title
                : "Flexible group based on a shared standard gap"}
              {lessonIntent !== "reteach" && " · Next step: " + intentStep.label}
              {focus && " · DOK " + focus.dok.join(", ")}
            </p>
            {focus && focus.errorTypes.length > 0 && (
              <p className="lesson-focus-errors">
                Aimed at:{" "}
                {focus.errorTypes.map((e) => e.name + " (" + e.count + ")").join(", ")}
              </p>
            )}
          </div>
          {sourceAssessment && (
            <button
              className="text-link"
              onClick={() =>
                go(
                  "/assessments?id=" +
                    sourceAssessment.id +
                    "&tab=responses&student=" +
                    (group[0]?.id || audience),
                )
              }
            >
              Back to student work
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}
      {/* Ricky's menu (23 Oct 2026): Lesson Planning opens on the class super
          grid, "the engine that powers the lesson plan", and two ways to
          start: from the class's data, or from scratch. */}
      <ClassSuperGrid w={w} classroom={classroom} />
      {choosing ? (
        <section className="panel lesson-start data-driven-planning" data-tour="lesson-choices" aria-label="Data-Driven Lesson Planning">
          <h2 className="data-driven-heading">Data-Driven Lesson Planning</h2>
          <p className="data-driven-intro">
            Use your class performance data and identified learning gaps to plan targeted lessons.
          </p>
          <div className="data-driven-options">
            <button
              className="data-driven-option"
              disabled={!weakest}
              onClick={() =>
                weakest &&
                go(
                  "/lessons?start=data&standard=" +
                    encodeURIComponent(weakest.code) +
                    "&grade=" +
                    weakest.grade +
                    "&framework=" +
                    encodeURIComponent(weakest.framework),
                )
              }
            >
              <ChartColumn size={20} />
              <strong>Reteach a Standard</strong>
              <span>Uses recent assessment data</span>
            </button>
            <button className="data-driven-option" onClick={() => go("/lessons?start=nextunit")}>
              <Sparkles size={20} />
              <strong>Plan your Next Unit</strong>
              <span>Powered by learning gaps found within your class</span>
            </button>
            <button className="data-driven-option" onClick={() => go("/lessons?tab=plan")}>
              <CalendarDays size={20} />
              <strong>Saved lesson plans</strong>
              <span>
                {plans.length} saved plan{plans.length === 1 ? "" : "s"}
              </span>
            </button>
          </div>
          <p className="cell-meta">
            {weakest
              ? "Reteach a Standard starts on " +
                weakest.code +
                (weakest.title ? " (" + weakest.title + ")" : "") +
                ", the class\u2019s weakest standard on the grid \u2014 change it once you\u2019re in. Or tap any box in the grid above for its next step."
              : "Grade a test with standards and DOK levels and Reteach a Standard can start from the grid."}{" "}
            <button className="text-link" onClick={() => go("/lessons?start=scratch")}>
              Or start from scratch
            </button>{" "}
            — any skill, for anyone, with no student data.
          </p>
        </section>
      ) : (
      <>
      {params.get("start") === "data" && weakest && standard === weakest.code && (
        <div className="reteach-context">
          <ChartColumn size={21} />
          <div>
            <strong>Data-driven · {weakest.label}</strong>
            <p>
              The class&rsquo;s weakest standard on the super grid:{" "}
              {weakest.score.score4 !== null ? score4Text(weakest.score.score4) + " out of 4" : weakest.score.percent + "%"} at DOK{" "}
              {weakest.dok}, on {weakest.score.answers} answer{weakest.score.answers === 1 ? "" : "s"}.
            </p>
          </div>
        </div>
      )}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="page-tabs">
          <TabsTrigger value="build">
            {nextUnit ? "Plan your Next Unit" : preteach ? "Build a pre-teach lesson" : lessonIntent === "reteach" ? "Build a reteach lesson" : intentStep.label}
          </TabsTrigger>
          <TabsTrigger value="plan">
            Saved lesson plans <span>{plans.length}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="build">
          {nextUnit && !custom ? (
            <NextUnitStart
              catalog={catalog}
              tested={testedStandardCodes}
              commonErrors={classErrors}
              selected={[standard, ...nextUnitAlso].filter(Boolean)}
              onSelect={(codes) => {
                setStandard(codes[0] || "");
                setNextUnitAlso(codes.slice(1));
              }}
              duration={duration}
              onDuration={setDuration}
              notes={notes}
              onNotes={setNotes}
              onGenerate={generateAI}
              creating={aiBusy}
            />
          ) : s && content ? (
            <div className="studio-layout">
              <aside className="studio-controls panel">
                <span className="studio-icon">
                  <Lightbulb size={27} />
                </span>
                <h2>A focused teaching plan</h2>
                <p>A ready-to-teach plan for the skill and students you choose.</p>
                <div className="form-stack">
                  <label>
                    Student
                    <Pick
                      label="Student for this reteach plan"
                      value={audience}
                      onChange={setAudience}
                      options={[
                        { value: "", label: "Choose a student" },
                        ...(suggestedIds.length
                          ? [
                              {
                                value: "suggested",
                                label: `Suggested group · ${suggestedIds.length} students`,
                              },
                            ]
                          : []),
                        ...(savedPlan && savedPlan.studentIds.length > 1
                          ? [
                              {
                                value: "saved",
                                label: "Saved group · " + lessonAudience(savedPlan, w.students),
                              },
                            ]
                          : []),
                        ...students.map((st) => ({
                          value: st.id,
                          label: st.name,
                        })),
                      ]}
                    />
                  </label>
                  <label>
                    Focus skill
                    <Pick
                      value={standard}
                      onChange={changeFocus}
                      disabled={aiBusy}
                      label="Reteach standard"
                      options={catalog.map((s) => ({
                        value: s.code,
                        label: s.title,
                      }))}
                    />
                  </label>
                  <label>
                    Time together
                    <Pick
                      value={duration}
                      onChange={setDuration}
                      label="Lesson duration"
                      options={["10", "15", "20"].map((v) => ({
                        value: v,
                        label: v + " minutes",
                      }))}
                    />
                  </label>
                  {/* The teaching-approach switch lives in the Lesson Flow
                      section now (Ricky, 13 Nov 2026), not here as a standalone
                      control -- the generated flow is where the approach
                      actually changes. */}
                  <label>
                    Teaching date
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                  <div className="lesson-audience">
                    <span className="eyebrow">WHO IT’S FOR</span>
                    <AvatarStack students={group} />
                    <span>
                      {group.length === 1
                        ? group[0].name
                        : group.length
                          ? group.length + " students in saved plan"
                          : "The whole class (or choose students)"}
                    </span>
                  </div>
                  {showFocus && (
                    <label className="lesson-focus-field">
                      Focus
                      <textarea
                        value={focusText}
                        onChange={(e) => setFocusText(e.target.value)}
                        placeholder="What to target — e.g. the misconception these students showed."
                      />
                      <span className="field-help">
                        We aim the lesson at this. Edit it, or clear it to teach the standard fresh.
                      </span>
                    </label>
                  )}
                  {mistakes.length > 0 && (
                    <p className="field-help lesson-mistakes">
                      An AI lesson is also aimed at the kinds of mistake you confirmed on this standard: {mistakes.join(", ")}. No name
                      goes with them.
                    </p>
                  )}
                  <label>
                    Would you like to add a theme or backdrop to your lesson plan?
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value.slice(0, 200))}
                      maxLength={200}
                      placeholder="Optional — e.g. “space adventure”. Not saved with the plan."
                    />
                  </label>
                  <Action
                    onClick={saveLesson}
                    disabled={busy || !date}
                  >
                    <Plus size={16} />
                    {savedId ? "Update saved plan" : "Save to lesson plans"}
                  </Action>
                  <span className="field-help">
                    Below the plan, generate a full AI lesson — Visual, Hands-on
                    and Auditory, which you switch between in the Lesson Flow.
                  </span>
                </div>
              </aside>
              <div className="lesson-workspace">
                <div className="lesson-heading">
                  <div>
                    <Pill tone="green">{s.code}</Pill>
                    <Pill>
                      {custom
                        ? edited
                          ? "Edited lesson · Saved with your changes"
                          : "AI lesson plan · Review before teaching"
                        : "Prepared lesson · Editable"}
                    </Pill>
                    <h2>{s.title}</h2>
                    <p>{content.objective}</p>
                    {custom && generateMs !== null && !edited && (
                      <p className="cell-meta lesson-generated-in">
                        Generated in {(generateMs / 1000).toFixed(1)} s · Visual, Hands-on and Auditory
                      </p>
                    )}
                  </div>
                  <button
                    className="icon-button"
                    aria-label="Print lesson"
                    onClick={() => printLesson()}
                  >
                    <Printer size={20} />
                  </button>
                </div>
                <div className="editor-bar">
                  <span>
                    {editing
                      ? "Editing this plan. Your changes stay with the lesson when you save it."
                      : "This plan is editable. Change any phase, practice task, or exit question."}
                  </span>
                  <div>
                    {custom && hasCuratedLesson(s) && (
                      <Action
                        variant="secondary small"
                        disabled={aiBusy}
                        onClick={() => {
                          setRegenerated({});
                          setCustom(undefined);
                          setEdited(false);
                          setEditing(false);
                        }}
                      >
                        <Undo2 size={14} />
                        Restore prepared lesson
                      </Action>
                    )}
                    <Action
                      variant={editing ? "small" : "secondary small"}
                      disabled={aiBusy}
                      onClick={() => {
                        if (!editing && !custom)
                          setCustom(structuredClone(content));
                        setEditing(!editing);
                      }}
                    >
                      {editing ? <Check size={14} /> : <Pencil size={14} />}
                      {editing ? "Done editing" : "Edit lesson"}
                    </Action>
                  </div>
                </div>
                {editing && custom ? (
                  <LessonEditor
                    // The version on screen: switching approach edits that one.
                    key={modality}
                    content={{ ...custom, ...flowFor(custom, modality) }}
                    onChange={(next) => {
                      setCustom(
                        custom.flows
                          ? withFlow({ ...next, materials: custom.materials, phases: custom.phases }, modality, {
                              materials: next.materials,
                              phases: next.phases,
                            })
                          : next,
                      );
                      setEdited(true);
                    }}
                  />
                ) : (
                <>
                {lessonProblems(content).some((q) => checking.includes(q)) && (
                  <p className="field-help lesson-checking" role="status">
                    Checking the answers a second time. You can keep working.
                  </p>
                )}
                {slips.length > 0 && (
                  <p className="slip-note lesson-slips" role="status">
                    {slips.length === 1 ? "One printed answer looks wrong" : slips.length + " printed answers look wrong"}:{" "}
                    {slips.map((x) => (x.section === "exit" ? "exit ticket" : "practice") + " question " + (x.index + 1)).join(", ")}. Check before you print. You can change an answer under Edit lesson.
                  </p>
                )}
                <Tabs value={lessonTab} onValueChange={setLessonTab}>
                  <TabsList className="text-tabs">
                    <TabsTrigger value="lesson">Lesson flow</TabsTrigger>
                    <TabsTrigger value="practice">
                      Targeted practice
                    </TabsTrigger>
                    <TabsTrigger value="exit">Exit ticket</TabsTrigger>
                    {content.game && <TabsTrigger value="game">Game-Based Learning</TabsTrigger>}
                    {content.performanceTask && <TabsTrigger value="task">Performance Task</TabsTrigger>}
                  </TabsList>
                  <TabsContent value="lesson">
                    {/* The teaching-approach switch (Ricky, 13 Nov 2026): it
                        lives here, inside Lesson Flow, so switching Visual /
                        Hands-on / Auditory changes the flow in place. */}
                    <div className="lesson-flow-approach">
                      <label className="eyebrow">Teaching Approach</label>
                      {/* These tabs change the flow below rather than a panel
                          of their own, so they name no panel to a screen reader. */}
                      <Tabs value={modality} onValueChange={setModality}>
                        <TabsList className="modality-tabs">
                          <TabsTrigger value="Visual" aria-controls={undefined}>
                            <Eye size={18} />
                            Visual
                          </TabsTrigger>
                          <TabsTrigger value="Kinesthetic" aria-controls={undefined}>
                            <Hand size={18} />
                            Hands-on
                          </TabsTrigger>
                          <TabsTrigger value="Auditory" aria-controls={undefined}>
                            <Headphones size={18} />
                            Auditory
                          </TabsTrigger>
                        </TabsList>
                      </Tabs>
                    </div>
                    {/* The approach-specific framing that used to live in its own
                        "Teaching approach" tab (Ricky, 13 Nov 2026): it belongs
                        here, under the switch, so changing the approach changes
                        this too. */}
                    <div className="modality-intro">
                      <span className="soft-icon">
                        {modality === "Visual" ? (
                          <Eye size={24} />
                        ) : modality === "Kinesthetic" ? (
                          <Hand size={24} />
                        ) : (
                          <Headphones size={24} />
                        )}
                      </span>
                      <div>
                        <h3>
                          {modality === "Kinesthetic"
                            ? "Learning through doing"
                            : modality === "Auditory"
                              ? "Let the thinking be heard"
                              : "Make the thinking visible"}
                        </h3>
                        <p>{adaptations[modality]}</p>
                      </div>
                    </div>
                    {modality === "Visual" && s.code === "4.NBT.B.5" ? (
                      <AreaModel />
                    ) : (
                      <div className="adaptation-activity">
                        <span className="eyebrow">TRY IT TOGETHER</span>
                        <h3>
                          {modality === "Kinesthetic"
                            ? "Build, arrange, explain."
                            : modality === "Auditory"
                              ? "Think, tell, listen."
                              : "Notice, connect, explain."}
                        </h3>
                        <ol>
                          {(modality === "Kinesthetic"
                            ? [
                                "Write each step or supporting detail on a separate card.",
                                "Ask students to arrange the cards into a model or explanation.",
                                "Swap arrangements with a partner and justify one change.",
                              ]
                            : modality === "Auditory"
                              ? [
                                  "Read the task aloud without showing the numbers or answer choices.",
                                  "Have students explain what they know and what they need to find.",
                                  "Let a partner repeat the plan before either student writes.",
                                ]
                              : [
                                  "Highlight the question in one color and relevant evidence in another.",
                                  "Draw a bar model, area model, or idea-and-detail organizer.",
                                  "Connect each part of the visual to one sentence of reasoning.",
                                ]
                          ).map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ol>
                        {/* A lesson whose full version did not come back has
                            no practice yet (review of #199). */}
                        {content.practice[0] && (
                          <div className="practice-prompt">
                            <MathText text={content.practice[0].q} />
                          </div>
                        )}
                      </div>
                    )}
                    <p className="method-note">
                      These are flexible instructional approaches, not fixed
                      labels for how a child learns.
                    </p>
                    {content.flows && (
                      <p className="cell-meta lesson-version-note">
                        {hasFlow(content, modality)
                          ? "The " + approachLabel(modality) + " version. Switch the teaching approach to see the others."
                          : "The " + approachLabel(modality) + " version didn't come back, so this is the " +
                            approachLabel(TEACHING_APPROACHES.find((x) => hasFlow(content, x)) ?? "Visual") +
                            " one. Generate again to try once more."}
                      </p>
                    )}
                    <div className="lesson-materials">
                      <BookOpen size={17} />
                      <span>
                        <strong>Bring along:</strong>{" "}
                        {flowFor(content, modality).materials.join(" · ")}
                      </span>
                    </div>
                    <div className="lesson-timeline">
                      {flowFor(content, modality).phases.map((p, i) => {
                        const boundaries = [0, 2, 5, 9, 12, 15].map((n) =>
                          Math.round((n * Number(duration)) / 15),
                        );
                        return (
                          <article key={p.name}>
                            <div className={"timeline-point c" + i}>
                              <span>{String(i + 1).padStart(2, "0")}</span>
                            </div>
                            <div className="timeline-content">
                              <div>
                                <h3>{p.name}</h3>
                                <span>
                                  <Clock size={13} />
                                  {custom
                                    ? p.time
                                    : boundaries[i] +
                                      "–" +
                                      boundaries[i + 1]}{" "}
                                  min
                                </span>
                              </div>
                              <p>{p.text}</p>
                              {i === 1 && s.code === "4.NBT.B.5" && (
                                <div className="equation-callout">
                                  <span>20 × 4 = 80</span>
                                  <Plus size={16} />
                                  <span>3 × 4 = 12</span>
                                  <strong>92</strong>
                                </div>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    <Insight>
                      Aim for a clear explanation, not just a correct answer.
                      That’s where the next teaching move becomes visible.
                    </Insight>
                  </TabsContent>
                  <TabsContent value="practice">
                    <div className="practice-header">
                      <div>
                        <h3>A little scaffold. A little stretch.</h3>
                        <p>
                          Five tasks that progress from support to explanation.
                        </p>
                      </div>
                      <div className="practice-actions">
                        {aiReady && (
                          <Action
                            variant="secondary small"
                            disabled={!!addingTo || aiBusy}
                            onClick={() => void addQuestion("practice")}
                          >
                            {addingTo === "practice" ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}
                            Add question
                          </Action>
                        )}
                        <Action
                          variant="secondary small"
                          onClick={() => printLesson(true)}
                        >
                          <Printer size={15} />
                          Print practice
                        </Action>
                      </div>
                    </div>
                    <label className="switch-label">
                      <Switch
                        checked={answerKeys}
                        onCheckedChange={setAnswerKeys}
                      />
                      Show teacher answer key
                    </label>
                    <div className="practice-list">
                      {content.practice.map((p, i) => (
                        <article key={i}>
                          <span>{String(i + 1).padStart(2, "0")}</span>
                          <div>
                            <Pill>
                              {[
                                "Start here",
                                "Build confidence",
                                "Try independently",
                                "Apply it",
                                "Explain the thinking",
                              ][i] || "Practice"}
                            </Pill>
                            <p><MathText text={p.q} /></p>
                            {answerKeys && (
                              <div className="answer-key">
                                <Check size={15} />
                                <MathText text={p.a} />
                              </div>
                            )}
                            {answerKeys && <SlipNote item={p} />}
                          </div>
                        </article>
                      ))}
                    </div>
                  </TabsContent>
                  <TabsContent value="exit">
                    <div className="exit-intro">
                      <span className="soft-icon">
                        <Target size={25} />
                      </span>
                      <h3>Did it click?</h3>
                      <p>Two focused questions to see what changed.</p>
                    </div>
                    <div className="practice-list">
                      {content.exit.map((p, i) => (
                        <article key={i}>
                          <span>{i + 1}</span>
                          <div>
                            <p><MathText text={p.q} /></p>
                            <details className="answer-detail">
                              <summary>Teacher answer key</summary>
                              <p><MathText text={p.a} /></p>
                              <SlipNote item={p} />
                            </details>
                          </div>
                        </article>
                      ))}
                    </div>
                    <div className="exit-actions">
                      {aiReady && (
                        <Action
                          variant="secondary"
                          disabled={!!addingTo || aiBusy}
                          onClick={() => void addQuestion("exit")}
                        >
                          {addingTo === "exit" ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
                          Add question
                        </Action>
                      )}
                      <Action
                        variant="secondary"
                        onClick={() =>
                          printHtml(
                            s.title + " · Exit ticket",
                            mathTextToHtml(
                              "Name: __________________     Date: ______________\n\n" +
                                content.exit
                                  .map((p, i) => i + 1 + ". " + p.q + "\n\n\n\n")
                                  .join("\n"),
                              { mathml: supportsMathML() },
                            ),
                          )
                        }
                      >
                        <Printer size={16} />
                        Print exit ticket
                      </Action>
                      <Action
                        onClick={async () => {
                          if (savedId) {
                            const lesson = w.lessons.find(
                              (l) => l.id === savedId,
                            );
                            if (lesson) setCheckLesson(lesson);
                          } else
                            toast.info(
                              "Add this lesson to your teaching plan first, then record results.",
                            );
                        }}
                      >
                        <Check size={16} />
                        Record results
                      </Action>
                    </div>
                  </TabsContent>
                  {content.game && (
                    <TabsContent value="game">
                      <div className="lesson-extra">
                        <span className="eyebrow">GAME-BASED LEARNING</span>
                        <h3>{content.game.title}</h3>
                        {content.game.materials.length > 0 && (
                          <p className="cell-meta">Materials: {content.game.materials.join(" · ")}</p>
                        )}
                        <ol>
                          {content.game.steps.map((step, i) => (
                            <li key={i}><MathText text={step} /></li>
                          ))}
                        </ol>
                        <p className="lesson-extra-why">
                          <strong>How it practises the standard:</strong> {content.game.connection}
                        </p>
                      </div>
                    </TabsContent>
                  )}
                  {content.performanceTask && (
                    <TabsContent value="task">
                      <div className="lesson-extra">
                        <span className="eyebrow">PERFORMANCE TASK</span>
                        <h3>{content.performanceTask.title}</h3>
                        <p className="cell-meta">
                          {content.performanceTask.minutes} minutes · {content.performanceTask.groupSize}
                        </p>
                        <p><MathText text={content.performanceTask.scenario} /></p>
                        <ol>
                          {content.performanceTask.steps.map((step, i) => (
                            <li key={i}><MathText text={step} /></li>
                          ))}
                        </ol>
                        <span className="cell-meta">Success looks like</span>
                        <ul>
                          {content.performanceTask.success.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    </TabsContent>
                  )}
                </Tabs>
                </>
                )}
                <div className="ai-plan-cta">
                  <span className="soft-icon">
                    <Sparkles size={22} />
                  </span>
                  <div>
                    <h3>
                      Generate a {modalityLabel.toLowerCase()} lesson plan with
                      AI
                    </h3>
                    <p>
                      A complete {duration}-minute plan for {s.title} built
                      around the {modalityLabel.toLowerCase()} approach:
                      objective, materials, timed phases, five practice tasks,
                      and an exit ticket. Edit anything, then save it to your
                      lesson plans.
                    </p>
                  </div>
                  <div>
                    <Action
                      onClick={generateAI}
                      disabled={!aiReady || aiBusy || busy}
                    >
                      {aiBusy ? (
                        <LoaderCircle className="spin" size={16} />
                      ) : (
                        <Sparkles size={16} />
                      )}
                      {aiBusy ? "Building your plan…" : "Generate an AI lesson plan"}
                    </Action>
                    <Action
                      variant="secondary"
                      onClick={saveLesson}
                      disabled={busy || aiBusy || !date}
                    >
                      <Plus size={16} />
                      {savedId ? "Update saved plan" : "Save to lesson plans"}
                    </Action>
                  </div>
                </div>
                {!aiReady && (
                  <p className="field-help">
                    Generating a plan needs the AI connection under Settings.
                    The lesson above can be edited and saved now.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <ReteachStart
              standard={s}
              catalog={catalog}
              onChoose={changeFocus}
              onGenerate={generateAI}
              creating={aiBusy}
              notes={notes}
              onNotes={setNotes}
              focus={focusText}
              onFocus={setFocusText}
              showFocus={showFocus}
              duration={duration}
              onDuration={setDuration}
            />
          )}
        </TabsContent>
        <TabsContent value="plan">
          {aiBusy && (
            <p className="field-help" role="status">
              Your lesson is still being written. Opening another plan now would
              lose it — this waits until it&rsquo;s done.
            </p>
          )}
          {plans.length ? (
            <div className="saved-plans">
              {plans.map((l) => (
                <section
                  className={
                    "panel saved-plan " + (l.completed ? "completed" : "")
                  }
                  key={l.id}
                >
                  <span className="plan-date">
                    <CalendarDays size={19} />
                    {new Date(l.date + "T12:00:00").toLocaleDateString(
                      "en-US",
                      { month: "short", day: "numeric" },
                    )}
                  </span>
                  <div>
                    <Pill tone={l.completed ? "green" : "neutral"}>
                      {l.completed ? "Taught & checked" : "Ready to teach"}
                    </Pill>
                    <h2>{l.title}</h2>
                    <p>
                      {l.standard} · {l.duration} minutes · {l.modality} ·{" "}
                      {lessonAudience(l, w.students)}
                    </p>
                    {l.notes && <p className="saved-note">{l.notes}</p>}
                  </div>
                  <div className="plan-card-actions">
                    <Action
                      variant="secondary small"
                      disabled={aiBusy}
                      onClick={() => {
                        setTab("build");
                        go("/lessons?lesson=" + l.id);
                      }}
                    >
                      <Eye size={15} />
                      Open lesson
                    </Action>
                    <Action
                      variant="small"
                      onClick={() => {
                        setCheckLesson(l);
                        setExitScores({});
                      }}
                    >
                      <CheckCircle2 size={15} />
                      {l.completed ? "Update check" : "Record exit check"}
                    </Action>
                    <button
                      className="icon-button"
                      aria-label={"Remove lesson " + l.title}
                      onClick={() => setDeleteId(l.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <EmptyState
              title="A little planning. A lot more clarity."
              description="Generate or build a reteach lesson and save it here. Your edits, notes, and teaching dates stay with each plan."
            >
              <Action onClick={() => setTab("build")}>
                Build your first lesson plan
                <ArrowRight size={16} />
              </Action>
            </EmptyState>
          )}
        </TabsContent>
      </Tabs>
      </>
      )}
      <Modal
        open={!!checkLesson}
        onClose={() => setCheckLesson(null)}
        title="Did the lesson make a difference?"
        description="Record how many of the two exit questions each student answered correctly. Leave unassessed students blank."
      >
        <div className="exit-score-list">
          {checkLesson && !checkLesson.studentIds.length && (
            <p className="cell-meta">A whole-class lesson: everyone in the class is listed.</p>
          )}
          {checkLesson &&
            exitCheckStudents(checkLesson, w.students)
            .map((st) => (
              <div key={st.id}>
                <Avatar student={st} size="small" />
                <span>{st.name}</span>
                <Pick
                  label={"Exit result for " + st.name}
                  value={exitScores[st.id] ?? ""}
                  onChange={(v) => setExitScores({ ...exitScores, [st.id]: v })}
                  options={[
                    { value: "", label: "Not checked" },
                    { value: "0", label: "0 of 2" },
                    { value: "1", label: "1 of 2" },
                    { value: "2", label: "2 of 2" },
                  ]}
                />
              </div>
            ))}
        </div>
        <Action
          onClick={recordExit}
          disabled={busy || !Object.values(exitScores).some((v) => v !== "")}
        >
          Save results & update mastery
          <Check size={16} />
        </Action>
      </Modal>
      <AlertDialog
        open={confirmNew}
        onOpenChange={(v) => {
          if (!v) {
            setConfirmNew(false);
            setPendingFocus(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingFocus !== null ? "Change the focus skill?" : "Start a new lesson plan?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Your current lesson hasn&rsquo;t been saved.{" "}
              {pendingFocus !== null ? "Changing the focus skill" : "Starting a new plan"}{" "}
              will clear what&rsquo;s on screen. Save it first if you want to
              keep it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDiscard}>
              {pendingFocus !== null ? "Change focus" : "Start new plan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!deleteId}
        onOpenChange={(v) => !v && setDeleteId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove this lesson from your plan?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Previously recorded student evidence will remain in their mastery
              history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep lesson</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                save(
                  { ...w, lessons: w.lessons.filter((l) => l.id !== deleteId) },
                  "Lesson removed",
                );
                setDeleteId(null);
              }}
            >
              Remove lesson
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * "Plan your Next Unit" (Ricky, 13 Nov 2026): the teacher picks one or more of
 * the NEXT unit's standards -- catalog standards the class has NOT been tested
 * on yet -- and we build a lesson for them that heads off the class's most
 * common errors on the standards it HAS been tested on. The error counts shown
 * (and sent) are the class-level super-grid aggregate: fixed-list error-type
 * names and counts, never a student name, id, answer or per-student score. If
 * the class has no tagged errors yet, we say so and still let them generate.
 */
function NextUnitStart({
  catalog,
  tested,
  commonErrors,
  selected,
  onSelect,
  duration,
  onDuration,
  notes,
  onNotes,
  onGenerate,
  creating,
}: {
  catalog: Standard[];
  tested: Set<string>;
  commonErrors: { name: string; count: number }[];
  selected: string[];
  onSelect: (codes: string[]) => void;
  duration: string;
  onDuration: (value: string) => void;
  notes: string;
  onNotes: (value: string) => void;
  onGenerate: () => void;
  creating: boolean;
}) {
  const { aiReady } = useTeacher();
  // The next unit's standards: catalog (built-in + the class's custom and
  // shared) standards not yet on the super grid.
  const untested = catalog.filter((s) => !tested.has(s.code));
  const chosen = new Set(selected);
  // At most four standards per lesson -- the request carries the first as the
  // standard and up to three more as alsoStandards (the schema's cap). A fifth
  // tick is refused and the note says why (review of #219, SF6).
  const MAX_NEXT_UNIT = 4;
  const atCap = selected.length >= MAX_NEXT_UNIT;
  const toggle = (code: string) => {
    if (chosen.has(code)) onSelect(selected.filter((c) => c !== code));
    else if (!atCap) onSelect([...selected, code]);
  };
  return (
    <div className="reteach-start next-unit-start">
      <section className="panel">
        <h2>Plan your Next Unit</h2>
        <p>
          Pick the standard (or standards) you’re teaching next. We’ll build a lesson for{" "}
          {selected.length > 1 ? "them" : "it"} that heads off the mistakes your class has made most
          often so far — so the new unit lands the first time.
        </p>
        <section className="next-unit-errors">
          <h3>What it will head off</h3>
          {commonErrors.length ? (
            <>
              <ul className="dok-cell-errors">
                {commonErrors.map((e) => (
                  <li key={e.name}>
                    <strong>{e.name}</strong>
                    <span>
                      {e.count} answer{e.count === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="cell-meta">
                These are the class’s most common error types across the standards it has been
                tested on. Only these error-type names and counts are sent to the AI — never a
                student’s name, answer or score.
              </p>
            </>
          ) : (
            <p className="cell-meta">
              No common error types are tagged for this class yet, so this lesson teaches the new
              standard{selected.length > 1 ? "s" : ""} without that extra aim. Tag error types as you
              grade, and future next-unit lessons will use them.
            </p>
          )}
        </section>
        {untested.length ? (
          <fieldset className="next-unit-standards">
            <legend>Next unit’s standard{untested.length === 1 ? "" : "s"}</legend>
            <p className="cell-meta next-unit-cap">
              Pick up to four standards for one lesson{atCap ? " — that’s the most; untick one to swap" : ""}.
            </p>
            <div className="next-unit-standard-list">
              {untested.map((s) => (
                <label key={s.code} className={chosen.has(s.code) ? "is-selected" : ""}>
                  <Checkbox
                    checked={chosen.has(s.code)}
                    disabled={atCap && !chosen.has(s.code)}
                    onCheckedChange={() => toggle(s.code)}
                    aria-label={s.code + " " + s.title}
                  />
                  <span>
                    <strong>{s.code}</strong>
                    {s.title}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : catalog.length === 0 ? (
          <p className="cell-meta">
            This class has no standards yet. Add standards for this grade and framework (or scan a
            test) and they’ll show up here to plan from.
          </p>
        ) : (
          <p className="cell-meta">
            Every standard in this grade and framework has already been tested with this class, so
            there’s no untested “next unit” to plan from here. Use Reteach a Standard instead.
          </p>
        )}
        <label className="block-label">
          Would you like to add a theme or backdrop to your lesson plan?
          <textarea
            value={notes}
            onChange={(e) => onNotes(e.target.value.slice(0, 200))}
            maxLength={200}
            placeholder="Optional — e.g. “space adventure”. Not saved with the plan."
          />
        </label>
        <div className="form-grid">
          <label>
            Time together
            <Pick
              label="Lesson duration"
              value={duration}
              onChange={onDuration}
              options={["10", "15", "20"].map((v) => ({ value: v, label: v + " minutes" }))}
            />
          </label>
        </div>
        <Action onClick={onGenerate} disabled={!aiReady || creating || !selected.length}>
          {creating ? <LoaderCircle size={17} className="spin" /> : <Sparkles size={17} />}
          {creating ? "Building your plan…" : "Generate an AI lesson plan"}
        </Action>
        {creating && (
          <p className="field-help" role="status">
            Your lesson is still being written.
          </p>
        )}
      </section>
    </div>
  );
}

function ReteachStart({
  standard,
  catalog,
  onChoose,
  onGenerate,
  creating,
  notes,
  onNotes,
  focus,
  onFocus,
  showFocus,
  duration,
  onDuration,
}: {
  standard: Standard | undefined;
  catalog: Standard[];
  onChoose: (code: string) => void;
  onGenerate: () => void;
  creating: boolean;
  notes: string;
  onNotes: (value: string) => void;
  focus: string;
  onFocus: (value: string) => void;
  showFocus: boolean;
  duration: string;
  onDuration: (value: string) => void;
}) {
  const { assessments, students, aiReady, go } = useTeacher();
  const params = useSearchParams();
  const assessmentsWithNeeds = assessments.filter((assessment) =>
    assessment.responses.some(
      (response) => response.verified && !response.correct,
    ),
  );
  const [assessmentId, setAssessmentId] = useState(
    params.get("assessment") || assessmentsWithNeeds[0]?.id || "",
  );
  useEffect(() => {
    const requested = params.get("assessment");
    if (
      requested &&
      assessments.some((assessment) => assessment.id === requested)
    )
      setAssessmentId(requested);
    else if (!assessments.some((assessment) => assessment.id === assessmentId))
      setAssessmentId(assessmentsWithNeeds[0]?.id || "");
  }, [params, assessments.length]);
  const chosenAssessment = assessments.find(
    (assessment) => assessment.id === assessmentId,
  );
  const problemGroups = chosenAssessment
    ? chosenAssessment.questions
        .filter(
          (question) =>
            question.verified && !question.excluded && question.standard,
        )
        .map((question) => ({
          question,
          students: [
            ...new Set(
              chosenAssessment.responses
                .filter(
                  (response) =>
                    response.questionId === question.id &&
                    response.verified &&
                    !response.correct,
                )
                .map((response) => response.studentId),
            ),
          ],
        }))
        .filter((group) => group.students.length)
        .sort((a, b) => b.students.length - a.students.length)
    : [];
  const needs = assessments
    .flatMap((a) =>
      a.responses
        .filter((r) => r.verified && !r.correct)
        .map((r) => ({
          a,
          r,
          q: a.questions.find((q) => q.id === r.questionId),
          student: students.find((s) => s.id === r.studentId),
        })),
    )
    .filter((x) => x.q?.verified && !x.q.excluded && x.student);
  const seen = new Set<string>();
  const suggestions = needs
    .filter((x) => {
      const key = x.student!.id + "/" + x.q!.standard;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
  return (
    <div className="reteach-start">
      <section className="panel">
        <h2>
          {standard ? standard.title : "Start with an observed skill gap"}
        </h2>
        <p>
          {standard
            ? "We’ll generate three approaches for your lesson plan — Visual, Hands-on and Auditory — and you can switch between them in the Lesson Flow."
            : "Open a student’s confirmed results to keep the reteaching connected to their work."}
        </p>
        {!standard && assessmentsWithNeeds.length > 0 && (
          <div className="assessment-reteach-picker">
            <label>
              Assessment
              <Pick
                label="Assessment with confirmed missed answers"
                value={assessmentId}
                onChange={setAssessmentId}
                options={assessmentsWithNeeds.map((assessment) => ({
                  value: assessment.id,
                  label: assessment.title,
                }))}
              />
            </label>
            <div className="assessment-problem-list">
              {problemGroups.map(({ question, students: studentIds }) => (
                <button
                  key={question.id}
                  onClick={() =>
                    go(
                      "/lessons?standard=" +
                        encodeURIComponent(question.standard) +
                        "&assessment=" +
                        assessmentId +
                        (studentIds.length === 1
                          ? "&student=" + studentIds[0]
                          : "&students=" + studentIds.join(",")),
                    )
                  }
                >
                  <span className="question-number">Q{question.number}</span>
                  <div>
                    <strong>{question.skill || question.standard}</strong>
                    <span>
                      {question.standard} · {studentIds.length}{" "}
                      {studentIds.length === 1 ? "student" : "students"} need
                      support
                    </span>
                  </div>
                  <ArrowRight size={16} />
                </button>
              ))}
            </div>
          </div>
        )}
        {!standard &&
          !assessmentsWithNeeds.length &&
          suggestions.map(({ a, q, student }) => (
            <button
              key={a.id + student!.id + q!.standard}
              className="saved-support-row"
              onClick={() =>
                go(
                  "/lessons?standard=" +
                    encodeURIComponent(q!.standard) +
                    "&student=" +
                    student!.id +
                    "&assessment=" +
                    a.id,
                )
              }
            >
              <Avatar student={student!} size="small" />
              <div>
                <strong>{student!.name}</strong>
                <span>
                  {q!.skill || q!.standard} · {a.title}
                </span>
              </div>
              <ArrowRight size={16} />
            </button>
          ))}
        {!standard && !assessmentsWithNeeds.length && !suggestions.length && (
          <Action onClick={() => go("/assessments")}>
            Review student work
            <ArrowRight size={16} />
          </Action>
        )}
        {standard && (
          <>
            <div className="available-approaches">
              {[
                ["Visual", Eye],
                ["Kinesthetic", Hand],
                ["Auditory", Headphones],
              ].map(([name, Icon]) => {
                const Glyph = Icon as typeof Eye;
                return (
                  <div key={name as string}>
                    <Glyph size={20} />
                    <h3>
                      {name === "Kinesthetic" ? "Hands-on" : (name as string)}
                    </h3>
                    <p>{adaptations[name as string]}</p>
                  </div>
                );
              })}
            </div>
            {/* No up-front teaching-approach menu (Ricky, 13 Nov 2026): every
                Generate writes all three approaches, so the teacher picks the
                one they want in the Lesson Flow afterwards, not before. */}
            <div className="form-grid">
              <label>
                Time together
                <Pick
                  label="Lesson duration"
                  value={duration}
                  onChange={onDuration}
                  options={["10", "15", "20"].map((v) => ({
                    value: v,
                    label: v + " minutes",
                  }))}
                />
              </label>
            </div>
            {showFocus && (
              <label className="block-label lesson-focus-field">
                Focus
                <textarea
                  value={focus}
                  onChange={(e) => onFocus(e.target.value)}
                  placeholder="What to target — e.g. the misconception these students showed."
                />
                <span className="field-help">We aim the lesson at this. Edit it, or clear it to teach the standard fresh.</span>
              </label>
            )}
            <label className="block-label">
              Would you like to add a theme or backdrop to your lesson plan?
              <textarea
                value={notes}
                onChange={(e) => onNotes(e.target.value.slice(0, 200))}
                maxLength={200}
                placeholder="Optional — e.g. “space adventure”. Not saved with the plan."
              />
            </label>
            <Action onClick={onGenerate} disabled={!aiReady || creating}>
              {creating ? (
                <LoaderCircle size={17} className="spin" />
              ) : (
                <Sparkles size={17} />
              )}
              {creating ? "Building your plan…" : "Generate an AI lesson plan"}
            </Action>
            {!aiReady && (
              <p className="field-help">
                This standard doesn’t have a prepared lesson yet. Connect AI to
                create one, or use a resource from your teaching library.
              </p>
            )}
            <TextLink
              onClick={() =>
                go("/resources?standard=" + encodeURIComponent(standard.code))
              }
            >
              Find or add a teaching resource
            </TextLink>
          </>
        )}
      </section>
      <section className="panel">
        <h2>Choose a focus directly</h2>
        <p>Pick the standard you want to revisit.</p>
        <Pick
          label="Choose a reteach focus"
          value={standard?.code || ""}
          onChange={onChoose}
          disabled={creating}
          options={[
            { value: "", label: "Choose a standard" },
            ...catalog
              .filter((s) => !/not applicable/i.test(s.summary))
              .map((s) => ({ value: s.code, label: s.code + " · " + s.title })),
          ]}
        />
        {creating && (
          <p className="field-help" role="status">Your lesson is still being written.</p>
        )}
        <div className="reteach-library-link">
          <TextLink onClick={() => go("/resources")}>
            Browse teaching resources
          </TextLink>
        </div>
      </section>
    </div>
  );
}

/** How long a second check may take before the teacher is told it did not run. */
const SECOND_CHECK_MS = 45_000;

/** A second, separate AI solve of a math lesson's questions (Troy, 22 Dec 2026,
 * GRADE-17). It never costs a credit. Null when it could not run. */
async function solveAgain(problems: string[], grade: number, framework: string): Promise<{ answer: string }[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const d = await Promise.race([
      analyzeRequest({ mode: "key_check", problems, grade, subject: "Math", framework }),
      new Promise<null>((done) => { timer = setTimeout(() => done(null), SECOND_CHECK_MS); }),
    ]);
    const answers = d?.result.answers as { answer: string }[] | undefined;
    return answers?.some((x) => x.answer) ? answers : null;
  } catch (e) {
    logAppEvent("ai_failure", { message: "lesson answers not checked: " + describeFailure(e, ""), detail: { mode: "key_check", kind: "error" } });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** A printed answer that looks wrong (lib/lesson-check.ts). */
function SlipNote({ item }: { item: { q: string; a: string; check?: string } }) {
  const slip = answerNote(item);
  return slip ? <p className="slip-note">Check this answer: {slip}</p> : null;
}

function LessonEditor({
  content,
  onChange,
}: {
  content: LessonContent;
  onChange: (next: LessonContent) => void;
}) {
  // Materials are edited as one comma-separated line and committed on blur.
  const [materials, setMaterials] = useState(content.materials.join(", "));
  const update = (patch: Partial<LessonContent>) =>
    onChange({ ...content, ...patch });
  const pairs = (
    key: "practice" | "exit",
    title: string,
    addLabel: string,
  ) => (
    <div className="editor-group">
      <header>
        <h3>{title}</h3>
        <Action
          variant="secondary small"
          onClick={() => update({ [key]: [...content[key], { q: "", a: "" }] })}
        >
          <Plus size={14} />
          {addLabel}
        </Action>
      </header>
      {content[key].map((item, index) => (
        <div className="editor-row" key={index}>
          <span>{index + 1}</span>
          <div>
            <textarea
              aria-label={title + " question " + (index + 1)}
              value={item.q}
              placeholder="Question or task"
              onChange={(e) =>
                update({
                  [key]: content[key].map((x, i) =>
                    // A new question was never checked.
                    i === index ? { q: e.target.value, a: x.a } : x,
                  ),
                })
              }
            />
            <input
              aria-label={title + " answer " + (index + 1)}
              value={item.a}
              placeholder="Teacher answer key"
              onChange={(e) =>
                update({
                  [key]: content[key].map((x, i) =>
                    i === index ? { ...x, a: e.target.value } : x,
                  ),
                })
              }
            />
            <SlipNote item={item} />
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label={"Remove " + title.toLowerCase() + " item " + (index + 1)}
            disabled={content[key].length <= 1}
            onClick={() =>
              update({ [key]: content[key].filter((_, i) => i !== index) })
            }
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
    </div>
  );
  return (
    <div className="lesson-editor">
      <label>
        Objective
        <textarea
          value={content.objective}
          onChange={(e) => update({ objective: e.target.value })}
        />
      </label>
      <label>
        Materials (separate with commas)
        <input
          value={materials}
          onChange={(e) => setMaterials(e.target.value)}
          onBlur={() =>
            update({
              materials: materials
                .split(",")
                .map((m) => m.trim())
                .filter(Boolean),
            })
          }
        />
      </label>
      <div className="editor-group">
        <header>
          <h3>Lesson phases</h3>
          <Action
            variant="secondary small"
            onClick={() =>
              update({
                phases: [
                  ...content.phases,
                  { time: "", name: "New phase", text: "" },
                ],
              })
            }
          >
            <Plus size={14} />
            Add phase
          </Action>
        </header>
        {content.phases.map((phase, index) => (
          <div className="editor-row" key={index}>
            <span>{index + 1}</span>
            <div>
              <div className="two">
                <input
                  aria-label={"Minutes for phase " + (index + 1)}
                  value={phase.time}
                  placeholder="0–2"
                  onChange={(e) =>
                    update({
                      phases: content.phases.map((x, i) =>
                        i === index ? { ...x, time: e.target.value } : x,
                      ),
                    })
                  }
                />
                <input
                  aria-label={"Name for phase " + (index + 1)}
                  value={phase.name}
                  placeholder="Phase name"
                  onChange={(e) =>
                    update({
                      phases: content.phases.map((x, i) =>
                        i === index ? { ...x, name: e.target.value } : x,
                      ),
                    })
                  }
                />
              </div>
              <textarea
                aria-label={"Notes for phase " + (index + 1)}
                value={phase.text}
                placeholder="What you and the students do during this phase"
                onChange={(e) =>
                  update({
                    phases: content.phases.map((x, i) =>
                      i === index ? { ...x, text: e.target.value } : x,
                    ),
                  })
                }
              />
            </div>
            <button
              className="icon-button"
              type="button"
              aria-label={"Remove phase " + (index + 1)}
              disabled={content.phases.length <= 1}
              onClick={() =>
                update({ phases: content.phases.filter((_, i) => i !== index) })
              }
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
      {pairs("practice", "Targeted practice", "Add task")}
      {pairs("exit", "Exit ticket", "Add question")}
    </div>
  );
}

export function ResourcesView() {
  const { w, classroom, catalog, save, busy } = useTeacher(),
    params = useSearchParams();
  const [category, setCategory] = useState("All resources"),
    [query, setQuery] = useState(""),
    [detail, setDetail] = useState<Resource | null>(null),
    [add, setAdd] = useState(false),
    [title, setTitle] = useState(""),
    [standard, setStandard] = useState(catalog[0]?.code || ""),
    [content, setContent] = useState(""),
    [pages, setPages] = useState(""),
    [upload, setUpload] = useState<{ id: string; name: string } | null>(null),
    [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (params.get("category")) setCategory(params.get("category")!);
    if (params.get("standard")) setQuery(params.get("standard")!);
  }, [params]);
  const resources = [
      ...resourceCatalog(),
      ...w.resources.filter((r) => !r.classId || r.classId === classroom.id),
    ],
    filtered = resources.filter(
      (r) =>
        (category === "All resources" ||
          (category === "My curriculum" && r.uploadId) ||
          r.category === category) &&
        (r.title + " " + r.standard + " " + r.content)
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
  const cats = [
    "All resources",
    "Watch",
    "Teach",
    "Practice",
    "Manipulative",
    "Game",
    "Intervention",
    "Enrichment",
    "My curriculum",
  ];
  async function uploadCurriculum(f: File | undefined) {
    if (!f) return;
    setUploading(true);
    try {
      const d = await uploadFile(await uprightPage(f));
      setUpload(d);
      if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
    } catch (e) {
      toast.error(describeFailure(e, "Upload failed"));
    } finally {
      setUploading(false);
    }
  }
  async function addResource() {
    if (!title.trim()) return;
    if (
      await save(
        {
          ...w,
          resources: [
            {
              id: crypto.randomUUID(),
              classId: classroom.id,
              title: title.trim(),
              category: "My curriculum",
              standard,
              content: content.trim(),
              pages: pages.trim(),
              ...(upload ? { uploadId: upload.id } : {}),
            },
            ...w.resources,
          ],
        },
        "Your curriculum resource is saved",
      )
    ) {
      setAdd(false);
      setTitle("");
      setContent("");
      setUpload(null);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="A LITTLE INSPIRATION, RIGHT WHEN YOU NEED IT"
        title="Teaching resources"
        description="Find a resource for the standard and approach you’re working on."
      >
        <Action onClick={() => setAdd(true)}>
          <Upload size={17} />
          Add my curriculum
        </Action>
      </PageTitle>
      <div className="filter-bar">
        <label className="search-box">
          <Search size={17} />
          <input
            aria-label="Search teaching resources"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a skill, activity, or resource…"
          />
        </label>
        <Pick
          label="Resource category"
          value={category}
          onChange={setCategory}
          options={cats}
        />
        <span className="result-count">{filtered.length} resources</span>
      </div>
      <Tabs value={category} onValueChange={setCategory}>
        <TabsList className="resource-tabs">
          {cats.map((c) => (
            <TabsTrigger key={c} value={c} aria-controls={undefined}>
              {c}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="resources-grid">
        {filtered.map((r, i) => (
          <button
            className="panel resource-card"
            key={r.id}
            onClick={() => setDetail(r)}
          >
            <div className={"resource-art ra" + (i % 4)}>
              <span className="resource-art-label">
                {r.category.toUpperCase()}
              </span>
              <span className="resource-big-icon">
                {r.category === "Watch" ? (
                  <Play size={38} strokeWidth={1.3} />
                ) : r.category === "Game" ? (
                  <Dices size={38} strokeWidth={1.3} />
                ) : r.category === "Manipulative" ? (
                  <Hand size={38} strokeWidth={1.3} />
                ) : r.uploadId ? (
                  <FileText size={38} strokeWidth={1.3} />
                ) : (
                  <BookOpen size={38} strokeWidth={1.3} />
                )}
              </span>
              <div className="resource-art-footer">
                <span>
                  {r.uploadId
                    ? "YOUR CURRICULUM"
                    : "ORIGINAL TEACHING RESOURCE"}
                </span>
                <ArrowUpRight size={22} />
              </div>
            </div>
            <div className="resource-card-body">
              <Pill>{r.standard || "Flexible teaching"}</Pill>
              <h2>{r.title}</h2>
              <p>
                {r.content.slice(0, 110) ||
                  "Your uploaded curriculum, ready when you need it."}
                {r.content.length > 110 ? "…" : ""}
              </p>
              <span>
                {r.pages
                  ? "Pages " + r.pages
                  : r.category === "Watch"
                    ? "Interactive demonstration"
                    : "Ready to use in your classroom"}
              </span>
            </div>
          </button>
        ))}
      </div>
      {!filtered.length && (
        <EmptyState
          title="Let’s fill your toolkit"
          description="Try another category or add a curriculum resource of your own."
        >
          <Action onClick={() => setAdd(true)}>
            Add my curriculum
            <Plus size={16} />
          </Action>
        </EmptyState>
      )}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.title || ""}
        description={
          (detail?.standard || "Flexible teaching") +
          " · " +
          (detail?.category || "")
        }
        wide
      >
        {detail && (
          <>
            {detail.category === "Watch" ? (
              <AreaModel />
            ) : (
              <div className="resource-content">
                {detail.content ||
                  "Open the attached document to use this resource."}
              </div>
            )}
            {detail.pages && (
              <Insight>
                Your saved curriculum reference: pages {detail.pages}. Confirm
                the edition and page numbers before teaching.
              </Insight>
            )}
            <div className="modal-actions">
              {detail.uploadId && (
                <a
                  className="action secondary"
                  href={"/api/uploads/" + detail.uploadId}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileText size={16} />
                  Open curriculum
                  <ArrowUpRight size={16} />
                </a>
              )}
              <Action
                variant="secondary"
                onClick={() =>
                  printContent(
                    detail.title,
                    detail.standard + "\n\n" + detail.content,
                  )
                }
              >
                <Printer size={16} />
                Print resource
              </Action>
            </div>
          </>
        )}
      </Modal>
      <Modal
        open={add}
        onClose={() => setAdd(false)}
        title="Your curriculum belongs here"
        description="Save the resource and tag its skill so you can find it when that need appears."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addResource();
          }}
          className="form-stack"
        >
          <label>
            Resource title
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Unit 2 · Place-value workshop"
            />
          </label>
          <label>
            Aligned skill
            <Pick
              label="Resource standard"
              value={standard}
              onChange={setStandard}
              options={[
                { value: "", label: "Not yet tagged" },
                ...catalog.map((s) => ({
                  value: s.code,
                  label: s.code + " · " + s.title,
                })),
              ]}
            />
          </label>
          <label>
            Page reference (optional)
            <input
              value={pages}
              onChange={(e) => setPages(e.target.value)}
              placeholder="e.g. 217–221"
            />
          </label>
          <label>
            Teaching notes
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="What would you use this for?"
            />
          </label>
          <button
            type="button"
            className="curriculum-upload"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? (
              <LoaderCircle className="spin" size={20} />
            ) : (
              <Upload size={20} />
            )}
            <span>
              {upload ? upload.name : "Attach a PDF or image · Up to 4 MB"}
            </span>
          </button>
          <input
            ref={fileRef}
            aria-label="Upload curriculum file"
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => uploadCurriculum(e.target.files?.[0])}
          />
          <Action type="submit" disabled={busy || uploading || !title.trim()}>
            Save resource
            <Check size={16} />
          </Action>
        </form>
      </Modal>
    </>
  );
}

export function SettingsView() {
  const { w, save, busy, aiReady, readOnly, reload, go, quota } = useTeacher();
  const [teacher, setTeacher] = useState(w.settings.teacherName),
    [school, setSchool] = useState(w.settings.school),
    [erase, setErase] = useState(false),
    [erasing, setErasing] = useState(false),
    [download, setDownload] = useState(false),
    [closeAccount, setCloseAccount] = useState(false),
    [typedEmail, setTypedEmail] = useState(""),
    [closing, setClosing] = useState(false);
  useEffect(() => {
    setTeacher(w.settings.teacherName);
    setSchool(w.settings.school);
  }, [w.settings.teacherName, w.settings.school]);
  const theme = themeById(w.settings.theme).id;
  async function eraseData() {
    setErasing(true);
    try {
      const r = await fetch("/api/workspace", { method: "DELETE" });
      const d = await readJson(r);
      if (!r.ok) throw new Error(d.error);
      await reload();
      setErase(false);
      toast.success(
        "Your workspace records and uploaded documents have been deleted.",
      );
    } catch (e) {
      toast.error(
        describeFailure(e, "Deletion failed. Try again."),
      );
    } finally {
      setErasing(false);
    }
  }
  async function deleteAccount() {
    setClosing(true);
    try {
      const r = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: typedEmail }),
      });
      const d = await readJson(r);
      if (!r.ok) throw new Error(d.error);
      // Their session is already gone server-side. A full navigation rather
      // than a client route change, so nothing in memory outlives the account.
      window.location.href = d.redirect ?? "/?deleted=1";
    } catch (e) {
      toast.error(
        describeFailure(e, "Your account could not be deleted. Nothing was removed."),
      );
      setClosing(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="YOUR SPACE, YOUR WAY"
        title="Settings"
        description="Choose how the workspace looks and manage your account and data."
      />
      <div className="settings-layout">
        <section className="panel settings-card">
          <SectionTitle
            title="Appearance"
            description="Pick a color theme. The layout stays the same; only the palette changes."
          />
          <div className="theme-grid" role="group" aria-label="Color theme">
            {themes.map((t) => (
              <button
                type="button"
                key={t.id}
                className={"theme-swatch " + (theme === t.id ? "selected" : "")}
                style={
                  { "--th": t.hue + "deg", "--ts": String(t.saturation) } as CSSProperties
                }
                aria-pressed={theme === t.id}
                disabled={busy}
                onClick={() =>
                  save(
                    { ...w, settings: { ...w.settings, theme: t.id } },
                    t.name + " theme applied",
                  )
                }
              >
                <span className="preview" aria-hidden="true">
                  <i />
                  <span>
                    <b />
                    <b />
                  </span>
                </span>
                <strong>
                  {t.name}
                  {theme === t.id && <Check size={13} />}
                </strong>
                <small>{t.description}</small>
              </button>
            ))}
          </div>
          <div className="setting-toggle">
            <div>
              <strong>Gentler motion</strong>
              <span>
                Reduce animated entrances, chart effects, and transitions.
              </span>
            </div>
            <Switch
              aria-label="Reduce motion"
              checked={w.settings.reduceMotion}
              disabled={busy}
              onCheckedChange={(v) =>
                save({ ...w, settings: { ...w.settings, reduceMotion: v } })
              }
            />
          </div>
          {/* The school year (lib/school-year.ts): the class super grid reads
              this year's tests. Changing it hides and deletes nothing. */}
          <div className="setting-toggle">
            <div>
              <strong>School year</strong>
              <span>The year your class summaries cover. Changing it deletes nothing.</span>
            </div>
            <Pick
              label="School year"
              value={String(teacherSchoolYear(w))}
              onChange={(v) =>
                save(
                  { ...w, settings: { ...w.settings, schoolYear: Number(v) } },
                  "School year set to " + schoolYearLabel(Number(v)),
                )
              }
              options={[...new Set([...schoolYearOptions(), teacherSchoolYear(w)])]
                .sort()
                .map((y) => ({ value: String(y), label: schoolYearLabel(y) }))}
            />
          </div>
        </section>
        <aside>
          <CreditsSettingsCard quota={quota} />
          <section className="panel settings-card ai-settings">
            <div className="section-heading">
              <span className="soft-icon">
                <Lightbulb size={25} />
              </span>
              <Pill tone={aiReady ? "green" : "amber"}>
                {aiReady ? "Connected" : "Not connected"}
              </Pill>
            </div>
            <h2>Your instructional AI</h2>
            <p>
              {aiReady
                ? "AI reads uploaded work, retrieves state standards, and creates lesson plans for your review."
                : "Connect AI to read PDFs and photographs, retrieve state standards, analyze written work, and generate lesson plans."}
            </p>
            <div className="connection-detail">
              <span>Model</span>
              <strong>GPT-6 Astra</strong>
            </div>
            <div className="connection-detail">
              <span>Teacher review</span>
              <strong>Always required</strong>
            </div>
            {!aiReady && (
              <details className="connection-instructions">
                <summary>Connection setup</summary>
                <p>
                  The app owner can add an OpenAI API key as the hosted
                  OPENAI_API_KEY secret. Models are chosen per task on the admin AI pipeline page. Keep
                  the key out of student documents and client code.
                </p>
                <a
                  className="text-link"
                  href="https://developers.openai.com/api/docs/guides/latest-model"
                  target="_blank"
                  rel="noreferrer"
                >
                  Official setup guidance
                  <ArrowUpRight size={14} />
                </a>
              </details>
            )}
            <Insight>
              AI offers a suggestion. You decide what fits your students.
            </Insight>
          </section>
          <section className="panel settings-card">
            <ShieldCheck size={27} />
            <h2>Student information, thoughtfully handled</h2>
            <p>
              Use aliases where possible. Your records and documents are scoped
              to your signed-in workspace. Student identity is kept separate
              from skill evidence.
            </p>
            <p className="field-help">
              The app requests no stored AI responses. Before using real student
              work, your school should approve the AI provider and its retention
              terms.
            </p>
          </section>
        </aside>
        <section className="panel settings-card">
          <SectionTitle
            title="Your profile"
            description="The name shown in the sidebar and on printed reports."
          />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(
                {
                  ...w,
                  settings: { ...w.settings, teacherName: teacher, school },
                },
                "Your profile is saved",
              );
            }}
            className="form-stack"
          >
            <div className="form-grid">
              <label>
                Your name
                <input
                  value={teacher}
                  maxLength={100}
                  onChange={(e) => setTeacher(e.target.value)}
                  placeholder="What should we call you?"
                />
              </label>
              <label>
                School or district (optional)
                <input
                  value={school}
                  maxLength={200}
                  onChange={(e) => setSchool(e.target.value)}
                />
              </label>
            </div>
            <Action
              type="submit"
              disabled={
                busy ||
                (teacher === w.settings.teacherName &&
                  school === w.settings.school)
              }
            >
              Save profile
              <Check size={16} />
            </Action>
          </form>
          <div className="settings-note">
            <Users size={17} />
            <span>
              Class names, grades, standards, and rosters live under Classes.
            </span>
            <TextLink onClick={() => go("/classes")}>Open classes</TextLink>
          </div>
        </section>
        <section className="panel settings-card data-settings">
          <SectionTitle
            title="Your data stays in your hands"
            description="Download a copy of everything we hold, or delete the records and documents you’ve saved."
          />
          {/* Neither control is rendered while viewing another teacher's
              account. A disabled destructive control is still a hazard, and
              the server refuses both regardless -- the download because a
              file of someone else's students outlives the session and appears
              nowhere in the audit log, which is why an admin's copy is taken
              from the account page instead. */}
          {readOnly ? (
            <p className="field-help">
              You’re viewing another teacher’s account, so downloading and
              deleting are turned off. Stop viewing to manage your own data.
            </p>
          ) : (
            <div className="data-actions">
              <Action variant="secondary" onClick={() => setDownload(true)}>
                <Download size={16} />
                Download my data
              </Action>
              <Action variant="danger" onClick={() => setErase(true)}>
                <Trash2 size={16} />
                Delete workspace data
              </Action>
            </div>
          )}
        </section>
        {/* Deleting the account is its own card, not a third button beside
            the other two. "Delete workspace data" empties the classroom and
            leaves you signed in; this ends the account. Two irreversible
            actions one tap apart, telling them apart by their labels, is how
            the wrong one gets pressed. */}
        {!readOnly && (
          <section className="panel settings-card data-settings">
            <SectionTitle
              title="Close your account"
              description="This is permanent, and it ends your access as well as your data."
            />
            <p className="field-help">
              We delete your sign-in, your profile, every class, student,
              assessment, piece of evidence, lesson, note and uploaded
              document, and any support conversations you’ve had with us.
            </p>
            <p className="field-help">
              We keep the cost records for the AI work already done — a date, a
              model name, a token count and an amount. They carry nothing about
              you or your students and nothing that links back to you. If you
              have ever paid us, your payment processor keeps its own record of
              that, which we can’t delete for you.
            </p>
            <div className="data-actions">
              <Action variant="danger" onClick={() => setCloseAccount(true)}>
                <UserX size={16} />
                Delete my account
              </Action>
            </div>
          </section>
        )}
      </div>
      <AlertDialog open={erase} onOpenChange={setErase}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete all of your workspace data?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This deletes every class’s students, assessments, evidence,
              lesson plans, custom standards, and uploaded documents from this
              app. Export a copy first if you need one. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={erasing}>
              Keep my data
            </AlertDialogCancel>
            <button
              className="action danger"
              disabled={erasing}
              onClick={eraseData}
            >
              {erasing ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <Trash2 size={16} />
              )}
              Delete all data
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={download} onOpenChange={setDownload}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Download my data</AlertDialogTitle>
            <AlertDialogDescription>
              Two files, built here from what we have stored rather than from
              what this browser is showing. The JSON is everything: classes,
              students, assessments, questions, evidence, lessons, resources,
              groups and your notes. The CSV is one row per piece of standards
              evidence, for opening in a spreadsheet.
              <br />
              <br />
              Neither one contains photographs or PDFs of student work. Those
              are deleted automatically 14 days after upload, so they are not
              part of the download.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="data-actions">
            <Action
              variant="secondary"
              onClick={() => {
                window.location.href = "/api/account/export?format=json";
              }}
            >
              <Download size={16} />
              Everything, as JSON
            </Action>
            <Action
              variant="secondary"
              onClick={() => {
                window.location.href = "/api/account/export?format=csv";
              }}
            >
              <Download size={16} />
              Students and evidence, as CSV
            </Action>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={closeAccount}
        onOpenChange={(open) => {
          setCloseAccount(open);
          if (!open) setTypedEmail("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes your sign-in, your profile, and every class,
              student, assessment, piece of evidence, lesson, note, uploaded
              document and support conversation on this account. It cannot be
              undone, and we cannot get any of it back for you afterwards.
              Download your data first if you want a copy.
              <br />
              <br />
              We keep the cost records for AI work already done. They hold a
              date, a model name, a token count and an amount, with nothing
              about you or your students in them and no link back to you.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="form-stack">
            Type your email address to confirm
            <input
              type="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typedEmail}
              disabled={closing}
              onChange={(e) => setTypedEmail(e.target.value)}
              placeholder="you@school.org"
            />
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={closing}>
              Keep my account
            </AlertDialogCancel>
            <button
              className="action danger"
              disabled={closing || typedEmail.trim().length === 0}
              onClick={deleteAccount}
            >
              {closing ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <UserX size={16} />
              )}
              Delete my account
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
