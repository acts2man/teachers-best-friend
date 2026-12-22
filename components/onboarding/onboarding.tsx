"use client";
import { useState } from "react";
import { ArrowRight, Check, Compass, Play } from "lucide-react";
import { TOUR_PARTS, finishWalkthrough, setupItems, withOnboarding, type OnboardingStatus, type SetupItem } from "@/lib/onboarding";
import { frameworkOptions } from "@/lib/states";
import type { GradingMode } from "@/lib/grading-mode";
import { ClassGradingModeField } from "../grading-mode-choice";
import { useTeacher } from "../teacher-context";
import { Action, Modal, Pick } from "../teacher-shared";
import { setTourStep, useTourStep } from "./tour-store";
import { Walkthrough } from "./walkthrough";

/** Welcome on a new account, and the walkthrough on any. One of these sits in the app shell. */
export function Onboarding() {
  const { w, readOnly, save, go } = useTeacher();
  const step = useTourStep();
  const [closed, setClosed] = useState(false);
  if (step)
    return (
      <Walkthrough
        step={step}
        onStep={setTourStep}
        onLeave={() => {
          setTourStep(null);
          // An existing teacher having a look has nothing to record.
          if (!readOnly && w.settings.onboarding?.status === "started") void save(withOnboarding(w, "skipped"));
        }}
        onFinish={async () => {
          setTourStep(null);
          if (!readOnly) await save(finishWalkthrough(w));
          go("/app");
        }}
      />
    );
  // Never over someone else's account: "View as teacher" is read-only.
  if (closed || readOnly || w.settings.onboarding?.status !== "new") return null;
  return <Welcome onClose={() => setClosed(true)} />;
}

/** Starts the walkthrough, at the beginning or at one part. */
export function useStartWalkthrough() {
  const { w, readOnly, save, go } = useTeacher();
  return (from = TOUR_PARTS[0].first) => {
    if (from === TOUR_PARTS[0].first) go("/app");
    setTourStep(from);
    const status = w.settings.onboarding?.status;
    if (!readOnly && status && status !== "started" && status !== "done") void save(withOnboarding(w, "started"));
  };
}

function Welcome({ onClose }: { onClose: () => void }) {
  const { w, save, busy } = useTeacher();
  const [page, setPage] = useState<"you" | "class" | "look">("you");
  const [teacher, setTeacher] = useState(w.settings.teacherName);
  const [school, setSchool] = useState(w.settings.school);
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("4");
  const [framework, setFramework] = useState("California");
  const [mode, setMode] = useState<GradingMode>("percentage");
  // Kept here, not saved, until the class page is answered: one save for both.
  const named = { ...w, settings: { ...w.settings, teacherName: teacher.trim(), school: school.trim() } };

  async function leave(status: OnboardingStatus) {
    // Closed at once; a save that fails says so itself, and the welcome is
    // offered again next time rather than being lost.
    onClose();
    await save(withOnboarding(named, status));
  }
  async function createClass() {
    if (!name.trim()) return;
    const made = {
      ...named,
      // The sample class stays open: the walkthrough needs a class with results
      // in it. finishWalkthrough moves the teacher to this one at the end.
      classes: [...w.classes, { id: crypto.randomUUID(), name: name.trim(), grade: Number(grade), framework, demo: false, gradingMode: mode }],
    };
    if (await save(made)) setPage("look");
  }
  function begin() {
    void leave("started");
    setTourStep(TOUR_PARTS[0].first);
  }

  const pages = {
    you: ["Welcome to GradeLume", "Photograph your students’ work, see what the class understood, and plan what to teach next. Let’s set you up."],
    class: ["Your first class", "You can add the rest later. If you teach by period, start with one."],
    look: ["Would you like to be shown around?", "We’ll light up one thing at a time and tell you what it’s for. It takes a few minutes."],
  } as const;
  const at = page === "you" ? 1 : page === "class" ? 2 : 3;
  return (
    <Modal open onClose={() => void leave("skipped")} title={pages[page][0]} description={pages[page][1]}>
      <div className="welcome" data-page={page}>
        <p className="welcome-count">Step {at} of 3</p>
        {page === "you" && (
          <form className="form-stack" onSubmit={(e) => { e.preventDefault(); setPage("class"); }}>
            <label>
              What should we call you?
              <input value={teacher} maxLength={100} autoComplete="name" placeholder="e.g. Ms. Rivera" onChange={(e) => setTeacher(e.target.value)} />
            </label>
            <label>
              School (optional)
              <input value={school} maxLength={200} autoComplete="organization" onChange={(e) => setSchool(e.target.value)} />
            </label>
            <div className="welcome-actions">
              <button type="button" className="welcome-skip" onClick={() => void leave("skipped")}>Skip setup</button>
              <Action type="submit">Continue <ArrowRight size={16} /></Action>
            </div>
          </form>
        )}
        {page === "class" && (
          <form className="form-stack" onSubmit={(e) => { e.preventDefault(); void createClass(); }}>
            <label>
              Class name
              <input required value={name} maxLength={70} placeholder="e.g. Period 3 · Math" onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Grade
              <Pick label="Grade" value={grade} onChange={setGrade} options={Array.from({ length: 13 }, (_, i) => ({ value: String(i), label: i === 0 ? "Kindergarten" : "Grade " + i }))} />
            </label>
            <label>
              Standards
              <Pick label="Standards framework" value={framework} onChange={setFramework} options={frameworkOptions()} />
            </label>
            <ClassGradingModeField value={mode} onChange={setMode} />
            <div className="welcome-actions">
              <button type="button" className="welcome-skip" onClick={() => setPage("look")}>I’ll do this later</button>
              <Action type="submit" disabled={busy || !name.trim()}>Create class <ArrowRight size={16} /></Action>
            </div>
          </form>
        )}
        {page === "look" && (
          <>
            <ul className="welcome-notes">
              <li><Check size={16} /> You’ll use a sample class. Its students are made up.</li>
              <li><Check size={16} /> It uses none of your credits.</li>
              <li><Check size={16} /> Stop whenever you like. You can start it again from How to use.</li>
            </ul>
            <div className="welcome-actions">
              <button type="button" className="welcome-skip" onClick={() => void leave("skipped")}>I’ll look around myself</button>
              <Action onClick={begin}><Play size={16} /> Show me around</Action>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Overview, for a new teacher: what is left to set up. */
export function SetupList() {
  const { w, classroom, save, go, busy, readOnly } = useTeacher();
  const start = useStartWalkthrough();
  const items = setupItems(w);
  const next = items.find((i) => !i.done);
  const finished = items.filter((i) => i.done).length;
  const seen = w.settings.onboarding?.status === "done";
  async function open(item: SetupItem) {
    // Never into the sample class: these are about the teacher's own.
    const own = w.classes.find((c) => !c.demo);
    if (classroom.demo && own && !(await save({ ...w, activeClassId: own.id }))) return;
    go(item.href);
  }
  return (
    <section className="panel setup-list" aria-label="Getting set up">
      <header>
        <div>
          <h2>Getting set up</h2>
          <p>{finished} of {items.length} done</p>
        </div>
        {!seen && (
          <Action variant="secondary small" onClick={() => start()}>
            <Play size={14} /> Show me around
          </Action>
        )}
      </header>
      <ol>
        {items.map((item) => (
          <li key={item.id} data-done={item.done || undefined}>
            <span className="setup-mark" aria-hidden="true">{item.done && <Check size={14} />}</span>
            <div>
              <strong>{item.label}{item.done && <span className="sr-only"> (done)</span>}</strong>
              {!item.done && <span>{item.help}</span>}
            </div>
            {item === next && (
              <Action variant="small" disabled={busy} onClick={() => void open(item)}>
                Do this next <ArrowRight size={14} />
              </Action>
            )}
          </li>
        ))}
      </ol>
      {!readOnly && (
        <button
          type="button"
          className="text-link"
          disabled={busy}
          onClick={() => void save({ ...w, settings: { ...w.settings, onboarding: { ...w.settings.onboarding!, hideSteps: true } } })}
        >
          Hide this list
        </button>
      )}
    </section>
  );
}

/** How to use: the whole walkthrough again, or one part of it. */
export function WalkthroughReplay() {
  const start = useStartWalkthrough();
  return (
    <section className="panel walkthrough-replay" data-tour="walkthrough-replay">
      <span className="soft-icon"><Compass size={20} /></span>
      <div>
        <h2>Let the app show you</h2>
        <p>It lights up one thing at a time and tells you what to tap. It uses no credits.</p>
        <div className="walkthrough-parts">
          <Action onClick={() => start()}><Play size={16} /> Start the walkthrough</Action>
          {TOUR_PARTS.slice(1, -2).map((p) => (
            <Action key={p.part} variant="secondary small" onClick={() => start(p.first)}>{p.part}</Action>
          ))}
        </div>
      </div>
    </section>
  );
}
