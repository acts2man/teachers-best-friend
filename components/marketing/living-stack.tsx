"use client";

import type Lenis from "lenis";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * The top of the home page. Five short chapters play as the page scrolls, with
 * the 3D papers (living-stack-scene.ts) behind the words. The words are plain
 * HTML, so they are there before the 3D loads, and if it never does (an old
 * browser, a blocked file) a picture of the stack stays in its place.
 */

const RAIL = ["The stack", "Photograph", "Group", "See the gap", "Reteach"];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
/** The scroll is this many chapters long: four moves, then a rest on the last one. */
const LONG = 4.4;
/** Where the page has to be for a chapter (0..4) to be on screen. */
const placeOf = (el: HTMLElement, chapter: number) =>
  el.getBoundingClientRect().top + scrollY + ((el.offsetHeight - innerHeight) * chapter) / LONG;

function Chapter({ first, children }: { first?: boolean; children: ReactNode }) {
  return <div className={first ? "ls-cap on" : "ls-cap"}>{children}</div>;
}

export function LivingStack() {
  const home = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wheel = useRef<Lenis | null>(null);
  const stopPlay = useRef<() => void>(() => {});

  useEffect(() => {
    const el = home.current;
    const gl = canvas.current;
    // Reduced motion: marketing.css lays the chapters out one after another.
    if (!el || !gl || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const caps = [...el.querySelectorAll<HTMLElement>(".ls-cap")];
    const rail = el.querySelector<HTMLElement>(".ls-rail");
    const steps = [...el.querySelectorAll<HTMLElement>(".ls-rail button")];

    // The story slows down at each chapter, so there's time to read, but never stops moving.
    const where = () => {
      const r = el.getBoundingClientRect();
      const p = Math.min(4, clamp(-r.top / (r.height - innerHeight)) * LONG);
      return p - (0.78 * Math.sin(2 * Math.PI * p)) / (2 * Math.PI);
    };
    const chapter = (s: number) => {
      const k = Math.round(s);
      caps.forEach((c, i) => {
        const o = smooth(clamp((0.4 - Math.abs(s - i)) / 0.2));
        c.style.opacity = String(o);
        c.style.setProperty("--off", String(clamp(i - s, -1, 1)));
        c.classList.toggle("on", o > 0.02);
      });
      rail?.style.setProperty("--at", String(s / 4));
      steps.forEach((c, i) => {
        c.classList.toggle("is-past", i < k);
        c.classList.toggle("is-now", i === k);
        if (i === k) c.setAttribute("aria-current", "step");
        else c.removeAttribute("aria-current");
      });
    };
    const onScroll = () => chapter(where());
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });

    let gone = false;
    // A mouse wheel moves the page in steps; this turns them into one glide. A key or a
    // press ends the glide, so the keyboard and the scroll bar work as they always do.
    const settle = () => wheel.current?.reset();
    addEventListener("keydown", settle);
    addEventListener("pointerdown", settle);
    import("lenis")
      .then(({ default: Wheel }) => { if (!gone) wheel.current = new Wheel({ autoRaf: true, lerp: 0.1 }); })
      .catch(() => null);
    let scene: { dispose: () => void } | null = null;
    import("./living-stack-scene")
      .then(({ startScene }) =>
        gone ? null : startScene({
          canvas: gl, home: el, where, chapter,
          onReady: () => {
            removeEventListener("scroll", onScroll);
            el.classList.add("is-live");
          },
          onLost: () => el.classList.remove("is-live"),
        }),
      )
      .then((s) => { if (gone) s?.dispose(); else scene = s; })
      // The picture of the stack is already showing, and the words still work.
      .catch((e) => console.warn("The 3D stack could not start; showing the picture instead.", e));

    return () => {
      gone = true;
      removeEventListener("scroll", onScroll);
      el.classList.remove("is-live");
      scene?.dispose();
      removeEventListener("keydown", settle);
      removeEventListener("pointerdown", settle);
      stopPlay.current();
      wheel.current?.destroy();
      wheel.current = null;
    };
  }, []);

  /** Plays the whole story by scrolling the page. Any touch, wheel or key stops it. */
  const play = () => {
    const el = home.current;
    if (!el) return;
    // The button is about to hide, and must not take the keyboard's place with it.
    el.focus({ preventScroll: true });
    const from = scrollY;
    // Ends any wheel glide still running, which would pull against this.
    wheel.current?.scrollTo(from, { immediate: true });
    const to = placeOf(el, 4.1);
    const start = performance.now();
    const stops = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    let stopped = false;
    const halt = () => {
      stopped = true;
      stops.forEach((e) => removeEventListener(e, halt));
    };
    stopPlay.current = halt;
    stops.forEach((e) => addEventListener(e, halt, { passive: true }));
    const go = (now: number) => {
      if (stopped || !el.isConnected) return halt();
      const t = clamp((now - start) / 17000);
      scrollTo({ top: from + (to - from) * t, behavior: "instant" });
      if (t < 1) requestAnimationFrame(go);
      else halt();
    };
    requestAnimationFrame(go);
  };

  const goTo = (chapter: number) => {
    const el = home.current;
    if (!el) return;
    stopPlay.current();
    const top = placeOf(el, chapter);
    const far = Math.abs(top - scrollY) / innerHeight;
    if (wheel.current) wheel.current.scrollTo(top, { duration: Math.min(4, 1.2 + far * 0.5), easing: smooth });
    else scrollTo({ top, behavior: "smooth" });
  };

  return (
    <section ref={home} tabIndex={-1} className="ls" aria-label="How a stack of papers becomes a lesson">
      <div className="ls-stage">
        <picture className="ls-still">
          <source media="(max-width: 900px) and (min-height: 561px), (max-width: 560px)" srcSet="/images/stack/still-phone.webp" />
          <img src="/images/stack/still.webp" alt="" />
        </picture>
        <canvas ref={canvas} aria-hidden="true" />
        <Chapter first>
          <h1><span>The stack goes in.</span> <span>Monday’s lesson comes out.</span></h1>
          <p>
            Photograph a class set with your phone. GradeLume reads the handwriting, checks it
            against your key, and shows you what to reteach and who needs it.
          </p>
          <div className="m-acts">
            <Link className="m-btn m-lime" href="/signup">Grade a class set free</Link>
            <button type="button" className="m-btn m-ghost" onClick={play}>Watch it happen</button>
          </div>
          <p className="ls-fine">36 pages a month, free. No card.</p>
        </Chapter>
        <Chapter>
          <h2>Photograph the pile.</h2>
          <p>
            Hold your phone over each page and the camera takes the shot when it’s steady. Pages
            are matched to your roster by the name on the paper. If a name isn’t clear, it asks you.
          </p>
        </Chapter>
        <Chapter>
          <h2>Same answer, same group.</h2>
          <p>
            Twelve students wrote 106, which is your key. Twelve wrote 182: they added the 38
            pencils instead of taking them away. Decide once for each group, and change any score
            you like.
          </p>
        </Chapter>
        <Chapter>
          <h2>The gap lights up.</h2>
          <p>
            Your class, by standard and depth of knowledge. Red needs reteaching. Blue is ready for
            more. Tap any box to see what’s behind it.
          </p>
        </Chapter>
        <Chapter>
          <h2>Tap the red box. Teach it.</h2>
          <p>
            You get a timed lesson on that exact standard, with practice and an exit ticket, in
            visual, hands-on and auditory versions. Edit any line before you use it.
          </p>
          <div className="m-acts">
            <Link className="m-btn m-lime" href="/signup">Try it with your class</Link>
          </div>
        </Chapter>
        <nav className="ls-rail" aria-label="Steps in the story">
          {RAIL.map((t, i) => (
            <button key={t} type="button" className={i ? "" : "is-now"} onClick={() => goTo(i)}><b>{t}</b></button>
          ))}
        </nav>
      </div>
    </section>
  );
}
