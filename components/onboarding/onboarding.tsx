"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Compass, Play } from "lucide-react";
import { TOUR_PARTS, endOnboarding, ownClass, restartWalkthrough, setupItems, withOnboarding, type SetupItem } from "@/lib/onboarding";
import { frameworkOptions } from "@/lib/states";
import type { GradingMode } from "@/lib/grading-mode";
import { ClassGradingModeField } from "../grading-mode-choice";
import { useTeacher } from "../teacher-context";
import { Action, Modal, Pick } from "../teacher-shared";
import { closeWelcome, firstArrival, setTour, useTour, useWelcomeClosed } from "./tour-store";
import { Walkthrough } from "./walkthrough";

/** Welcome on a new account, and the walkthrough on any. One of these sits in the app shell. */
export function Onboarding() {
  const { w, readOnly, save, go } = useTeacher();
  const tour = useTour();
  const closed = useWelcomeClosed();
  // Never over someone else's account: "View as teacher" is read-only.
  useEffect(() => {
    if (readOnly && tour) setTour(null);
  }, [readOnly, tour]);
  const status = w.settings.onboarding?.status;
  useEffect(() => {
    if (!firstArrival() || readOnly) return;
    // The tab was closed part-way: that ended it, and they must not be left in
    // the sample class.
    if (status === "started" && !tour) void save(endOnboarding(w, "skipped"));
    // Left in this tab by someone else, or never saved: the welcome comes first.
    if (status === "new" && tour) setTour(null);
    // Only what the app was opened with is looked at.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (readOnly) return null;
  if (tour) {
    const stop = () => {
      // Off the sample test first, so the save does not make it the test to
      // pick up again on Overview (lib/last-worked-on.ts).
      if (window.location.pathname === "/assessments") go("/assessments");
      setTour(null);
    };
    const leave = () => {
      stop();
      // Someone having a second look has nothing to record.
      if (status === "new" || status === "started") void save(endOnboarding(w, "skipped", tour.home));
    };
    const finish = async () => {
      stop();
      await save(endOnboarding(w, "done", tour.home));
      go("/app");
    };
    return <Walkthrough tour={tour} onMove={setTour} onLeave={leave} onFinish={tour.part ? leave : finish} />;
  }
  if (closed || status !== "new") return null;
  return <Welcome />;
}

/** Starts the walkthrough: all of it, or one part on its own. */
export function useStartWalkthrough() {
  const { w, readOnly, save, go, busy } = useTeacher();
  return async (part?: string) => {
    if (readOnly || busy) return;
    if (part) return setTour({ step: TOUR_PARTS.find((p) => p.part === part)!.first, part });
    // Saved before moving: the next screen starts from what is saved by then.
    // A teacher from before onboarding stays in the class they are in.
    if (w.settings.onboarding) await save(restartWalkthrough(w));
    go("/app");
    setTour({ step: TOUR_PARTS[0].first, home: w.activeClassId });
  };
}

function Welcome() {
  const { w, save, busy } = useTeacher();
  // A refresh after the class was made comes back to the last question.
  const [page, setPage] = useState<"you" | "class" | "look">(() => (ownClass(w) ? "look" : "you"));
  const [teacher, setTeacher] = useState(w.settings.teacherName);
  const [school, setSchool] = useState(w.settings.school);
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("4");
  const [framework, setFramework] = useState("California");
  const [mode, setMode] = useState<GradingMode>("percentage");
  // Kept here, not saved, until the class page is answered: one save for both.
  const named = { ...w, settings: { ...w.settings, teacherName: teacher.trim(), school: school.trim() } };

  function skip() {
    // Not across a save on its way: this one would be refused.
    if (busy) return;
    closeWelcome();
    void save(endOnboarding(named, "skipped"));
  }
  async function createClass() {
    if (!name.trim()) return;
    const made = {
      ...named,
      // The sample class stays open: the walkthrough needs a class with results
      // in it. endOnboarding moves the teacher to this one at the end.
      classes: [...w.classes, { id: crypto.randomUUID(), name: name.trim(), grade: Number(grade), framework, demo: false, gradingMode: mode }],
    };
    if (await save(made)) setPage("look");
  }
  async function begin() {
    // Waited for, so the first screen change does not start from an older
    // save. One that fails says so itself, and the walkthrough goes on.
    await save(withOnboarding(named, "started"));
    closeWelcome();
    setTour({ step: TOUR_PARTS[0].first });
  }

  const pages = {
    you: ["Welcome to GradeLume", "Photograph your students’ work, see what the class understood, and plan what to teach next. Let’s set you up."],
    class: ["Your first class", "You can add the rest later. If you teach by period, start with one."],
    look: ["Would you like to be shown around?", "We’ll light up one thing at a time and tell you what it’s for. It takes a few minutes."],
  } as const;
  const at = page === "you" ? 1 : page === "class" ? 2 : 3;
  return (
    <Modal open onClose={skip} title={pages[page][0]} description={pages[page][1]}>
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
              <button type="button" className="welcome-skip" disabled={busy} onClick={skip}>Skip setup</button>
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
              <button type="button" className="welcome-skip" disabled={busy} onClick={() => setPage("look")}>I’ll do this later</button>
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
              <button type="button" className="welcome-skip" disabled={busy} onClick={skip}>I’ll look around myself</button>
              <Action disabled={busy} onClick={() => void begin()}><Play size={16} /> Show me around</Action>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Overview, for a new teacher: what is left to set up. */
export function SetupList() {
  const { w, classroom, save, go, busy } = useTeacher();
  const start = useStartWalkthrough();
  const items = setupItems(w);
  const next = items.find((i) => !i.done);
  const finished = items.filter((i) => i.done).length;
  const seen = w.settings.onboarding?.status === "done";
  async function open(item: SetupItem) {
    // Never into the sample class: these are about the teacher's own.
    const own = ownClass(w);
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
          <Action variant="secondary small" disabled={busy} onClick={() => void start()}>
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
      <button
        type="button"
        className="text-link"
        disabled={busy}
        onClick={() => void save({ ...w, settings: { ...w.settings, onboarding: { ...w.settings.onboarding!, hideSteps: true } } })}
      >
        Hide this list
      </button>
    </section>
  );
}

/** How to use: the whole walkthrough again, or one part of it. */
export function WalkthroughReplay() {
  const { readOnly, busy } = useTeacher();
  const start = useStartWalkthrough();
  if (readOnly) return null;
  return (
    <section className="panel walkthrough-replay" data-tour="walkthrough-replay">
      <span className="soft-icon"><Compass size={20} /></span>
      <div>
        <h2>Let the app show you</h2>
        <p>It lights up one thing at a time and tells you what to tap. It uses no credits.</p>
        <div className="walkthrough-parts">
          <Action disabled={busy} onClick={() => void start()}><Play size={16} /> Start the walkthrough</Action>
          {TOUR_PARTS.slice(1, -2).map((p) => (
            <Action key={p.part} variant="secondary small" onClick={() => void start(p.part)}>{p.part}</Action>
          ))}
        </div>
      </div>
    </section>
  );
}
