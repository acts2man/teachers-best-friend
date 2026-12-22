"use client";

import { useState } from "react";
import { BookOpen } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { Avatar, Action } from "./teacher-shared";
import { writingTraitGrid, type WritingTraitCell, type WritingTraitRow } from "@/lib/teacher-class-analysis";
import { resolveReteachStandard } from "@/lib/teacher-catalog";
import type { Assessment, Student } from "@/lib/teacher-types";

/**
 * The writing trait grid (Michael, 11 Nov 2026, "option A"; review of #217):
 * rubric traits down the side, score levels 0..max across. Each box shows how
 * many students scored that level on that trait, coloured by the level on the
 * same 0–4 cuts as the DOK grid. Tapping a box lists those students and offers
 * "Reteach this trait", which opens the lesson planner carrying ONLY the trait
 * name, the tapped level and the rubric's description of the trait -- never a
 * student's name or a per-level count (docs/student-data-flow.md section 4).
 *
 * The grid is sized by the LARGEST max across traits, so a mixed rubric (the
 * defaults are 4/4/2) lines up; a trait with a smaller max shows the levels it
 * does not have as disabled cells and its own "of N". Level 0 has its own
 * column so a confirmed 0 is shown, not just counted. Scores are read from the
 * responses already on the assessment -- no AI call, no new stored field.
 */
export function WritingTraitGrid({
  assessment: a,
  students,
  go,
  reteachStandards,
}: {
  assessment: Assessment;
  students: Student[];
  go: (url: string) => void;
  /** The standard codes in the teacher's catalog for this grade/framework. A
   * trait whose standard is not one of these cannot open the planner with a
   * Generate button, so "Reteach this trait" is not offered for it (review of
   * #217). */
  reteachStandards: Set<string>;
}) {
  const rows = writingTraitGrid(a, students);
  const [opened, setOpened] = useState<{ row: WritingTraitRow; cell: WritingTraitCell } | null>(null);
  if (!rows.length) return null;
  // Size by the largest max across traits (the defaults are 4/4/2), plus the
  // level-0 column, so every row has the same columns and they line up.
  const gridMax = Math.max(...rows.map((r) => r.max));
  const levels = Array.from({ length: gridMax + 1 }, (_, i) => i); // 0..gridMax
  const anyScored = rows.some((r) => r.scored > 0);
  return (
    <div className="panel dok-grid-panel writing-trait-grid-panel">
      <span className="cell-meta">How many students reached each level on each writing trait</span>
      {!anyScored && (
        <p className="cell-meta">No confirmed writing scores yet — confirm scores on Student writing and they appear here.</p>
      )}
      <div className="dok-grid writing-trait-grid" style={{ "--levels": levels.length } as React.CSSProperties}>
        <div className="dok-grid-head" aria-hidden="true">
          <span>Trait</span>
          {levels.map((l) => (
            <span key={l}>
              <strong>Level {l}</strong>
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div className="dok-grid-row" key={row.dimension.id} role="group" aria-label={row.dimension.name}>
            <div className="dok-grid-standard">
              <strong>{row.dimension.name}</strong>
              <span>
                {row.scored} scored · of {row.max}
              </span>
            </div>
            {levels.map((level) => {
              const cell = row.cells.find((c) => c.level === level);
              if (!cell)
                return (
                  <div
                    key={level}
                    className="dok-cell level-disabled"
                    aria-disabled="true"
                    aria-label={`${row.dimension.name}: level ${level} is above this trait's maximum of ${row.max}`}
                  >
                    <span className="dok-cell-dok">Level {level}</span>
                    <span className="dok-cell-empty">—</span>
                  </div>
                );
              return (
                <Cell key={level} trait={row.dimension.name} rowMax={row.max} cell={cell} onOpen={() => setOpened({ row, cell })} />
              );
            })}
          </div>
        ))}
      </div>
      {opened && (
        <TraitCellPanel
          assessment={a}
          row={opened.row}
          cell={opened.cell}
          onClose={() => setOpened(null)}
          go={go}
          reteachStandards={reteachStandards}
        />
      )}
    </div>
  );
}

function Cell({ trait, rowMax, cell, onOpen }: { trait: string; rowMax: number; cell: WritingTraitCell; onOpen: () => void }) {
  if (cell.count === 0)
    return (
      <div className="dok-cell level-none" aria-label={`${trait}, level ${cell.level} of ${rowMax}: no students`}>
        <span className="dok-cell-dok">Level {cell.level}</span>
        <span className="dok-cell-empty">0</span>
      </div>
    );
  return (
    <div
      className={"dok-cell level-" + cell.levelInfo.tone}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
    >
      {/* Its name is what it shows, then where it is, so a teacher who controls
          the screen by voice can say what they see (WCAG 2.5.3). */}
      <span className="dok-cell-dok">Level {cell.level}</span>{" "}
      <strong>{cell.count}</strong>{" "}
      <span className="dok-cell-advice">{cell.count === 1 ? "student" : "students"}</span>
      <span className="sr-only">
        , {trait}, out of {rowMax}, {cell.levelInfo.level}. Opens who, and reteaching.
      </span>
    </div>
  );
}

/**
 * A trait box tapped: the students at that level, and "Reteach this trait" into
 * lesson planning (only when the trait's standard is in the teacher's catalog,
 * so the planner can Generate). The lesson request carries only the trait name,
 * the level and the rubric's description of the trait — no student name, no
 * per-level count — leaves this screen.
 */
function TraitCellPanel({
  assessment: a,
  row,
  cell,
  onClose,
  go,
  reteachStandards,
}: {
  assessment: Assessment;
  row: WritingTraitRow;
  cell: WritingTraitCell;
  onClose: () => void;
  go: (url: string) => void;
  reteachStandards: Set<string>;
}) {
  const phone = useIsMobile();
  const code = row.dimension.standard.trim();
  // The rubric's code resolved to one the catalog actually has (a lettered
  // sub-standard like W.4.2.B falls back to its parent W.4.2); null when the
  // catalog has nothing for it, which keeps the plain note instead of a
  // dead-end button (review of #217).
  const resolved = resolveReteachStandard(code, reteachStandards);
  const canReteach = resolved !== null;
  // A teacher-typed or photo-read rubric description could, in the rare case,
  // carry a name; cap it so a stray one cannot ride along at length (the
  // planner caps it again on the way into the request). 400 holds every
  // built-in rubric descriptor with room to spare.
  const desc = (row.dimension.descriptor || "").slice(0, 400);
  const reteach = () =>
    go(
      "/lessons?assessment=" +
        a.id +
        "&intent=reteach" +
        "&standard=" +
        // The RESOLVED catalog code, so the planner plans against a standard it
        // has -- not the rubric's lettered code, which the catalog may lack.
        encodeURIComponent(resolved ?? "") +
        // Trait name, the tapped level (and its max and meaning), and the
        // rubric's description of the trait: this -- and nothing about any
        // student, and no per-level count -- is what the lesson request sends to
        // the AI (docs/student-data-flow.md section 4).
        "&trait=" +
        encodeURIComponent(row.dimension.name) +
        "&traitLevel=" +
        cell.level +
        "&traitMax=" +
        row.max +
        "&traitLevelName=" +
        encodeURIComponent(cell.levelInfo.level) +
        "&traitDesc=" +
        encodeURIComponent(desc),
    );
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent side={phone ? "bottom" : "right"} data-side={phone ? "bottom" : "right"} className="dok-cell-panel">
        <SheetHeader>
          <SheetTitle>
            {row.dimension.name} · Level {cell.level} of {row.max}
          </SheetTitle>
          <SheetDescription>
            {cell.count} student{cell.count === 1 ? "" : "s"} scored level {cell.level} ({cell.levelInfo.level})
          </SheetDescription>
        </SheetHeader>
        <div className="dok-cell-panel-body">
          <section>
            <h3>Students at this level</h3>
            <ul className="trait-cell-students">
              {cell.students.map((s) => (
                <li key={s.id}>
                  <Avatar student={s} size="small" />
                  <span>{s.name}</span>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>Next step</h3>
            {canReteach ? (
              <>
                <Action onClick={reteach}>
                  <BookOpen size={16} />
                  Reteach this trait
                </Action>
                <p className="cell-meta">
                  Builds a lesson for <strong>{resolved}</strong>
                  {resolved !== code ? <> (your rubric: {code})</> : null}. Only the trait name, the
                  level and the rubric&rsquo;s description of the trait are sent to the AI — never a
                  student&rsquo;s name, a score count or any writing.
                </p>
              </>
            ) : (
              <p className="cell-meta">
                This trait has no standard in your catalog, so a reteach lesson can&rsquo;t be planned
                from it. Set its standard on the rubric to plan one.
              </p>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
