"use client";
import { clampText } from "@/lib/workspace-body";
import { plainCell } from "@/lib/csv-safe";
import { withoutStandardNote } from "@/lib/standard-match";
import { useEffect, useState } from "react";
import { StudentSuperGrid } from "./class-super-grid";
import { LESSONS_OPEN_STANDARD } from "./teacher-planning";
import { StudentReportDialog } from "./student-report";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  Plus,
  FileText,
  Target,
  Check,
  BookOpen,
  Layers,
  Lightbulb,
  Users,
  TrendingUp,
  Download,
  Pencil,
  Trash2,
  Eye,
  GitBranch,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { deleteUploads, keptInScanMessage } from "@/lib/connection";
import { useTeacher } from "./teacher-context";
import {
  Action,
  PageTitle,
  SectionTitle,
  Pick,
  Pill,
  MasteryScore,
  ScorePill,
  Meter,
  Avatar,
  AvatarStack,
  Ring,
  EmptyState,
  Modal,
  Insight,
  TextLink,
  downloadText,
} from "./teacher-shared";
import { defaultFocusFor, evidenceShown, progressOverTime, standardHeadline } from "@/lib/teacher-workflow";
import { masteryLevel4 } from "@/lib/mastery-levels";
import { allStandards, isBuiltInCatalog } from "@/lib/teacher-catalog";
import { gradeForSubject, gradeLabel, gradeOptions } from "@/lib/grade-labels";
import { frameworkLabel, frameworkOptions, stateFor } from "@/lib/states";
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
import {
  clearClassStudents,
  compareByLastName,
  ensureDistinctNames,
  removeStudentAndPages,
  renameStudent,
  STUDENT_NAME_MAX,
} from "@/lib/teacher-classes";
import { RosterScanner, StandardsLoader } from "./teacher-classes";
import { SharedStandardsNotice, useSharedStandards } from "./shared-standards";
import { MAX_PER_ADD } from "@/lib/roster-import";
import { localDateString } from "@/lib/school-year";
import {
  performanceBands,
  sharedGapGroups,
  overallScore,
} from "@/lib/teacher-metrics";
import {
  standards,
  classroomColors,
  mastery,
  masteryStatus,
  classScore,
  skillsAtStandard,
  priorities,
} from "@/lib/teacher-data";
import {
  MASTERY_LEVELS,
  MASTERY_LEVELS_NOTE,
  RUBRIC_LEVELS_NOTE,
  exceedingOnAllAssessed,
  levelClass,
  needsReteach,
} from "@/lib/mastery-levels";
import { recordScore, scoreText, standardScore, type StandardScore } from "@/lib/rubric-evidence";
import type { Standard, Student, Group } from "@/lib/teacher-types";

/** A student's status on a standard is a level (three records or more), or
 * one of the not-yet states. */
const isLevel = (status: string) => MASTERY_LEVELS.some((l) => l.level === status);

/** A heat-map cell's score, for a screen reader. */
const spokenScore = (s: StandardScore | null) =>
  s ? scoreText(s).replace(" / 4", " out of 4").replace("%", " percent") : "no score";

export function StandardsView() {
  const { w, classroom, save, busy, go } = useTeacher();
  const [query, setQuery] = useState(""),
    [subject, setSubject] = useState("All subjects"),
    [detail, setDetail] = useState<Standard | null>(null),
    [add, setAdd] = useState(false),
    [code, setCode] = useState(""),
    [title, setTitle] = useState(""),
    [summary, setSummary] = useState(""),
    [skills, setSkills] = useState(""),
    [customFramework, setCustomFramework] = useState("District standards"),
    [customSubject, setCustomSubject] = useState("Math");
  // The classroom seeds the framework and grade; the teacher can pick something
  // else, and that choice lasts until they switch class. Seeding useState from
  // a prop instead would freeze this screen on whichever classroom happened to
  // be active when it first mounted -- switch from a Grade 4 class to a Grade 7
  // one and the Standards page kept showing Grade 4, or showed nothing at all.
  const [pick, setPick] = useState<{
    for: string;
    framework: string;
    grade: string;
  } | null>(null);
  const classKey = `${classroom.framework}|${classroom.grade}`,
    current = pick && pick.for === classKey ? pick : null,
    framework = current ? current.framework : classroom.framework,
    grade = current ? current.grade : String(classroom.grade),
    setFramework = (value: string) =>
      setPick({ for: classKey, framework: value, grade }),
    setGrade = (value: string) =>
      setPick({ for: classKey, framework, grade: value });
  const fetching = useSharedStandards(framework, Number(grade)) === "loading";
  const all = allStandards(w),
    // Each standard once: a grade can be both built in and in the shared library.
    // By subject too, since some states number Math and ELA the same way.
    shown = new Set<string>(),
    filtered = all.filter(
      (s) =>
        s.framework === framework &&
        s.grade === Number(grade) &&
        !shown.has(s.subject + s.code) &&
        Boolean(shown.add(s.subject + s.code)) &&
        (subject === "All subjects" || s.subject === subject) &&
        (s.code + " " + s.title + " " + s.summary + " " + (s.skills ?? []).join(" "))
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
  async function addStandard() {
    if (
      !code.trim() ||
      !title.trim() ||
      !summary.trim() ||
      !customFramework.trim()
    )
      return;
    if (
      all.some(
        (s) =>
          s.code === code.trim() &&
          s.framework === customFramework.trim() &&
          s.grade === Number(grade),
      )
    ) {
      toast.error("That standard already exists in this framework.");
      return;
    }
    const standard: Standard = {
      code: code.trim(),
      title: title.trim(),
      summary: summary.trim(),
      subject: customSubject as Standard["subject"],
      grade: Number(grade),
      framework: customFramework.trim(),
      domain: "District-defined",
      cluster: "Custom standard",
      skills: skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      prerequisites: [],
      next: [],
      vocabulary: [],
      misconception: "Review student work for recurring skill gaps.",
      example: "Add an aligned example when reviewing an assessment.",
      dok: 2,
      source: "",
    };
    if (
      await save(
        { ...w, customStandards: [...w.customStandards, standard] },
        "Standard added to your library",
      )
    ) {
      setFramework(customFramework.trim());
      setAdd(false);
      setCode("");
      setTitle("");
      setSummary("");
      setSkills("");
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="KNOW THE SKILL. SEE THE CONNECTION."
        title="Standards"
        description="Find the expectations for the grade and subject you’re teaching."
      >
        <Action onClick={() => setAdd(true)}>
          <Plus size={17} />
          Add district standard
        </Action>
      </PageTitle>
      <div className="filter-bar wrap">
        <label className="search-box">
          <Search size={17} />
          <input
            aria-label="Search standards"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a standard, skill, or keyword…"
          />
        </label>
        <Pick
          label="Standards framework"
          value={framework}
          onChange={setFramework}
          options={frameworkOptions([
            "District standards",
            ...w.customStandards.map((s) => s.framework),
          ])}
        />
        <Pick
          label={subject === "Math" ? "Grade or course" : "Grade"}
          value={grade}
          onChange={setGrade}
          options={gradeOptions(subject === "Math" ? "Math" : undefined)}
        />
        <Pick
          label="Subject"
          value={subject}
          onChange={(v) => {
            setSubject(v);
            // Calculus (13) is Math-only; drop it if the subject leaves Math.
            setGrade(String(gradeForSubject(Number(grade), v)));
          }}
          options={["All subjects", "Math", "ELA"]}
        />
      </div>
      <div className="library-intro">
        <span className="soft-icon">
          <GitBranch size={22} />
        </span>
        <div>
          <strong>{frameworkLabel(framework)}</strong>
          <p>
            California Kindergarten through Grade 8, Math and ELA, are built in
            with official wording. Every other state and grade is retrieved with
            AI the first time and saved here.
          </p>
        </div>
        <Pill>{filtered.length} standards</Pill>
      </div>
      {filtered.length > 0 &&
        !isBuiltInCatalog(framework, Number(grade)) &&
        // Shared standards are the ones AI looked up; a teacher's own district
        // set was typed, so it gets no caution.
        (stateFor(framework) || filtered.some((s) => w.sharedStandards?.includes(s))) && (
          <div className="standards-note">
            <Lightbulb size={15} />
            <span>
              These standards were retrieved with AI. Check codes and wording
              against the official {stateFor(framework)?.framework ?? framework} document
              before relying on them.{" "}
              {stateFor(framework) && (
                <a href={stateFor(framework)!.site} target="_blank" rel="noreferrer">
                  Official source
                </a>
              )}
            </span>
          </div>
        )}
      <SharedStandardsNotice framework={framework} grade={Number(grade)} />
      <div className="standards-grid">
        {filtered.map((s) => (
          <button
            className="panel standard-card"
            key={s.framework + s.subject + s.code}
            onClick={() => setDetail(s)}
          >
            <div>
              <Pill tone={s.subject === "Math" ? "green" : "purple"}>
                {s.subject}
              </Pill>
              <ArrowUpRight size={19} />
            </div>
            <span className="standard-code">{s.code}</span>
            <h2>{s.title}</h2>
            <p>{s.summary}</p>
            <div className="standard-card-footer">
              <span>
                {s.skills?.length
                  ? s.skills.length + " component skills"
                  : "Official standard"}
              </span>
              <span>{s.officialCode || s.code}</span>
            </div>
          </button>
        ))}
      </div>
      {!filtered.length && !query && (stateFor(framework) || framework === "Common Core") && (
        <StandardsLoader
          grade={Number(grade)}
          framework={framework}
          subject={subject === "All subjects" ? undefined : subject}
        />
      )}
      {!filtered.length && !fetching && (
        <EmptyState
          title={
            query
              ? "No standards match that search"
              : "Or add a standard by hand"
          }
          description={
            query
              ? "Try a broader skill or standard code."
              : "This framework or grade hasn’t been added yet. Add your school’s standards to start matching assessments."
          }
        >
          <Action
            onClick={() => {
              setCustomFramework(framework);
              setAdd(true);
            }}
          >
            Add a standard
            <Plus size={16} />
          </Action>
        </EmptyState>
      )}
      <Sheet open={!!detail} onOpenChange={(v) => !v && setDetail(null)}>
        <SheetContent className="review-sheet standard-sheet">
          <SheetHeader>
            <SheetTitle>{detail?.code}</SheetTitle>
            <SheetDescription>
              {detail?.framework} ·{" "}
              {detail ? gradeLabel(detail.grade, detail.subject) : ""} ·{" "}
              {detail?.subject}
            </SheetDescription>
          </SheetHeader>
          {detail && (
            <div className="sheet-scroll">
              <h2 className="detail-title">{detail.title}</h2>
              <Pill tone="green">{detail.domain}</Pill>
              <div className="standard-summary">
                <span className="eyebrow">
                  {detail.wording
                    ? "OFFICIAL CALIFORNIA WORDING"
                    : "TEACHER-FRIENDLY SUMMARY"}
                </span>
                <p>{detail.summary}</p>
                {detail.source && (
                  <a
                    className="text-link"
                    href={detail.source}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Read the official standard
                    <ArrowUpRight size={15} />
                  </a>
                )}
              </div>
              <SectionTitle title="The skills inside the standard" />
              <div className="micro-skills">
                {detail.skills.map((s, i) => (
                  <div key={s}>
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    <p>{s}</p>
                  </div>
                ))}
              </div>
              <div className="prerequisite-map">
                <div>
                  <span>BEFORE THIS</span>
                  {detail.prerequisites?.length ? (
                    detail.prerequisites.map((p) => <Pill key={p}>{p}</Pill>)
                  ) : (
                    <p>Not yet mapped</p>
                  )}
                </div>
                <ArrowRight size={20} />
                <div>
                  <span>IN FOCUS</span>
                  <Pill tone="green">{detail.code}</Pill>
                </div>
                <ArrowRight size={20} />
                <div>
                  <span>UP NEXT</span>
                  {detail.next?.length ? (
                    detail.next.map((p) => <Pill key={p}>{p}</Pill>)
                  ) : (
                    <p>Not yet mapped</p>
                  )}
                </div>
              </div>
              <div className="detail-block">
                <h3>A misconception to look for</h3>
                <p>{detail.misconception || "Use the student’s written reasoning to identify the step that needs support."}</p>
              </div>
              <div className="detail-block">
                <h3>Try a question like this</h3>
                <p>{detail.example || "Choose a task that directly demonstrates this standard."}</p>
              </div>
              {(detail.vocabulary?.length ?? 0) > 0 && (
                <div className="detail-block">
                  <h3>Words that matter</h3>
                  <div className="tag-list">
                    {detail.vocabulary.map((v) => (
                      <Pill key={v}>{v}</Pill>
                    ))}
                  </div>
                </div>
              )}
              <Action
                onClick={() =>
                  go(
                    "/lessons?standard=" +
                      encodeURIComponent(detail.code) +
                      "&framework=" +
                      encodeURIComponent(detail.framework) +
                      "&grade=" +
                      detail.grade,
                  )
                }
              >
                Explore a reteach lesson
                <ArrowRight size={16} />
              </Action>
            </div>
          )}
        </SheetContent>
      </Sheet>
      <Modal
        open={add}
        onClose={() => setAdd(false)}
        title="Add your school’s standard"
        description="Use the exact framework and code your school recognizes."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addStandard();
          }}
          className="form-stack"
        >
          <div className="form-grid">
            <label>
              Framework
              <input
                required
                value={customFramework}
                onChange={(e) => setCustomFramework(e.target.value)}
              />
            </label>
            <label>
              Standard code
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. 4.4D"
              />
            </label>
          </div>
          <label>
            Title
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="form-grid">
            <label>
              {customSubject === "Math" ? "Grade or course" : "Grade"}
              <Pick
                label="Grade"
                value={grade}
                onChange={setGrade}
                options={gradeOptions(customSubject === "Math" ? "Math" : undefined)}
              />
            </label>
            <label>
              Subject
              <Pick
                label="Subject"
                value={customSubject}
                onChange={(v) => {
                  setCustomSubject(v);
                  setGrade(String(gradeForSubject(Number(grade), v)));
                }}
                options={["Math", "ELA"]}
              />
            </label>
          </div>
          <label>
            Standard wording or approved summary
            <textarea
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </label>
          <label>
            Component skills, separated by commas
            <textarea
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
              placeholder="Decompose numbers, Use partial products, Explain reasoning"
            />
          </label>
          <Action type="submit" disabled={busy}>
            Save standard
            <Check size={16} />
          </Action>
        </form>
      </Modal>
    </>
  );
}

export function DiagnosticsView() {
  const { w, students, assessments, catalog, classroom, save, busy, go } =
    useTeacher();
  const params = useSearchParams(),
    ranked = priorities(students, catalog, w.assessments);
  const [focus, setFocus] = useState(
      ranked[0]?.standard.code || catalog[0]?.code || "",
    ),
    [tab, setTab] = useState("insights"),
    [diagnose, setDiagnose] = useState(false),
    [editGroup, setEditGroup] = useState<Group | null>(null),
    [responseIndex, setResponseIndex] = useState(0);
  useEffect(() => {
    const code = params.get("standard");
    if (code) setFocus(code);
  }, [params]);
  const s = catalog.find((s) => s.code === focus),
    priority = ranked.find((p) => p.standard.code === focus),
    groups = w.groups.filter((g) => g.classId === classroom.id),
    incorrect = assessments.flatMap((a) =>
      a.responses
        .filter(
          (r) =>
            !r.correct &&
            r.verified &&
            a.questions.some(
              (q) =>
                q.id === r.questionId && q.standard === focus && !q.excluded,
            ),
        )
        .map((r) => ({
          a,
          r,
          q: a.questions.find((q) => q.id === r.questionId)!,
        })),
    ),
    example = incorrect[responseIndex] || incorrect[0];
  const cross = students.filter((st) => {
    const m = mastery(st, "4.OA.A.3", w.assessments),
      r = mastery(st, "RI.4.2", w.assessments);
    return needsReteach(m) && needsReteach(r);
  });
  async function generateGroups() {
    const map = new Map<string, string[]>();
    for (const st of students) {
      const ordered = catalog
        .map((s) => ({ s, m: mastery(st, s.code, w.assessments) }))
        .filter((x): x is { s: Standard; m: number } => x.m !== null)
        .sort((a, b) => a.m - b.m);
      const weakest = ordered[0];
      const key =
        weakest && needsReteach(weakest.m)
          ? weakest.s.code
          : catalog.length &&
              exceedingOnAllAssessed(catalog.map((s) => masteryStatus(st, s.code, w.assessments)))
            ? "Enrichment"
            : "Additional Practice";
      map.set(key, [...(map.get(key) || []), st.id]);
    }
    const next = [...map].map(([code, ids]) => ({
      id: crypto.randomUUID(),
      classId: classroom.id,
      name: catalog.find((s) => s.code === code)?.title || code,
      standard: catalog.some((s) => s.code === code) ? code : "",
      studentIds: ids,
    }));
    await save(
      {
        ...w,
        groups: [
          ...w.groups.filter((g) => g.classId !== classroom.id),
          ...next,
        ],
      },
      "Groups created from each student’s current priority",
    );
  }
  return (
    <>
      <PageTitle
        eyebrow="UNDERSTANDING THE WHY CHANGES THE HOW"
        title="A clearer class picture"
        description="Find the patterns behind the scores, then choose a thoughtful next step."
      >
        <Action
          onClick={() => {
            // Hand the standard over through sessionStorage and go to the BARE
            // /lessons (which starts fresh and strips any stale ?lesson= first),
            // so the force-static router cannot land us on a stale lesson from
            // an earlier open; the view then opens ?standard= with a same-page
            // push (item 8). The bare go() also sets the fresh flag itself.
            try {
              sessionStorage.setItem(LESSONS_OPEN_STANDARD, focus);
              go("/lessons");
            } catch {
              // No sessionStorage: fall back to the query, which usually works.
              go("/lessons?standard=" + encodeURIComponent(focus));
            }
          }}
          disabled={!focus}
        >
          <Lightbulb size={17} />
          Plan the next lesson
        </Action>
      </PageTitle>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="page-tabs">
          <TabsTrigger value="insights">Learning insights</TabsTrigger>
          <TabsTrigger value="heatmap">Standards heatmap</TabsTrigger>
          <TabsTrigger value="groups">
            Instructional groups <span>{groups.length}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="insights">
          {ranked.length ? (
            <>
              <div className="insight-card-grid">
                {ranked.slice(0, 3).map((p, i) => (
                  <button
                    key={p.standard.code}
                    onClick={() => {
                      setFocus(p.standard.code);
                      setResponseIndex(0);
                    }}
                    className={
                      "focus-card panel " +
                      (focus === p.standard.code ? "selected" : "")
                    }
                  >
                    <div>
                      <span className={"priority-num c" + i}>0{i + 1}</span>
                      <Pill tone={i === 0 ? "amber" : "neutral"}>{p.tier}</Pill>
                    </div>
                    <h2>{p.standard.title}</h2>
                    <span>{p.standard.code}</span>
                    <div className="focus-card-footer">
                      <AvatarStack students={p.students} limit={3} />
                      <strong>
                        {p.students.length}
                        <span> need support</span>
                      </strong>
                    </div>
                    <Meter
                      value={p.mastery}
                      tone={levelClass(p.mastery)}
                    />
                  </button>
                ))}
              </div>
              <div className="diagnostic-workspace">
                <section className="panel diagnosis-focus">
                  <SectionTitle
                    title="Why did they miss it?"
                    description="A closer look at the thinking, not just the answer."
                  >
                    <Pick
                      label="Focus standard"
                      value={focus}
                      onChange={(v) => {
                        setFocus(v);
                        setResponseIndex(0);
                      }}
                      options={catalog.map((s) => ({
                        value: s.code,
                        label: s.code + " · " + s.title,
                      }))}
                    />
                  </SectionTitle>
                  {example ? (
                    <>
                      <div className="diagnosis-question">
                        <Pill tone="green">
                          Q{example.q.number} · {example.q.standard}
                        </Pill>
                        <p>{example.q.text}</p>
                        {example.q.passage && (
                          <details>
                            <summary>Read associated passage</summary>
                            <p>{example.q.passage}</p>
                          </details>
                        )}
                      </div>
                      <div className="thinking-comparison">
                        <div>
                          <span>THE STUDENT’S RESPONSE</span>
                          <strong>{example.r.answer}</strong>
                          <small>
                            {
                              students.find((s) => s.id === example.r.studentId)
                                ?.name
                            }{" "}
                            ·{" "}
                            {example.r.verified
                              ? "Teacher reviewed"
                              : "Pending review"}
                          </small>
                        </div>
                        <ArrowRight size={22} />
                        <div>
                          <span>EXPECTED RESPONSE</span>
                          <strong>{example.q.answer}</strong>
                          <small>{example.q.skill}</small>
                        </div>
                      </div>
                      <div className="breakdown">
                        <span className="breakdown-icon">
                          <Lightbulb size={22} />
                        </span>
                        <div>
                          <span className="eyebrow">LIKELY BREAKDOWN</span>
                          <h3>
                            {example.r.misconception || "Needs a closer look"}
                          </h3>
                          <p>{s?.misconception}</p>
                        </div>
                      </div>
                      <div className="diagnosis-bottom">
                        <span>One response is a clue, not a conclusion.</span>
                        <Action
                          variant="secondary small"
                          onClick={() => setDiagnose(true)}
                        >
                          Follow the thinking
                          <ArrowUpRight size={16} />
                        </Action>
                      </div>
                    </>
                  ) : (
                    <EmptyState
                      title="Let’s gather the evidence"
                      description="Verify student responses to explore the question, response, and possible breakdown."
                    >
                      <Action onClick={() => go("/assessments")}>
                        Review student work
                      </Action>
                    </EmptyState>
                  )}
                </section>
                <aside className="panel focus-next">
                  <span className="soft-icon">
                    <Target size={24} />
                  </span>
                  <h2>A focused next step</h2>
                  <p>{s?.title}</p>
                  <div className="focus-next-stat">
                    <strong>{priority?.students.length || 0}</strong>
                    <span>students to check in with</span>
                  </div>
                  <div className="mini-student-list">
                    {priority?.students.slice(0, 5).map((st) => (
                      <button
                        onClick={() => go("/students?id=" + st.id)}
                        key={st.id}
                      >
                        <Avatar student={st} size="small" />
                        <span>{st.name}</span>
                        <ScorePill score={standardScore(st, focus, w.assessments)} />
                      </button>
                    ))}
                  </div>
                  {priority && priority.students.length > 5 && (
                    <span className="field-help">
                      + {priority.students.length - 5} more students
                    </span>
                  )}
                  <Action onClick={() => go("/lessons?standard=" + focus)}>
                    Reteach this skill
                    <ArrowRight size={16} />
                  </Action>
                </aside>
              </div>
              {cross.length > 0 && (
                <div className="cross-insight">
                  <GitBranch size={26} />
                  <div>
                    <span className="eyebrow">A POSSIBLE CONNECTION</span>
                    <h3>
                      {cross.length} students need support with both word
                      problems and main idea.
                    </h3>
                    <p>
                      Check how they identify relevant information before
                      assuming the barrier is calculation. This overlap is a
                      prompt to investigate, not proof of a cause.
                    </p>
                  </div>
                  <Action
                    variant="secondary"
                    onClick={() => {
                      setFocus("RI.4.2");
                      setResponseIndex(0);
                    }}
                  >
                    Explore reading skills
                    <ArrowRight size={16} />
                  </Action>
                </div>
              )}
              <p className="method-note">
                Priority combines the share of students at Beginning (59% or below), the number
                affected, and a prerequisite-impact weight. Use this planning
                aid alongside your observations.
              </p>
            </>
          ) : (
            <EmptyState
              title="New insights are on the way"
              description="Add verified student work or dated skill evidence to reveal reteaching priorities."
            >
              <Action onClick={() => go("/students")}>
                Open student mastery
              </Action>
            </EmptyState>
          )}
        </TabsContent>
        <TabsContent value="heatmap">
          <div className="panel heatmap-panel">
            <SectionTitle
              title="Every learner. Every next step."
              description="Select any score to open the student’s evidence."
            >
              <div className="heatmap-legend">
                {MASTERY_LEVELS.map((l) => (
                  <span key={l.level} className={"level-" + l.tone}>
                    {l.level} {l.range}
                  </span>
                ))}
              </div>
            </SectionTitle>
            {students.length && catalog.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    {catalog.map((s) => (
                      <TableHead key={s.code}>
                        <button
                          onClick={() => {
                            setFocus(s.code);
                            setTab("insights");
                          }}
                          title={s.title}
                        >
                          {s.code}
                          <ArrowUpRight size={12} />
                        </button>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="class-average">
                    <TableCell>Class average</TableCell>
                    {catalog.map((s) => (
                      <TableCell key={s.code}>
                        <ScorePill score={classScore(students, s.code, w.assessments)} />
                      </TableCell>
                    ))}
                  </TableRow>
                  {students.map((st) => (
                    <TableRow key={st.id}>
                      <TableCell>
                        <button
                          className="student-name"
                          onClick={() => go("/students?id=" + st.id)}
                        >
                          <Avatar student={st} size="small" />
                          {st.name}
                        </button>
                      </TableCell>
                      {catalog.map((s) => (
                        <TableCell key={s.code}>
                          <button
                            className="heat-cell"
                            onClick={() =>
                              go(
                                "/students?id=" + st.id + "&standard=" + s.code,
                              )
                            }
                            aria-label={
                              st.name +
                              ", " +
                              s.title +
                              ", " +
                              spokenScore(standardScore(st, s.code, w.assessments))
                            }
                          >
                            <ScorePill score={standardScore(st, s.code, w.assessments)} />
                          </button>
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState
                title="Your mastery map will grow here"
                description="Add students and standards, then record evidence."
              />
            )}
            <p className="method-note">
              Scores average the three most recent evidence records, rounded
              to the nearest whole percent. {MASTERY_LEVELS_NOTE} {RUBRIC_LEVELS_NOTE} A student&apos;s level on a standard
              shows once there are at least three records.
            </p>
          </div>
        </TabsContent>
        <TabsContent value="groups">
          <div className="groups-header">
            <div>
              <h2>The right support, together.</h2>
              <p>
                Suggested groups use each student’s largest current gap. Adjust
                them with what you know.
              </p>
            </div>
            <Action
              onClick={generateGroups}
              disabled={!students.length || busy}
            >
              <Lightbulb size={16} />
              {groups.length
                ? "Refresh suggested groups"
                : "Create instructional groups"}
            </Action>
          </div>
          <div className="groups-grid">
            {groups.map((g, i) => (
              <section className={"panel group-card c" + (i % 4)} key={g.id}>
                <div>
                  <span className="group-icon">
                    <Users size={24} />
                  </span>
                  <Pill>{g.studentIds.length} students</Pill>
                </div>
                <h2>{g.name}</h2>
                <span className="cell-meta">
                  {g.standard || "Flexible practice"}
                </span>
                <div className="group-members">
                  {g.studentIds
                    .map((id) => students.find((s) => s.id === id))
                    .filter((s): s is Student => !!s)
                    .map((s) => (
                      <span key={s.id}>
                        <Avatar student={s} size="small" />
                        {s.name}
                      </span>
                    ))}
                </div>
                <div className="group-actions">
                  <button
                    className="text-link"
                    onClick={() => setEditGroup({ ...g })}
                  >
                    Edit group
                    <Pencil size={14} />
                  </button>
                  <button
                    className="text-link"
                    onClick={() =>
                      go(
                        g.standard
                          ? "/lessons?standard=" + g.standard
                          : "/resources?category=" +
                              (g.name === "Enrichment"
                                ? "Enrichment"
                                : "Practice"),
                      )
                    }
                  >
                    Plan a lesson
                    <ArrowRight size={15} />
                  </button>
                </div>
              </section>
            ))}
          </div>
          {!groups.length && (
            <EmptyState
              title="Small groups. Meaningful breakthroughs."
              description="Create flexible groups from current evidence, then make the final adjustments."
            />
          )}
        </TabsContent>
      </Tabs>
      <Modal
        open={diagnose}
        onClose={() => setDiagnose(false)}
        title="Follow the thinking"
        description="Use the student’s work to test a likely explanation."
        wide
      >
        {example && (
          <div className="form-stack">
            <Pick
              label="Choose a response"
              value={String(responseIndex)}
              onChange={(v) => setResponseIndex(Number(v))}
              options={incorrect.map((x, i) => ({
                value: String(i),
                label:
                  (students.find((s) => s.id === x.r.studentId)?.name ||
                    "Student") +
                  " · Question " +
                  x.q.number,
              }))}
            />
            <div className="thinking-steps">
              {[
                { name: "The question", text: example.q.text },
                { name: "The response", text: example.r.answer },
                {
                  name: "Expected thinking",
                  text: example.q.skill + ". " + withoutStandardNote(example.q.reasoning),
                },
                {
                  name: "Likely breakdown",
                  text:
                    example.r.misconception || "More information is needed.",
                },
              ].map((x, i) => (
                <div key={x.name}>
                  <span>{i + 1}</span>
                  <div>
                    <h3>{x.name}</h3>
                    <p>{x.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <Insight>
              Ask the student to explain their first step aloud. Compare that
              explanation with written work before deciding what to reteach.
            </Insight>
            <div className="modal-actions">
              <Action
                variant="secondary"
                onClick={() =>
                  go("/assessments?id=" + example.a.id + "&tab=responses")
                }
              >
                Review the response
                <Pencil size={15} />
              </Action>
              <Action onClick={() => go("/lessons?standard=" + focus)}>
                Build a targeted lesson
                <ArrowRight size={15} />
              </Action>
            </div>
          </div>
        )}
      </Modal>
      <Modal
        open={!!editGroup}
        onClose={() => setEditGroup(null)}
        title="Shape your small group"
        description="Groups are flexible. Add or remove students based on what you observe."
      >
        {editGroup && (
          <div className="form-stack">
            <label>
              Group name
              <input
                value={editGroup.name}
                onChange={(e) =>
                  setEditGroup({ ...editGroup, name: e.target.value })
                }
              />
            </label>
            <div className="student-checklist">
              {students.map((s) => (
                <label key={s.id}>
                  <Checkbox
                    checked={editGroup.studentIds.includes(s.id)}
                    onCheckedChange={(v) =>
                      setEditGroup({
                        ...editGroup,
                        studentIds: v
                          ? [...editGroup.studentIds, s.id]
                          : editGroup.studentIds.filter((id) => id !== s.id),
                      })
                    }
                  />
                  <Avatar student={s} size="small" />
                  {s.name}
                </label>
              ))}
            </div>
            <Action
              disabled={busy || !editGroup.name.trim()}
              onClick={async () => {
                if (
                  await save(
                    {
                      ...w,
                      groups: w.groups.map((g) =>
                        g.id === editGroup.id ? editGroup : g,
                      ),
                    },
                    "Your group is updated",
                  )
                )
                  setEditGroup(null);
              }}
            >
              Save group
              <Check size={16} />
            </Action>
          </div>
        )}
      </Modal>
    </>
  );
}

/**
 * Whether a child is doing better than they were, across everything.
 *
 * The panel above this one answers "is this child getting better at 7.RP.3",
 * which is the right question once you know which standard to ask about. It is
 * not the question a teacher opens a student page with, and until now that one
 * had no answer anywhere: the evidence was only ever sliced one standard at a
 * time. Same day is one point, because several records on one afternoon are one
 * lesson's worth of evidence and plotting them separately draws a line that
 * slopes on nothing.
 *
 * Costs nothing -- every record here was written when a teacher confirmed
 * grading they had already paid for.
 */
function OverallProgress({ student }: { student: Student }) {
  const { w } = useTeacher();
  const points = progressOverTime(student, w.assessments);
  if (points.length < 2) return null;
  const shown = points.slice(-8);
  const first = shown[0].score;
  const last = shown[shown.length - 1].score;
  const change = last - first;
  return (
    <div className="panel">
      <SectionTitle
        title="Overall progress"
        description="Every standard together, so you can see the direction before picking one apart."
      >
        <Pill tone={change > 0 ? "green" : change < 0 ? "amber" : "neutral"}>
          {change > 0 ? "Up " : change < 0 ? "Down " : "Level at "}
          {change === 0 ? last + "%" : Math.abs(change) + " points"}
        </Pill>
      </SectionTitle>
      <div
        className="evidence-bars"
        role="img"
        aria-label={shown
          .map((p) => p.date + ": " + p.score + " percent across " + p.records + " records")
          .join("; ")}
      >
        {shown.map((p) => (
          <div key={p.date}>
            <span>{p.score}%</span>
            <i style={{ height: Math.max(8, p.score * 1.2) + "px" }} />
            <small>
              {new Date(p.date + "T12:00:00").toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })}
            </small>
          </div>
        ))}
      </div>
      <p className="method-note">
        Each bar is one day&rsquo;s work averaged across {shown.length === 1 ? "that" : "the"}{" "}
        standards assessed that day.
        {shown.some((p) => p.writing) &&
          " A writing score counts at its rubric level: a 2 as 60%, a 3 as 80%, a 4 as 100%."}
      </p>
    </div>
  );
}

export function StudentsView() {
  const { w, students, classroom, catalog, save, busy, go } = useTeacher();
  const params = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All students"),
    [view, setView] = useState("students"),
    // Seeded from the catalogue, then overridden below once a student is open:
    // opening onto whichever standard the catalogue happened to list first
    // showed "Start their learning story" to children with a term of evidence.
    [focusOverride, setFocusOverride] = useState<{ for: string | null; code: string } | null>(null),
    [add, setAdd] = useState(false),
    [evidenceOpen, setEvidenceOpen] = useState(false),
    [score, setScore] = useState(""),
    [source, setSource] = useState("Exit ticket"),
    [date, setDate] = useState(() => localDateString()),
    [note, setNote] = useState(""),
    [removing, setRemoving] = useState(false),
    // The rename box: whose name it is and what is typed; null while closed.
    // Keyed to the student it opened on, so going Back to another student
    // never saves this name onto them.
    [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null),
    [renameError, setRenameError] = useState(""),
    [clearing, setClearing] = useState(false),
    [reporting, setReporting] = useState(false);
  useEffect(() => {
    setSelected(params.get("id"));
  }, [params]);
  const student = students.find((s) => s.id === selected);
  // Derived, not copied. The standard follows whichever student is open, unless
  // a link named one or the teacher has picked one for that student. Doing this
  // here rather than through an effect is what docs/url-derived-state.md asks
  // for, and it is also the only way the default can depend on the student --
  // an effect would have to run after the student changed, showing the previous
  // one's standard for a frame.
  const focus =
    focusOverride && focusOverride.for === (student?.id ?? null)
      ? focusOverride.code
      : params.get("standard") ||
        defaultFocusFor(student, catalog[0]?.code || "");
  const setFocus = (code: string) =>
    setFocusOverride({ for: student?.id ?? null, code });
  useEffect(() => setNote(student?.notes || ""), [student?.id]);
  // A rename left half-typed belongs to the student it was typed for. The box
  // already closes when the page moves to another student (it is open only
  // while `renaming.id` is the open student), but the typed text and any error
  // used to wait in state, so coming Back reopened the box mid-edit. Dropped on
  // any change of student, so Rename always opens on the name as saved. Reset
  // during render, not in an effect (docs/url-derived-state.md), so no render
  // that shows the new student holds the old student's box. (`selected` itself
  // still arrives one render late through the params effect above.)
  const [renameKeyedTo, setRenameKeyedTo] = useState(student?.id);
  if (renameKeyedTo !== student?.id) {
    setRenameKeyedTo(student?.id);
    setRenaming(null);
    setRenameError("");
  }
  // Grade-book order: by last initial, then first name. The roster grid and the
  // exported report both read from this, so a teacher sees the same order they
  // keep their grade book in rather than insertion order.
  const roster = [...students].sort((a, b) => compareByLastName(a.name, b.name));
  const filtered = roster.filter(
    (s) =>
      s.name.toLowerCase().includes(query.toLowerCase()) &&
      (filter === "All students" ||
        (filter === "Needs support" &&
          catalog.some((c) => needsReteach(mastery(s, c.code, w.assessments)))) ||
        (filter === "Ready for enrichment" &&
          catalog.length &&
          exceedingOnAllAssessed(catalog.map((c) => masteryStatus(s, c.code, w.assessments))))),
  );
  const bands = performanceBands(students, catalog, w.assessments);
  const gapGroups = sharedGapGroups(students, catalog, w.assessments);
  /**
   * Saves names that have already been through the review list.
   *
   * It used to do the parsing itself, with `names.split(/[\n,]/)` -- so
   * "Nguyen, Bo", the form every school system exports, became two students
   * called "Nguyen" and "Bo", saved immediately with nothing to check. And it
   * ended `.slice(0, 100)`, so a class of 120 quietly became 100.
   *
   * Both jobs now belong to RosterScanner: it parses, it shows every name, it
   * marks the ones already in this class, and it says so out loud when there
   * are more than one add can carry. This only writes what came back.
   */
  async function addStudents(fromRoster: string[]) {
    const list = fromRoster.map((x) => x.trim()).filter(Boolean);
    if (!list.length) return;
    // Refused rather than trimmed. The review list does not offer more than
    // this, so arriving here is a bug, and silently dropping the tail is
    // exactly the behaviour being removed.
    if (list.length > MAX_PER_ADD) {
      toast.error(
        `Only ${MAX_PER_ADD} students can be added at once. Untick some and add the rest afterwards.`,
      );
      return;
    }
    // Last guard before the names become records. The review list already
    // works them out so no two students share one, but it is not the only way
    // in -- a second tab, a stale list, a teacher who typed over a name -- and
    // two students saved under one name in a class is not a cosmetic problem:
    // it is what the name strip on a scanned page matches against, so a graded
    // page has no way to tell which of them it belongs to. Numbers the second
    // one rather than shortening again, which would undo the work above.
    const distinct = ensureDistinctNames(
      list,
      students.map((s) => s.name),
    );
    const next = distinct.map((name, i) => ({
      id: crypto.randomUUID(),
      classId: classroom.id,
      name: clampText(name, STUDENT_NAME_MAX).trim(),
      color: classroomColors[(students.length + i) % 6],
      evidence: [],
      notes: "",
    }));
    if (
      await save(
        { ...w, students: [...w.students, ...next] },
        next.length + " students added",
      )
    ) {
      setAdd(false);
    }
  }
  async function recordEvidence() {
    if (
      !student ||
      !focus ||
      !source.trim() ||
      score === "" ||
      Number(score) < 0 ||
      Number(score) > 100
    )
      return;
    const e = {
      id: crypto.randomUUID(),
      standard: focus,
      score: Number(score),
      date,
      source: source.trim(),
    };
    if (
      await save(
        {
          ...w,
          students: w.students.map((s) =>
            s.id === student.id ? { ...s, evidence: [...s.evidence, e] } : s,
          ),
        },
        "A new piece of the learning picture is saved",
      )
    ) {
      setEvidenceOpen(false);
      setScore("");
    }
  }
  // Standards this student has records on that the class's list does not have,
  // such as a rubric trait on W.4.2.B where the list has W.4.2. Without a row
  // their history could not be opened.
  const listed = new Set(catalog.map((s) => s.code));
  const unlisted = [
    ...new Set((student?.evidence ?? []).map((e) => e.standard).filter((code) => code && !listed.has(code))),
  ].sort();
  const standardRow = (s: Pick<Standard, "code" | "title">) =>
    student && (
      <button
        key={s.code}
        className={
          "mastery-standard " +
          (focus === s.code ? "active" : "")
        }
        onClick={() => setFocus(s.code)}
      >
        <div>
          <strong>{s.title}</strong>
          <span>
            {s.code} ·{" "}
            {
              student.evidence.filter(
                (e) => e.standard === s.code,
              ).length
            }{" "}
            evidence records
          </span>
        </div>
        <ScorePill score={standardScore(student, s.code, w.assessments)} />
        <span className="mastery-status">
          {masteryStatus(student, s.code, w.assessments)}
        </span>
        <ArrowUpRight size={16} />
      </button>
    );
  const history =
    student?.evidence
      .filter((e) => e.standard === focus)
      .sort((a, b) => a.date.localeCompare(b.date)) || [];
  return (
    <>
      {student ? (
        <>
          <button className="back-link" onClick={() => go("/students")}>
            ← All students
          </button>
          <div className="student-profile-heading">
            <Avatar student={student} size="large" />
            <div>
              <span className="eyebrow">EVERY LEARNER HAS A STORY</span>
              <h1>{student.name}</h1>
              <p>
                {classroom.name} · Grade {classroom.grade}
                {classroom.demo ? " · Fictional student" : ""}
              </p>
            </div>
            <Action
              onClick={() => setEvidenceOpen(true)}
              disabled={!catalog.length}
            >
              <Plus size={17} />
              Record evidence
            </Action>
            <Action variant="secondary" onClick={() => setReporting(true)}>
              <FileText size={16} />
              Student report
            </Action>
            <Action
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setRenameError("");
                setRenaming({ id: student.id, name: student.name });
              }}
            >
              <Pencil size={16} />
              Rename
            </Action>
            <Action
              variant="secondary"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              <Trash2 size={16} />
              Remove from roster
            </Action>
          </div>
          <StudentSuperGrid w={w} classroom={classroom} student={student} />
          {reporting && (
            <StudentReportDialog w={w} classroom={classroom} student={student} open onClose={() => setReporting(false)} />
          )}
          <div className="profile-layout">
            <section className="panel">
              <SectionTitle
                title="Evidence by standard"
                description="Progress across skills, built from multiple observations."
              />
              {["Math", "ELA"].map((subject) => (
                <div className="profile-subject" key={subject}>
                  <span className="eyebrow">
                    {subject === "Math"
                      ? "MATHEMATICS"
                      : "ENGLISH LANGUAGE ARTS"}
                  </span>
                  {catalog.filter((s) => s.subject === subject).map(standardRow)}
                </div>
              ))}
              {unlisted.length > 0 && (
                <div className="profile-subject">
                  <span className="eyebrow">OTHER STANDARDS IN THEIR WORK</span>
                  {unlisted.map((code) => standardRow({ code, title: code }))}
                </div>
              )}
            </section>
            <section className="panel trajectory-panel">
              <SectionTitle
                title="Progress over time"
                description={catalog.find((s) => s.code === focus)?.title}
              />
              {(() => {
                // The headline never contradicts the rows (#184 review): 0–4
                // when every record it averages is from a Standards-Based
                // test, a percentage otherwise -- and then it says so.
                const head = standardHeadline(w, student, focus);
                if (head.kind === "sbg")
                  return (
                    <div className="trajectory-stat">
                      <strong>
                        {head.text}
                        <span> / 4</span>
                      </strong>
                      <Pill tone={head.level === "Building evidence" ? "neutral" : "level-" + masteryLevel4(head.score4).tone}>
                        {head.level}
                      </Pill>
                    </div>
                  );
                return (
                  <>
                    <div className="trajectory-stat">
                      <strong>
                        {mastery(student, focus, w.assessments) ?? "—"}
                        <span>%</span>
                      </strong>
                      <Pill
                        tone={
                          isLevel(masteryStatus(student, focus, w.assessments))
                            ? levelClass(mastery(student, focus, w.assessments))
                            : "neutral"
                        }
                      >
                        {masteryStatus(student, focus, w.assessments)}
                      </Pill>
                    </div>
                    {head.kind === "percent" && head.rubric && (
                      <p className="cell-meta tracker-mixed-note">
                        Shown as a percentage because these records mix writing with other
                        scores. A writing score counts at its rubric level here: a 2 as 60%, a
                        3 as 80%, a 4 as 100%.
                      </p>
                    )}
                    {head.kind === "percent" && head.mixed && (
                      <p className="cell-meta tracker-mixed-note">
                        Shown as a percentage because these records mix percentage and
                        Standards-Based (0–4) tests. A 0–4 score counts here as score × 25
                        (2.0 = 50%), and the levels use the percentage cut-offs.
                      </p>
                    )}
                  </>
                );
              })()}
              {history.length ? (
                <>
                  <div
                    className="evidence-bars"
                    role="img"
                    aria-label={history
                      .map((e) => {
                        // Standard Tracker: each test in its own mode.
                        const shown = evidenceShown(w, student.id, e);
                        return e.source + ": " + (shown.sbg ? shown.text.replace(" / 4", " out of 4") : e.score + " percent");
                      })
                      .join("; ")}
                  >
                    {history.slice(-6).map((e) => (
                      <div key={e.id}>
                        <span>
                          {(() => {
                            const shown = evidenceShown(w, student.id, e);
                            return shown.sbg ? shown.text : e.score + "%";
                          })()}
                        </span>
                        <i
                          style={{ height: Math.max(8, recordScore(w.assessments, student.id, e).percent * 1.2) + "px" }}
                        />
                        <small>
                          {new Date(e.date + "T12:00:00").toLocaleDateString(
                            "en-US",
                            { month: "short", day: "numeric" },
                          )}
                        </small>
                      </div>
                    ))}
                  </div>
                  <div className="evidence-list">
                    {[...history]
                      .reverse()
                      .slice(0, 8)
                      .map((e) => (
                        <div key={e.id}>
                          <span>
                            <strong>{e.source}</strong>
                            <small>{e.date}</small>
                          </span>
                          {(() => {
                            // A Standards-Based test reads 0–4 with its 0–4
                            // level; a percentage test as before.
                            const shown = evidenceShown(w, student.id, e);
                            return shown.sbg ? (
                              <span
                                className={"mastery-score tracker-score4 level-" + masteryLevel4(shown.score4).tone}
                                title={masteryLevel4(shown.score4).level}
                              >
                                {shown.text}
                              </span>
                            ) : (
                              <MasteryScore value={e.score} />
                            );
                          })()}
                        </div>
                      ))}
                  </div>
                </>
              ) : (
                <EmptyState
                  title="Start their learning story"
                  description="Add a check-in or verified assessment response."
                />
              )}
              <p className="method-note">
                The level uses the average of the three latest records (it shows
                once there are three or more). {MASTERY_LEVELS_NOTE} {RUBRIC_LEVELS_NOTE}
              </p>
            </section>
          </div>
          <OverallProgress student={student} />
          <div className="panel teacher-notes">
            <SectionTitle
              title="What you’re noticing"
              description="Your observations add context the numbers can’t."
            />
            <textarea
              aria-label="Teacher observations"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What helped? What would you like to try next?"
            />
            <Action
              variant="secondary"
              disabled={busy || note === student.notes}
              onClick={() =>
                save(
                  {
                    ...w,
                    students: w.students.map((s) =>
                      s.id === student.id ? { ...s, notes: note } : s,
                    ),
                  },
                  "Observation saved",
                )
              }
            >
              Save observation
              <Check size={16} />
            </Action>
          </div>
          <Modal
            open={renaming?.id === student.id}
            onClose={() => setRenaming(null)}
            title="Rename student"
            description="Fix a typo in the name. Their grades, scanned pages and evidence stay with them."
          >
            <form
              className="form-stack"
              onSubmit={async (e) => {
                e.preventDefault();
                if (renaming?.id !== student.id) return;
                const result = renameStudent(w, renaming.id, renaming.name);
                if (!result.ok) {
                  setRenameError(result.error);
                  return;
                }
                if (result.name === student.name) {
                  setRenaming(null);
                  return;
                }
                if (await save(result.workspace, "Renamed to " + result.name)) setRenaming(null);
              }}
            >
              <label>
                Name
                <input
                  autoFocus
                  required
                  maxLength={STUDENT_NAME_MAX}
                  value={renaming?.name ?? ""}
                  aria-invalid={renameError ? true : undefined}
                  aria-describedby={renameError ? "rename-student-error" : undefined}
                  onChange={(e) => {
                    setRenaming({ id: student.id, name: e.target.value });
                    setRenameError("");
                  }}
                />
              </label>
              {renameError && (
                <p id="rename-student-error" className="error-banner" role="alert">
                  {renameError}
                </p>
              )}
              <Action type="submit" disabled={busy || !(renaming?.name ?? "").trim()}>
                <Check size={16} />
                Save name
              </Action>
            </form>
          </Modal>
          <AlertDialog open={removing} onOpenChange={(v) => !v && setRemoving(false)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Are you sure you want to delete {student.name} from the roster?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  This is permanent and cannot be retrieved. Their graded answers,
                  evidence records, and scanned pages go with them, on every
                  assessment in this class. Export a copy from Settings first if
                  you need one.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Keep student</AlertDialogCancel>
                <AlertDialogAction
                  className="action danger"
                  disabled={busy}
                  onClick={async () => {
                    // Their pages go too, as this dialog promises: unlinked
                    // by removeStudentAndPages, then deleted from storage
                    // once the save has landed (the order removeClass uses).
                    const out = removeStudentAndPages(w, student.id);
                    if (
                      await save(
                        out.workspace,
                        student.name + " was removed from the roster",
                      )
                    ) {
                      setRemoving(false);
                      go("/students");
                      const { failed: kept, keptInScan } = await deleteUploads(out.uploadIds);
                      if (keptInScan) toast.warning(keptInScanMessage(keptInScan));
                      if (kept)
                        toast.error(
                          kept +
                            (kept === 1 ? " scanned page" : " scanned pages") +
                            " couldn't be deleted just now. They'll be removed automatically.",
                        );
                    }
                  }}
                >
                  Remove student
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      ) : (
        <>
          <button className="back-link" onClick={() => go("/classes")}>
            ← All classes
          </button>
          <PageTitle
            eyebrow="SEE THE LEARNER BEHIND THE NUMBER"
            title={classroom.name}
            description={
              (classroom.grade === 0 ? "Kindergarten" : "Grade " + classroom.grade) +
              " · " +
              frameworkLabel(classroom.framework) +
              " · " +
              students.length +
              (students.length === 1 ? " student" : " students")
            }
          >
            <Action tour="add-students" onClick={() => setAdd(true)}>
              <Plus size={17} />
              Add students
            </Action>
            {students.length > 0 && (
              <Action variant="secondary" onClick={() => setClearing(true)}>
                <Trash2 size={17} />
                Clear roster &amp; work
              </Action>
            )}
          </PageTitle>
          <AlertDialog open={clearing} onOpenChange={(v) => !v && setClearing(false)}>
            <AlertDialogContent>
              <AlertDialogTitle>
                Clear all {students.length} students from {classroom.name}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This is permanent and cannot be retrieved. It removes every student
                on this roster along with their graded answers, evidence records and
                scanned pages, deleted from the server, not just hidden. Your
                assessments, questions and answer keys stay, so you can start a fresh
                roster against the same tests.
              </AlertDialogDescription>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Keep roster</AlertDialogCancel>
                <AlertDialogAction
                  className="action danger"
                  disabled={busy}
                  onClick={async () => {
                    const cleared = clearClassStudents(w, classroom.id);
                    if (
                      await save(
                        cleared.workspace,
                        cleared.studentCount +
                          (cleared.studentCount === 1 ? " student" : " students") +
                          " and " +
                          cleared.uploadIds.length +
                          (cleared.uploadIds.length === 1 ? " page" : " pages") +
                          " removed",
                      )
                    ) {
                      setClearing(false);
                      const { failed: kept, keptInScan } = await deleteUploads(cleared.uploadIds);
                      if (keptInScan) toast.warning(keptInScanMessage(keptInScan));
                      if (kept)
                        toast.error(
                          kept +
                            (kept === 1 ? " scanned page" : " scanned pages") +
                            " couldn't be deleted just now. They'll be removed automatically.",
                        );
                    }
                  }}
                >
                  Clear roster &amp; work
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <div
            className="student-view-switch"
            data-tour="student-views"
            role="group"
            aria-label="Student mastery view"
          >
            {[
              ["students", "Students"],
              ["levels", "Mastery levels"],
              ["standards", "Shared skill gaps"],
            ].map(([value, label]) => (
              <button
                key={value}
                aria-pressed={view === value}
                onClick={() => setView(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {view === "students" && (
            <>
              <div className="filter-bar">
                <label className="search-box">
                  <Search size={17} />
                  <input
                    value={query}
                    aria-label="Find a student"
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Find a student…"
                  />
                </label>
                <Pick
                  label="Student support filter"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    "All students",
                    "Needs support",
                    "Ready for enrichment",
                  ]}
                />
                <Action
                  variant="secondary small"
                  onClick={() =>
                    downloadText(
                      "student-mastery.csv",
                      "Student," +
                        catalog
                          .map((s) => '"' + plainCell(s.code).replace(/"/g, '""') + '"')
                          .join(",") +
                        "\n" +
                        roster
                          .map(
                            (s) =>
                              '"' +
                              plainCell(s.name).replace(/"/g, '""') +
                              '",' +
                              catalog
                                // Percentages, for a gradebook: a writing score is its
                                // share of the rubric's points, as recorded.
                                .map((c) => mastery(s, c.code, []) ?? "")
                                .join(","),
                          )
                          .join("\n"),
                      "text/csv",
                    )
                  }
                >
                  <Download size={15} />
                  Export
                </Action>
              </div>
              <div className="student-grid">
                {filtered.map((s) => {
                  const atStandard = skillsAtStandard(s, catalog);
                  const weak = catalog
                    .map((c) => ({ s: c, m: mastery(s, c.code, w.assessments) }))
                    .filter(
                      (x): x is { s: Standard; m: number } => x.m !== null,
                    )
                    .sort((a, b) => a.m - b.m)[0];
                  return (
                    <button
                      className="panel student-card"
                      key={s.id}
                      data-tour={s.id === filtered[0].id ? "student-card" : undefined}
                      onClick={() => go("/students?id=" + s.id)}
                    >
                      <div>
                        <Avatar student={s} />
                        <ArrowUpRight size={18} />
                      </div>
                      <h2>{s.name}</h2>
                      <p>{s.evidence.length} evidence records</p>
                      <div
                        className="mastery-blocks"
                        role="img"
                        aria-label={catalog
                          .map((c) => c.code + ": " + masteryStatus(s, c.code, w.assessments))
                          .join(", ")}
                      >
                        {catalog.map((c) => (
                          <span
                            key={c.code}
                            title={c.title + ": " + masteryStatus(s, c.code, w.assessments)}
                            className={levelClass(mastery(s, c.code, w.assessments))}
                          />
                        ))}
                      </div>
                      <div className="student-card-footer">
                        <strong>
                          {atStandard}
                          <span>/{catalog.length} skills at or above 70% standard score</span>
                        </strong>
                        <span>
                          {weak && needsReteach(weak.m)
                            ? "Next: " + weak.s.title
                            : weak
                              ? "Keep the curiosity growing"
                              : "Ready for the first check-in"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {!filtered.length && (
                <EmptyState
                  title={
                    query ? "No students found" : "A space for every learner"
                  }
                  description="Add student aliases individually or paste a roster."
                >
                  <Action onClick={() => setAdd(true)}>
                    Add students
                    <Plus size={16} />
                  </Action>
                </EmptyState>
              )}
            </>
          )}
          {view === "levels" && (
            <div className="student-groups-grid">
              {bands.map((band) => (
                <section
                  className={`panel student-group-card band-${band.tone}`}
                  key={band.id}
                >
                  <header>
                    <span className="group-icon">
                      <Layers size={21} />
                    </span>
                    <Pill tone={band.tone === "none" ? "neutral" : "level-" + band.tone}>{band.range}</Pill>
                  </header>
                  <h2>{band.name}</h2>
                  <p>{band.description}</p>
                  <div className="group-members">
                    {band.students.map((member) => (
                      <button
                        key={member.id}
                        onClick={() => go("/students?id=" + member.id)}
                      >
                        <Avatar student={member} size="small" />
                        <span>{member.name}</span>
                        <ScorePill score={overallScore(member, catalog, w.assessments)} />
                      </button>
                    ))}
                    {!band.students.length && (
                      <span className="field-help">
                        No students in this level right now.
                      </span>
                    )}
                  </div>
                </section>
              ))}
              <p className="method-note group-method-note">
                These flexible groups use each student’s average across
                standards with current evidence. Recheck them after new work is
                confirmed.
              </p>
            </div>
          )}
          {view === "standards" &&
            (gapGroups.length ? (
              <div className="student-groups-grid skill-gap-groups">
                {gapGroups.map((group) => (
                  <section
                    className="panel student-group-card skill"
                    key={group.standard.code}
                  >
                    <header>
                      <span className="group-icon">
                        <Target size={21} />
                      </span>
                      <Pill
                        tone={
                          group.instruction === "Whole class"
                            ? "amber"
                            : "neutral"
                        }
                      >
                        {group.instruction}
                      </Pill>
                    </header>
                    <h2>{group.standard.title}</h2>
                    <p>
                      {group.standard.code} · {group.averageScore ? scoreText(group.averageScore) : "0%"} group average
                    </p>
                    <div className="group-members">
                      {group.students.map((member) => (
                        <button
                          key={member.id}
                          onClick={() =>
                            go(
                              "/students?id=" +
                                member.id +
                                "&standard=" +
                                group.standard.code,
                            )
                          }
                        >
                          <Avatar student={member} size="small" />
                          <span>{member.name}</span>
                          <ScorePill score={standardScore(member, group.standard.code, w.assessments)} />
                        </button>
                      ))}
                    </div>
                    <Action
                      variant="secondary small"
                      onClick={() =>
                        go(
                          "/lessons?standard=" +
                            encodeURIComponent(group.standard.code) +
                            "&students=" +
                            group.students
                              .map((member) => member.id)
                              .join(",") +
                            "&framework=" +
                            encodeURIComponent(group.standard.framework) +
                            "&grade=" +
                            group.standard.grade,
                        )
                      }
                    >
                      <BookOpen size={15} />
                      Plan {group.instruction.toLowerCase()} reteach
                    </Action>
                  </section>
                ))}
                <p className="method-note group-method-note">
                  Shared-gap groups include students at Beginning (59% or below) on the same
                  standard. A whole-class suggestion appears when at least half
                  the class shares that gap.
                </p>
              </div>
            ) : (
              <EmptyState
                title="No shared skill gaps yet"
                description="Confirm more student work to identify standards that several students need to revisit."
              />
            ))}
        </>
      )}
      <Modal
        open={add}
        onClose={() => setAdd(false)}
        title="Meet your learners"
        description="Import a class list from your school system, photograph a roster, or type the names."
      >
        <div className="form-stack">
          {/* The paste box lives inside RosterScanner now. It used to save
              straight from here, which is how an unreviewed "Nguyen, Bo"
              became two students; everything goes through one review list. */}
          <RosterScanner
            onAdd={(list) => addStudents(list)}
            existingNames={students.map((s) => s.name)}
          />
        </div>
      </Modal>
      <Modal
        open={evidenceOpen}
        onClose={() => setEvidenceOpen(false)}
        title="Another piece of the picture"
        description={
          "Record an observation of " +
          (student?.name || "your student") +
          "’s understanding."
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordEvidence();
          }}
          className="form-stack"
        >
          <label>
            Standard
            <Pick
              label="Evidence standard"
              value={focus}
              onChange={setFocus}
              options={[
                ...catalog.map((s) => ({ value: s.code, label: s.code + " · " + s.title })),
                // The one that is open can be outside the class's list.
                ...(focus && !listed.has(focus) ? [{ value: focus, label: focus }] : []),
              ]}
            />
          </label>
          <label>
            Source
            <input
              required
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="e.g. Exit ticket · Area models"
            />
          </label>
          <div className="form-grid">
            <label>
              Score (%)
              <input
                required
                type="number"
                min={0}
                max={100}
                step={1}
                value={score}
                onChange={(e) => setScore(e.target.value)}
              />
            </label>
            <label>
              Date
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>
          <Action type="submit" disabled={busy}>
            Record evidence
            <Check size={16} />
          </Action>
        </form>
      </Modal>
    </>
  );
}
