"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Hand } from "lucide-react";
import { TOUR_STEPS, resolveStep, stepsFor } from "@/lib/onboarding";
import { useSidebar } from "../ui/sidebar";
import { useTeacher } from "../teacher-context";
import { Action } from "../teacher-shared";

type Box = { top: number; left: number; width: number; height: number };
const PAD = 7;
const GAP = 14;
const EDGE = 12;
/** An optional thing not on screen by now is passed over. */
const OPTIONAL_MS = 1500;
/** A tap that has not brought its screen up by now is helped along. */
const ARRIVE_MS = 2500;
/** Anything else missing by now: say so, and offer the way on. */
const LOST_MS = 9000;

/** The credits meter's old class name, until its own data-tour is in. */
const FALLBACK: Record<string, string> = { credits: ".quota-meter" };

function find(target: string): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]${FALLBACK[target] ? "," + FALLBACK[target] : ""}`);
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && getComputedStyle(el).visibility !== "hidden") return el;
  }
  return null;
}

/** The lit area: the target with a margin, kept on the screen. */
function boxOf(el: HTMLElement): Box {
  const r = el.getBoundingClientRect();
  const top = Math.max(4, r.top - PAD);
  const left = Math.max(4, r.left - PAD);
  return {
    top: Math.round(top),
    left: Math.round(left),
    width: Math.round(Math.min(window.innerWidth - 4, r.right + PAD) - left),
    height: Math.round(Math.max(0, Math.min(window.innerHeight - 4, r.bottom + PAD) - top)),
  };
}

/** Beside the lit area where there is room, otherwise along the bottom or top,
 * whichever covers less of it. */
function placeCard(box: Box | null, w: number, h: number): CSSProperties {
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (!box) return { top: Math.max(EDGE, (H - h) / 2), left: (W - w) / 2 };
  const clampX = (x: number) => Math.min(Math.max(EDGE, x), W - w - EDGE);
  const clampY = (y: number) => Math.min(Math.max(EDGE, y), H - h - EDGE);
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  if (W - right >= w + GAP + EDGE) return { top: clampY(box.top), left: right + GAP };
  if (H - bottom >= h + GAP + EDGE) return { top: bottom + GAP, left: clampX(box.left) };
  if (box.top >= h + GAP + EDGE) return { top: box.top - h - GAP, left: clampX(box.left) };
  if (box.left >= w + GAP + EDGE) return { top: clampY(box.top), left: box.left - w - GAP };
  return { top: box.top > H - bottom + 40 ? EDGE : H - h - EDGE, left: clampX(W - w - EDGE) };
}

/** Bring it into view, leaving room for the card on a phone. */
function reveal(el: HTMLElement, inMenu: boolean) {
  if (inMenu) return el.scrollIntoView({ block: "nearest" });
  const r = el.getBoundingClientRect();
  const head = PAD + 5;
  const room = window.innerHeight * (window.innerWidth < 768 ? 0.55 : 0.85);
  if (r.top >= head && r.bottom <= room) return;
  el.style.scrollMarginTop = head + "px";
  el.scrollIntoView({ block: "start" });
  el.style.scrollMarginTop = "";
}

/**
 * One lit thing at a time, with a card beside it. The rest of the screen is
 * covered, so the only thing a teacher can tap is the one being shown, and on a
 * step that only explains, not even that.
 */
export function Walkthrough({ step: id, onStep, onLeave, onFinish }: { step: string; onStep: (id: string) => void; onLeave: () => void; onFinish: () => void }) {
  const { classroom, students, assessments, go } = useTeacher();
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  const pathname = usePathname();
  const steps = stepsFor({ sample: classroom.demo, phone: isMobile, students: students.length, assessments: assessments.length });
  const step = resolveStep(steps, id);
  const index = steps.indexOf(step);
  const [box, setBox] = useState<Box | null>(null);
  const [lost, setLost] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const card = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLElement | null>(null);
  // Which way the teacher is going, so a thing that is not there is passed over
  // in the same direction.
  const back = useRef(false);
  const ready = !step.target || box !== null || lost;

  function move(by: 1 | -1) {
    const next = steps[index + by];
    if (!next) return;
    back.current = by === -1;
    onStep(next.id);
  }
  // The latest of everything the frame loop below reads, so it is started once
  // for a step and not on every render.
  const live = useRef({ move, go, pathname, isMobile, openMobile, setOpenMobile });
  useLayoutEffect(() => {
    live.current = { move, go, pathname, isMobile, openMobile, setOpenMobile };
  });

  useEffect(() => {
    let frame = 0;
    let shownAt = 0;
    let settled = false;
    let sent = false;
    let last = "";
    let answered = false;
    const began = performance.now();
    target.current = null;
    const look = () => {
      frame = requestAnimationFrame(look);
      const now = live.current;
      const waited = performance.now() - began;
      // The drawer is opened for a step inside it, and closed for any other.
      if (now.isMobile && now.openMobile !== Boolean(step.menu) && !answered) now.setOpenMobile(Boolean(step.menu));
      if (!step.target) return;
      const here = !step.path || step.path === now.pathname;
      const el = here ? find(step.target) : null;
      target.current = el;
      if (!el) {
        if (last) {
          last = "";
          shownAt = 0;
          settled = false;
          setBox(null);
        }
        if (answered) return;
        if (!here && !sent && waited > ARRIVE_MS) {
          sent = true;
          now.go(step.path!);
        } else if (here && step.optional && waited > OPTIONAL_MS) {
          answered = true;
          now.move(back.current ? -1 : 1);
        } else if (waited > LOST_MS) setLost(true);
        return;
      }
      // Twice: at once, and again when what is above it has finished loading.
      if (!shownAt) {
        shownAt = performance.now();
        reveal(el, Boolean(step.menu));
      } else if (!settled && performance.now() - shownAt > 450) {
        settled = true;
        reveal(el, Boolean(step.menu));
      }
      const next = boxOf(el);
      const key = [next.top, next.left, next.width, next.height].join();
      if (key !== last) {
        last = key;
        setLost(false);
        setBox(next);
      }
    };
    look();
    // The teacher's own tap on the lit thing is what moves a "tap" step on.
    // A tab opens on the press, which can move the page before the release, and
    // the click then lands on something else: the press on it is what counts.
    let pressed = false;
    const onPress = (e: MouseEvent) => {
      pressed = Boolean(target.current?.contains(e.target as Node));
    };
    const onClick = (e: MouseEvent) => {
      const onIt = pressed || target.current?.contains(e.target as Node);
      pressed = false;
      if (!step.tap || answered || !onIt) return;
      answered = true;
      setTimeout(() => live.current.move(1), 0);
    };
    document.addEventListener("mousedown", onPress, true);
    document.addEventListener("click", onClick, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", onPress, true);
      document.removeEventListener("click", onClick, true);
      setBox(null);
      setLost(false);
    };
  }, [step]);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const put = () => setPlace(placeCard(box, el.offsetWidth, el.offsetHeight));
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, [box, step, ready]);

  // Read out, and where the keyboard is, as each step comes up.
  useEffect(() => {
    if (ready) card.current?.focus({ preventScroll: true });
  }, [ready, step]);

  // The keyboard reaches the card and the lit thing, and nothing covered.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onLeave();
        return;
      }
      if (e.key !== "Tab" || !card.current) return;
      e.preventDefault();
      const stops = [...(step.tap && target.current ? [target.current] : []), ...card.current.querySelectorAll<HTMLElement>("button")];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const to = at === -1 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      stops[to]?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [step, onLeave]);

  const lastStep = index === steps.length - 1;
  function next() {
    if (lastStep) return onFinish();
    // The same tap the teacher would have made, for one who would rather press Next.
    // Focus first: that is what opens a tab.
    if (step.tap && target.current && !lost) {
      target.current.focus({ preventScroll: true });
      return target.current.click();
    }
    // Not found: on to the next part, since the rest of this one is likely missing too.
    const from = TOUR_STEPS.indexOf(step);
    const part = lost ? steps.find((s) => TOUR_STEPS.indexOf(s) > from && s.part !== step.part) : undefined;
    if (part) return onStep(part.id);
    move(1);
  }

  const b = box;
  return createPortal(
    <div className="tour" data-step={step.id}>
      {b ? (
        <>
          <div className="tour-cover" style={{ top: 0, left: 0, right: 0, height: b.top }} />
          <div className="tour-cover" style={{ top: b.top + b.height, left: 0, right: 0, bottom: 0 }} />
          <div className="tour-cover" style={{ top: b.top, left: 0, width: b.left, height: b.height }} />
          <div className="tour-cover" style={{ top: b.top, left: b.left + b.width, right: 0, height: b.height }} />
          {!step.tap && <div className="tour-cover" style={b} />}
          <div className={"tour-light" + (step.tap ? " tap" : "")} style={b} />
        </>
      ) : (
        <div className="tour-cover dim" style={{ inset: 0 }} />
      )}
      {ready && (
        <div ref={card} className="tour-card" style={place} role="dialog" aria-labelledby="tour-title" aria-describedby="tour-text" tabIndex={-1}>
          <p className="tour-part">{step.part}</p>
          <h2 id="tour-title">{step.title}</h2>
          <p id="tour-text">
            {lost ? "This part isn’t on your screen right now, so let’s move on." : step.text}
            {step.tap && !lost && <strong className="tour-tap"><Hand size={16} aria-hidden="true" /> {step.tap}</strong>}
          </p>
          <div className="tour-progress" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
            <span style={{ width: ((index + 1) / steps.length) * 100 + "%" }} />
          </div>
          <div className="tour-actions">
            {!lastStep && <button type="button" className="tour-leave" onClick={onLeave}>End walkthrough</button>}
            {index > 0 && (
              <button type="button" className="tour-back" aria-label="Back" onClick={() => move(-1)}>
                <ArrowLeft size={16} />
              </button>
            )}
            <Action variant={"small" + (step.tap && !lost ? " secondary" : "")} onClick={next}>
              {lastStep ? "Finish" : "Next"} {!lastStep && <ArrowRight size={14} />}
            </Action>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
