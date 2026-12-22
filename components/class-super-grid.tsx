"use client";

import { useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { gradingModeName, score4Text } from "@/lib/grading-mode";
import { MASTERY_LEVELS, SCORE4_RANGES } from "@/lib/mastery-levels";
import { schoolYearLabel } from "@/lib/school-year";
import { BookOpen } from "lucide-react";
import {
  classSuperGrid,
  studentSuperGrid,
  type Score,
  type SuperGrid,
  type SuperGridCell,
  type SuperGridRow,
} from "@/lib/super-grid";
import { Action, Pick } from "./teacher-shared";
import { useTeacher } from "./teacher-context";
import { DOK_LEVELS } from "@/lib/teacher-class-analysis";
import type { LessonIntent } from "@/lib/mastery-levels";
import type { Classroom, Student, Workspace } from "@/lib/teacher-types";
import { shortAdvice } from "./dok-grid";

/**
 * The class super grid (docs/design/super-grids.md, build step 1): the open
 * class's confirmed answers this school year, across every test, by standard
 * cluster and DOK, in the class's grading mode (lib/super-grid.ts). The first
 * thing on Lesson Planning (Ricky's menu, 23 Oct 2026: "the engine that powers
 * the lesson plan"). It reuses the test DOK grid's layout and colours: a grid
 * on a computer, a card per cluster on a phone, nothing scrolling sideways.
 *
 * A cell opens its panel: the score, how many questions were asked (in the
 * last 30 days and before, by each test's date given), the weakest standards
 * in it and the common errors -- and the cell's DOK NEXT STEP (Reteach /
 * targeted practice / optional reinforcement / extension, the same labels and
 * colours as the test DOK grid; Ricky, 13 Nov 2026), which opens the lesson
 * builder for a standard the teacher picks from the cluster (the weakest by
 * default). Only the cluster, the DOK, that standard code and the error-type
 * counts go to the AI (lib/super-grid.ts superGridCellErrors;
 * docs/student-data-flow.md 4).
 */
export function ClassSuperGrid({ w, classroom }: { w: Workspace; classroom: Classroom }) {
  const grid = classSuperGrid(w, classroom);
  return (
    <SuperGridView
      grid={grid}
      scope="class"
      title="Class super grid"
      label="Class super grid"
      meta={
        <>
          <p className="cell-meta">
            {classroom.name} · {schoolYearLabel(grid.schoolYear)} school year · every confirmed answer from{" "}
            {grid.tests} test{grid.tests === 1 ? "" : "s"}, by standard cluster and depth of knowledge ·{" "}
            {gradingModeName(grid.mode)}
          </p>
          <p className="cell-meta">Counts students now on this class&rsquo;s roster.</p>
        </>
      }
      empty={
        grid.tests
          ? "No graded questions with a standard and a DOK level yet this school year."
          : "No tests given to this class in the " + schoolYearLabel(grid.schoolYear) + " school year yet."
      }
    />
  );
}

/**
 * One student's super grid (design 4; Ricky, 22 Oct 2026: "something that we
 * can generate a summary report from for teacher, parent conferences" and IEP
 * meetings): the class grid's rows and columns from this student's confirmed
 * answers only, in their class's grading mode (lib/super-grid.ts
 * studentSuperGrid). Its panel has the same score, question counts (last 30
 * days and before), weakest standards and common errors -- all the student's
 * own. No AI call, and no next-step action: a lesson is planned for the class,
 * not from one student's grid.
 */
export function StudentSuperGrid({ w, classroom, student }: { w: Workspace; classroom: Classroom; student: Pick<Student, "id" | "name"> }) {
  const grid = studentSuperGrid(w, classroom, student.id);
  return (
    <SuperGridView
      grid={grid}
      scope="student"
      title="Student super grid"
      label={"Student super grid for " + student.name}
      meta={
        <p className="cell-meta">
          {schoolYearLabel(grid.schoolYear)} school year · every confirmed answer of {student.name}&rsquo;s from{" "}
          {grid.tests} test{grid.tests === 1 ? "" : "s"}, by standard cluster and depth of knowledge ·{" "}
          {gradingModeName(grid.mode)}
        </p>
      }
      empty={
        grid.tests
          ? "None of " + student.name + "\u2019s confirmed answers this school year is on a question with a standard and a DOK level yet."
          : "No confirmed answers from " + student.name + " in the " + schoolYearLabel(grid.schoolYear) + " school year yet."
      }
    />
  );
}

/** The grid itself, for a class or one student. */
export function SuperGridView({
  grid,
  scope,
  title,
  label,
  meta,
  empty,
}: {
  grid: SuperGrid;
  scope: "class" | "student";
  title: string;
  label: string;
  meta: React.ReactNode;
  empty: string;
}) {
  const { go } = useTeacher();
  const [opened, setOpened] = useState<{ row: SuperGridRow; cell: SuperGridCell } | null>(null);
  const sbg = grid.mode === "sbg";
  return (
    <section className={"panel dok-grid-panel class-super-grid" + (scope === "student" ? " student-super-grid" : "")} data-tour={scope === "student" ? undefined : "super-grid"} aria-label={label}>
      <div className="super-grid-head">
        <h2>{title}</h2>
        {meta}
      </div>
      {!grid.rows.length ? (
        <p className="cell-meta super-grid-empty">{empty} The grid fills in as tests are graded.</p>
      ) : (
        <div className="dok-grid">
          <div className="dok-grid-head" aria-hidden="true">
            <span>Cluster</span>
            {DOK_LEVELS.map((d) => (
              <span key={d.dok}>
                <strong>DOK {d.dok}</strong>
                {d.name}
              </span>
            ))}
          </div>
          {grid.rows.map((row) => (
            <div className="dok-grid-row" key={row.cluster.key} role="group" aria-label={row.label}>
              <div className="dok-grid-standard">
                <strong>{row.cluster.code ?? row.cluster.name ?? "Other standards"}</strong>
                {row.cluster.code && row.cluster.name && <span>{row.cluster.name}</span>}
              </div>
              {row.cells.map((cell) => (
                <Cell key={cell.dok} label={row.label} cell={cell} scope={scope} onOpen={() => setOpened({ row, cell })} />
              ))}
            </div>
          ))}
        </div>
      )}
      {grid.rows.length > 0 && (
        <div className="dok-grid-legend heatmap-legend">
          {MASTERY_LEVELS.map((l) => (
            <span key={l.level} className={"level-" + l.tone}>
              {l.level} {sbg ? SCORE4_RANGES[l.level] : l.range}
            </span>
          ))}
          <span className="level-none">Not Tested</span>
        </div>
      )}
      {grid.noDok > 0 && (
        <p className="cell-meta dok-grid-note">
          {grid.noDok} question{grid.noDok === 1 ? " has" : "s have"} no DOK level and{" "}
          {grid.noDok === 1 ? "is" : "are"} not in the grid — set it in each test&rsquo;s Assessment review.
        </p>
      )}
      {opened && (
        <SuperGridCellPanel
          row={opened.row}
          cell={opened.cell}
          sbg={sbg}
          scope={scope}
          // The cell's DOK next step (Reteach / targeted practice / optional
          // reinforcement / extension), targeting a standard the teacher picks
          // from this cluster (Ricky, 13 Nov 2026). Only on the class grid.
          onPlan={
            scope === "class"
              ? (target, intent) => {
                  setOpened(null);
                  go(
                    "/lessons?standard=" +
                      encodeURIComponent(target.code) +
                      "&grade=" +
                      target.grade +
                      "&framework=" +
                      encodeURIComponent(target.framework) +
                      "&intent=" +
                      intent +
                      "&cluster=" +
                      encodeURIComponent(opened.row.cluster.key) +
                      "&dok=" +
                      opened.cell.dok,
                  );
                }
              : null
          }
          onClose={() => setOpened(null)}
        />
      )}
    </section>
  );
}

const shown = (s: Score) => (s.score4 !== null ? score4Text(s.score4) : s.percent + "%");

function Cell({ label, cell, scope, onOpen }: { label: string; cell: SuperGridCell; scope: "class" | "student"; onOpen: () => void }) {
  // Its name is what it shows, then where it is, so a teacher who controls the
  // screen by voice can say what they see (WCAG 2.5.3).
  // One student's cell rests on few answers: it says so (design 4).
  const qs = (scope === "student" ? "on " : "") + cell.questions + " question" + (cell.questions === 1 ? "" : "s");
  const tap = {
    role: "button",
    tabIndex: 0,
    onClick: onOpen,
    onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen()),
  } as const;
  if (!cell.questions)
    return (
      <div className="dok-cell level-none" {...tap}>
        <span className="dok-cell-dok">DOK {cell.dok}</span>{" "}
        <span className="dok-cell-empty">Not Tested</span>
        <span className="sr-only">, {label}</span>
      </div>
    );
  if (!cell.level)
    return (
      <div className="dok-cell level-none" {...tap}>
        <span className="dok-cell-dok">DOK {cell.dok}</span>{" "}
        <span className="dok-cell-empty">Not graded yet</span>{" "}
        <small>{qs}</small>
        <span className="sr-only">, {label}</span>
      </div>
    );
  return (
    <div
      className={"dok-cell level-" + cell.level.tone}
      {...tap}
    >
      <span className="dok-cell-dok">DOK {cell.dok}</span>{" "}
      <strong>{shown(cell)}</strong>{" "}
      <span className="dok-cell-advice" title={cell.level.advice}>
        <span className="advice-full">{cell.level.advice}</span>
        <span className="advice-short">{shortAdvice(cell.level.advice)}</span>
      </span>{" "}
      <small>{qs}</small>
      <span className="sr-only">
        , {label}, {cell.level.level}
        {cell.score4 !== null ? ", out of 4" : ""}
      </span>
    </div>
  );
}

function SuperGridCellPanel({
  row,
  cell,
  sbg,
  scope,
  onPlan,
  onClose,
}: {
  row: SuperGridRow;
  cell: SuperGridCell;
  sbg: boolean;
  scope: "class" | "student";
  /** Plan a lesson for a chosen standard in this cluster at the cell's DOK
   * next step. Null on the student grid (planning a lesson is a class move). */
  onPlan: ((target: { code: string; grade: number; framework: string }, intent: LessonIntent) => void) | null;
  onClose: () => void;
}) {
  const phone = useIsMobile();
  const name = DOK_LEVELS.find((d) => d.dok === cell.dok)?.name;
  // The standard the next-step lesson targets: the cell's weakest graded
  // standard by default (standards are weakest-first), with a picker over the
  // cluster's graded standards (Ricky, 13 Nov 2026).
  const graded = cell.standards.filter((s) => s.level);
  const [target, setTarget] = useState(graded[0]?.code ?? "");
  const chosen = graded.find((s) => s.code === target) ?? graded[0];
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent side={phone ? "bottom" : "right"} data-side={phone ? "bottom" : "right"} className="dok-cell-panel super-grid-panel">
        <SheetHeader>
          <SheetTitle>
            {row.cluster.code ?? row.cluster.name ?? "Other standards"} · DOK {cell.dok}
            {!cell.questions && " · Not Tested"}
          </SheetTitle>
          <SheetDescription>{row.cluster.name ?? "Standards with no cluster in their catalog"}</SheetDescription>
        </SheetHeader>
        <div className="dok-cell-panel-body">
          {!cell.questions ? (
            <p className="not-tested-why">
              No question{scope === "student" ? " they answered" : ""} this school year was at DOK {cell.dok}
              {name ? " (" + name.toLowerCase() + ")" : ""} on this cluster, so there is no score for this box.
            </p>
          ) : (
            <>
              {cell.level ? (
                <div className={"dok-cell-panel-score level-" + cell.level.tone}>
                  <strong>{cell.score4 !== null ? score4Text(cell.score4) + " out of 4" : cell.percent + "%"}</strong>
                  <span>
                    {cell.level.level} · {cell.level.advice}
                  </span>
                  <small>
                    {cell.answers} confirmed answer{cell.answers === 1 ? "" : "s"} across {cell.tests} test
                    {cell.tests === 1 ? "" : "s"}
                    {cell.answers < 5 && " — only a few so far, a rough picture"}
                  </small>
                </div>
              ) : (
                <p className="cell-meta">None of these questions is graded yet.</p>
              )}

              <section>
                <h3>{scope === "student" ? "Questions answered this school year" : "Questions asked this school year"}</h3>
                <dl className="super-grid-counts">
                  <div>
                    <dt>In total</dt>
                    <dd>{cell.questions}</dd>
                  </div>
                  <div>
                    <dt>Last 30 days</dt>
                    <dd>{cell.recent}</dd>
                  </div>
                  <div>
                    <dt>More than 30 days ago</dt>
                    <dd>{cell.older}</dd>
                  </div>
                </dl>
                <p className="cell-meta">By the date each test was given.</p>
              </section>

              <section>
                <h3>Weakest standards</h3>
                <ul className="dok-cell-errors super-grid-standards">
                  {cell.standards.map((s) => (
                    <li key={s.code} className={s.level ? "level-" + s.level.tone : "level-none"}>
                      <strong>
                        {s.code} — {s.level ? shown(s) : "not graded yet"}
                      </strong>
                      <span>
                        {s.title ? s.title + " · " : ""}
                        {s.questions} question{s.questions === 1 ? "" : "s"}
                        {s.answers > 0 && ", " + s.answers + " answer" + (s.answers === 1 ? "" : "s")}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section>
                <h3>Common errors</h3>
                {cell.errorTypes.length ? (
                  <ul className="dok-cell-errors">
                    {cell.errorTypes.map((t) => (
                      <li key={t.name}>
                        <strong>{t.name}</strong>
                        <span>
                          {t.count} answer{t.count === 1 ? "" : "s"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="cell-meta">No error types tagged on these answers yet.</p>
                )}
              </section>
              {onPlan && cell.level && chosen && (
                <section>
                  <h3>Next step</h3>
                  {graded.length > 1 && (
                    <label className="super-grid-target">
                      Standard to target
                      <Pick
                        label="Standard to plan a lesson for"
                        value={target}
                        onChange={setTarget}
                        options={graded.map((s) => ({
                          value: s.code,
                          label: s.code + (s.level ? " — " + shown(s) : ""),
                        }))}
                      />
                      <span className="cell-meta">
                        The cluster’s standards graded at DOK {cell.dok}.
                      </span>
                    </label>
                  )}
                  <Action
                    className={"next-step-action level-" + cell.level.tone}
                    onClick={() => onPlan({ code: chosen.code, grade: chosen.grade, framework: chosen.framework }, cell.level!.nextStep.intent)}
                  >
                    <BookOpen size={16} />
                    {cell.level.nextStep.label}
                  </Action>
                  <p className="cell-meta">
                    Plans a lesson ({cell.level.nextStep.label.toLowerCase()}) for <strong>{chosen.code}</strong>,
                    {graded.length > 1 ? " the standard you chose" : " this cluster’s weakest graded standard"}, at DOK{" "}
                    {cell.dok}
                    {cell.errorTypes.length > 0 && ", aimed at the common errors above"}. Only the cluster, the DOK
                    level, this standard code and the error-type counts are sent to the AI — never a student&rsquo;s
                    name or answer.
                  </p>
                </section>
              )}
              {sbg && <p className="cell-meta">This class is graded Standards-Based, so the grid reads 0–4.</p>}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
