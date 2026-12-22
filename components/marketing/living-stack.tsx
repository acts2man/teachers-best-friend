"use client";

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
const ease = (x: number) => x * x * x * (x * (6 * x - 15) + 10);

function Chapter({ first, children }: { first?: boolean; children: ReactNode }) {
  return <div className={first ? "ls-cap on" : "ls-cap"}>{children}</div>;
}

export function LivingStack() {
  const home = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = home.current;
    const gl = canvas.current;
    // Reduced motion: marketing.css lays the chapters out one after another.
    if (!el || !gl || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const caps = [...el.querySelectorAll<HTMLElement>(".ls-cap")];
    const rail = [...el.querySelectorAll<HTMLElement>(".ls-rail span")];

    // Each chapter holds for a while, then moves on to the next.
    const where = () => {
      const r = el.getBoundingClientRect();
      const p = clamp(-r.top / (r.height - innerHeight)) * 4.6;
      const k = Math.min(4, Math.floor(p));
      return k >= 4 ? 4 : k + ease(clamp((p - k - 0.42) / 0.58));
    };
    const chapter = (s: number) => {
      const k = Math.round(s);
      const d = Math.abs(s - k);
      caps.forEach((c, i) => {
        const o = i === k ? clamp(1 - d * 4.5) : 0;
        c.style.opacity = String(o);
        c.classList.toggle("on", o > 0.02);
      });
      rail.forEach((c, i) => c.classList.toggle("on", i <= k));
    };
    const onScroll = () => chapter(where());
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });

    let gone = false;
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
    };
  }, []);

  /** Plays the whole story by scrolling the page. Any touch, wheel or key stops it. */
  const play = () => {
    const el = home.current;
    if (!el) return;
    // The button is about to hide, and must not take the keyboard's place with it.
    el.focus({ preventScroll: true });
    const from = scrollY;
    const to = el.offsetTop + (el.offsetHeight - innerHeight) * 0.93;
    const start = performance.now();
    const stops = ["wheel", "touchstart", "keydown"] as const;
    let stopped = false;
    const halt = () => {
      stopped = true;
      stops.forEach((e) => removeEventListener(e, halt));
    };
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
        <div className="ls-rail" aria-hidden="true">
          {RAIL.map((t) => <span key={t}>{t}</span>)}
        </div>
      </div>
    </section>
  );
}
