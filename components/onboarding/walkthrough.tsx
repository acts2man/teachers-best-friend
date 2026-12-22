"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Hand } from "lucide-react";
import { TOUR_STEPS, resolveStep, stepsFor } from "@/lib/onboarding";
import { useSidebar } from "../ui/sidebar";
import { preparationGaps } from "@/lib/teacher-workflow";
import { useTeacher } from "../teacher-context";
import { Action } from "../teacher-shared";
import type { Tour } from "./tour-store";

type Box = { top: number; left: number; width: number; height: number };
const PAD = 7;
const GAP = 14;
const EDGE = 12;
/** An optional thing not on screen by now is passed over. */
const OPTIONAL_MS = 1500;
/** A tap that has not brought its screen up by now is helped along. */
const ARRIVE_MS = 2500;
/** Anything else missing by now: say so, and offer the way on. */
const LOST_MS = 7000;
/** Nobody waits longer than this without a way out on the screen. */
const SLOW_MS = 1600;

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
  const clampY = (y: number) => Math.max(EDGE, Math.min(y, H - h - EDGE));
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  if (W - right >= w + GAP + EDGE) return { top: clampY(box.top), left: right + GAP };
  if (H - bottom >= h + GAP + EDGE) return { top: bottom + GAP, left: clampX(box.left) };
  if (box.top >= h + GAP + EDGE) return { top: box.top - h - GAP, left: clampX(box.left) };
  if (box.left >= w + GAP + EDGE) return { top: clampY(box.top), left: box.left - w - GAP };
  // No clear side: the corner that covers least of it, the bottom ones first.
  let best: { top: number; left: number; over: number } | undefined;
  for (const top of [Math.max(EDGE, H - h - EDGE), EDGE])
    for (const left of [clampX(W), EDGE]) {
      const over = Math.max(0, Math.min(right, left + w) - Math.max(box.left, left)) * Math.max(0, Math.min(bottom, top + h) - Math.max(box.top, top));
      if (!best || over < best.over) best = { top, left, over };
    }
  return { top: best!.top, left: best!.left };
}

/** Takes everything but the card, and what is to be tapped, out of reach of a
 * screen reader as the cover does for a finger. Gives back the way to undo it. */
function isolate(keep: HTMLElement | null): () => void {
  const off: Element[] = [];
  for (let node: Element = keep ?? document.body; ; node = node.parentElement!) {
    const around = node === document.body ? (keep ? [] : [...node.children]) : [...node.parentElement!.children].filter((x) => x !== node);
    for (const el of around)
      if (!el.classList.contains("tour") && !el.hasAttribute("inert")) {
        el.setAttribute("inert", "");
        off.push(el);
      }
    if (node === document.body || node.parentElement === document.body) break;
  }
  return () => off.forEach((el) => el.removeAttribute("inert"));
}

/** Bring it into view, leaving room for the card on a phone. */
function reveal(el: HTMLElement, inMenu: boolean) {
  if (inMenu) return el.scrollIntoView({ block: "nearest" });
  const r = el.getBoundingClientRect();
  const head = PAD + 5;
  const room = window.innerHeight * (window.innerHeight < 500 ? 0.3 : window.innerWidth < 768 ? 0.55 : 0.85);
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
export function Walkthrough({ tour, onMove, onLeave, onFinish }: { tour: Tour; onMove: (to: Tour) => void; onLeave: () => void; onFinish: () => void }) {
  const { classroom, students, assessments, go } = useTeacher();
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  const pathname = usePathname();
  const steps = stepsFor(
    { sample: classroom.demo, phone: isMobile, students: students.length, test: assessments.some((a) => a.source === "sample" && preparationGaps(a).ready) },
    tour.part,
  );
  const step = resolveStep(steps, tour.step);
  const index = steps.indexOf(step);
  const [box, setBox] = useState<Box | null>(null);
  const [wait, setWait] = useState<"" | "slow" | "lost">("");
  const lost = wait === "lost";
  const [place, setPlace] = useState<CSSProperties>({});
  const card = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLElement | null>(null);
  const ready = !step.target || box !== null || wait !== "";
  const lastStep = index === steps.length - 1;

  function move(by: 1 | -1) {
    const next = steps[index + by];
    if (next) onMove({ ...tour, step: next.id, back: by === -1 });
    else if (by === 1) onFinish();
  }
  // The latest of everything the frame loop below reads, so it is started once
  // for a step and not on every render.
  const live = useRef({ move, onMove, tour, go, pathname, isMobile, openMobile, setOpenMobile });
  useLayoutEffect(() => {
    live.current = { move, onMove, tour, go, pathname, isMobile, openMobile, setOpenMobile };
  });

  useEffect(() => {
    let frame = 0;
    let shownAt = 0;
    let settled = false;
    let sent = false;
    let last = "";
    let answered = false;
    let kept: HTMLElement | null = null;
    let release = isolate(null);
    const began = performance.now();
    target.current = null;
    const look = () => {
      frame = requestAnimationFrame(look);
      const now = live.current;
      const waited = performance.now() - began;
      // The drawer is opened for a step inside it, and closed for any other.
      if (now.isMobile && now.openMobile !== Boolean(step.menu) && !answered) now.setOpenMobile(Boolean(step.menu));
      if (!step.target) return;
      const there = !step.path || step.path === now.pathname;
      const opened = new URLSearchParams(window.location.search).has("id");
      // Back at a step inside a test that has since been closed: open it again.
      if (there && step.test === "open" && !opened && !answered) {
        answered = true;
        now.onMove({ ...now.tour, step: "go-test", back: false });
        return;
      }
      const here = there && !(step.test === "list" && opened);
      const el = here ? find(step.target) : null;
      target.current = el;
      const keep = step.tap ? el : null;
      if (keep !== kept) {
        release();
        release = isolate(keep);
        kept = keep;
      }
      if (!el) {
        if (last) {
          last = "";
          shownAt = 0;
          settled = false;
          setBox(null);
        }
        if (answered) return;
        if (!here && !sent && (now.tour.back || there || waited > ARRIVE_MS)) {
          sent = true;
          now.go(step.path!);
        } else if (here && step.optional && waited > OPTIONAL_MS) {
          answered = true;
          now.move(now.tour.back ? -1 : 1);
        } else if (waited > SLOW_MS) setWait(waited > LOST_MS ? "lost" : "slow");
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
        setWait("");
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
      release();
      setBox(null);
      setWait("");
    };
  }, [step]);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const put = () => setPlace(placeCard(box, el.offsetWidth, el.offsetHeight));
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, [box, step, ready, wait]);

  // Read out, and where the keyboard is, as each step comes up.
  useEffect(() => {
    if (ready) card.current?.focus({ preventScroll: true });
  }, [ready, step, wait]);

  // The end of the last step is the end of the walkthrough, however it is closed.
  const end = lastStep ? onFinish : onLeave;
  // The keyboard reaches the card and the lit thing, and nothing covered.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        end();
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
  }, [step, end]);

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
    if (part) return onMove({ ...tour, step: part.id, back: false });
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
        <div ref={card} className="tour-card" style={place} role="dialog" aria-modal={!step.tap || undefined} aria-labelledby="tour-title" aria-describedby="tour-text" tabIndex={-1}>
          <p className="tour-part">{step.part}</p>
          <h2 id="tour-title">{step.title}</h2>
          <p id="tour-text">
            {lost ? "This part isn’t on your screen right now, so let’s move on." : wait ? "One moment, this screen is still opening." : step.text}
            {step.tap && !wait && <strong className="tour-tap"><Hand size={16} aria-hidden="true" /> {step.tap}</strong>}
          </p>
          <div className="tour-progress" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
            <span style={{ width: ((index + 1) / steps.length) * 100 + "%" }} />
          </div>
          <div className="tour-actions">
            {(!lastStep || wait === "slow") && <button type="button" className="tour-leave" onClick={onLeave}>End walkthrough</button>}
            {index > 0 && (
              <button type="button" className="tour-back" aria-label="Back" onClick={() => move(-1)}>
                <ArrowLeft size={16} />
              </button>
            )}
            {wait !== "slow" && (
              <Action variant={"small" + (step.tap && !lost ? " secondary" : "")} onClick={next}>
                {lastStep ? "Finish" : "Next"} {!lastStep && <ArrowRight size={14} />}
              </Action>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
