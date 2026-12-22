import * as THREE from "three";

/**
 * The home page's 3D story: a class set on a desk is photographed, grouped by
 * answer, becomes the class grid, and then a lesson. Position 0..4 comes from
 * how far the page has scrolled (see living-stack.tsx).
 *
 * The papers are pictures of made-up student work in public/images/stack: one
 * file of 24 worksheets, one of the same students' answers to question 4, and
 * four sharper pages for the tops of the piles.
 */

const N = 24;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rnd = (i: number) => {
  const s = Math.sin(i * 127.1 + 3) * 43758.5;
  return s - Math.floor(s) - 0.5;
};

/** Which student's paper each sheet is, so the two answer groups start mixed. */
const ORDER = Array.from({ length: N }, (_, a) => a).sort((a, b) => ((a * 7919) % N) - ((b * 7919) % N));

type Pose = [THREE.Vector3, THREE.Quaternion, THREE.Vector3, number];
type U = Record<string, { value: unknown }>;
type Cell = [keyof typeof TONE, string?, string?, string?];

const TONE = {
  r: ["#fbe9e7", "#9c2420", "#e5aba5"],
  y: ["#fbf2d2", "#6e5200", "#dfcb86"],
  g: ["#e3f1e5", "#1c5f33", "#a9d0b3"],
  b: ["#e4ecf8", "#1f4a8c", "#adc3e3"],
  n: ["#dfe5e1", "#59675f", "#c8d1cb"],
} as const;

/** The same numbers as the real class grid pictured further down the page. */
const CELLS: Cell[] = [
  ["n"], ["r", "50%", "Reteach", "3 questions"], ["n"], ["n"],
  ["b", "94%", "Extend", "2 questions"], ["g", "86%", "Move on", "3 questions"], ["n"], ["n"],
  ["y", "63%", "Monitor", "1 question"], ["y", "69%", "Monitor", "3 questions"], ["y", "63%", "Monitor", "1 question"], ["n"],
  ["n"], ["y", "75%", "Monitor", "1 question"], ["n"], ["n"],
];

const LESSON: [string, string, string][] = [
  ["0–2", "Activate", "Are we finding groups, a total, or a difference? Estimate first."],
  ["2–5", "Model", "6 × 24 = 144. Then 144 − 38 = 106. Label what each number means."],
  ["5–9", "Guide", "5 packs of 16 markers, give away 27. Name each step before computing."],
  ["9–12", "Try it", "Underline the question, circle useful numbers, write the plan."],
  ["12–15", "Check", "Two-question exit ticket."],
];

const HALF_VIEW = 0.2793;
/** What each chapter shows, in scene units: top, bottom, left, right. The camera fits it in the space the words leave. */
type Box = [number, number, number, number];
const WIDE: Box[] = [[2.75, -2.75, -3.5, 4.5], [2.75, -3, -3.6, 3.6], [2.15, -1.85, -3.6, 4.05], [2.4, -2.25, -3.95, 4], [3.1, -3.2, -2.45, 2.45]];
const NARROW: Box[] = [[1.95, -2.35, -3.55, 3.55], [3.3, -3.9, -2, 2], [3.4, -3.7, -3.3, 3.3], [3.5, -2.95, -3.35, 3.35], [3.45, -3.6, -2.75, 2.75]];

export type StackScene = { dispose: () => void };

export async function startScene(opts: {
  canvas: HTMLCanvasElement;
  home: HTMLElement;
  /** Story position from the scroll, 0..4. */
  where: () => number;
  /** Shows the caption for a story position. */
  chapter: (s: number) => void;
  onReady: () => void;
  /** The browser took the 3D away (it does this to save memory). */
  onLost: () => void;
}): Promise<StackScene> {
  const { canvas, home, where, chapter, onReady, onLost } = opts;
  const css = getComputedStyle(canvas);
  const sans = css.getPropertyValue("--font-figtree").trim() || "system-ui, sans-serif";
  const serif = css.getPropertyValue("--font-newsreader").trim() || "Georgia, serif";

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const trash: { dispose: () => void }[] = [renderer];
  const keep = <T extends { dispose: () => void }>(x: T) => { trash.push(x); return x; };

  const loader = new THREE.TextureLoader();
  const picture = async (name: string) => {
    const t = keep(await loader.loadAsync(`/images/stack/${name}.webp`));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  let pictures: THREE.Texture[];
  try {
    [pictures] = await Promise.all([
      Promise.all(["sheets", "answers", "top-1", "top-2", "essay-1", "essay-2"].map(picture)),
      Promise.all([document.fonts.load(`600 40px ${sans}`), document.fonts.load(`500 40px ${serif}`)]).catch(() => null),
    ]);
  } catch (e) {
    trash.forEach((x) => x.dispose());
    throw e;
  }
  const [sheets, answers, top1, top2, essay1, essay2] = pictures;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera((HALF_VIEW * 360) / Math.PI, 1, 0.1, 60);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9a90, 1.45));
  const lamp = new THREE.SpotLight(0xfff5e6, 205, 40, 0.62, 0.8, 2);
  lamp.position.set(4.6, 8.2, 7.4);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.0004;
  lamp.shadow.normalBias = 0.012;
  lamp.shadow.radius = 6;
  scene.add(lamp, lamp.target);
  const world = new THREE.Group();
  // The camera moves, not the papers, so the shadows only need redrawing when the story moves.
  const rig = new THREE.Group();
  rig.add(camera);
  scene.add(world, rig);
  renderer.shadowMap.autoUpdate = false;

  const draw = (w: number, h: number, paint: (x: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    paint(c.getContext("2d")!, w, h);
    const t = keep(new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const cellPicture = (c: Cell) =>
    draw(480, 288, (x, w, h) => {
      const k = TONE[c[0]];
      x.fillStyle = k[0];
      x.fillRect(0, 0, w, h);
      x.strokeStyle = k[2];
      x.lineWidth = 6;
      x.strokeRect(3, 3, w - 6, h - 6);
      x.fillStyle = k[1];
      if (!c[1]) {
        x.font = `500 38px ${sans}`;
        x.fillText("Not tested", 34, h / 2 + 14);
        return;
      }
      x.font = `600 112px ${sans}`;
      x.fillText(c[1], 30, 124);
      x.font = `600 46px ${sans}`;
      x.fillText(c[2]!, 34, 190);
      x.font = `400 36px ${sans}`;
      x.fillText(c[3]!, 34, 244);
    });
  const wrap = (x: CanvasRenderingContext2D, t: string, l: number, y: number, max: number, step: number) => {
    let row = "";
    for (const word of t.split(" ")) {
      if (x.measureText(row + word).width > max) {
        x.fillText(row, l, y);
        y += step;
        row = "";
      }
      row += word + " ";
    }
    x.fillText(row, l, y);
    return y + step;
  };
  const lesson = draw(1024, 1328, (x, w, h) => {
    x.fillStyle = "#fdfdfb";
    x.fillRect(0, 0, w, h);
    x.fillStyle = "#3f6b52";
    x.font = `600 30px ${sans}`;
    x.fillText("4.OA.A.3", 64, 100);
    x.font = `500 84px ${serif}`;
    x.fillStyle = "#0a2b1f";
    x.fillText("Multi-step word", 60, 200);
    x.fillText("problems", 60, 284);
    x.font = `400 31px ${sans}`;
    x.fillStyle = "#41594e";
    let y = wrap(x, "Identify the question, choose two operations in order, and explain what the answer means.", 64, 346, 890, 44);
    ["Visual", "Hands-on", "Auditory"].forEach((t, i) => {
      x.fillStyle = i ? "#eef2ee" : "#0a3b28";
      x.fillRect(64 + i * 302, y + 4, 286, 66);
      x.fillStyle = i ? "#0a3b28" : "#fff";
      x.font = `600 29px ${sans}`;
      x.fillText(t, 88 + i * 302, y + 47);
    });
    y += 126;
    for (const [mins, name, what] of LESSON) {
      x.fillStyle = "#d5ddd7";
      x.fillRect(64, y - 40, 896, 2);
      x.fillStyle = "#3f6b52";
      x.font = `600 31px ${sans}`;
      x.fillText(mins + " min", 64, y + 8);
      x.fillStyle = "#0a2b1f";
      x.font = `600 36px ${sans}`;
      x.fillText(name, 270, y + 8);
      x.fillStyle = "#41594e";
      x.font = `400 28px ${sans}`;
      y = wrap(x, what, 270, y + 50, 690, 36) + 40;
    }
  });
  const label = (text: string, sub: string, w: number, h: number, bg: string, fg: string, center = false) => {
    const map = draw(Math.round(w * 220), Math.round(h * 220), (x, W, H) => {
      if (bg) {
        x.fillStyle = bg;
        x.beginPath();
        x.roundRect(0, 0, W, H, 14);
        x.fill();
      }
      x.fillStyle = fg;
      x.textAlign = center ? "center" : "left";
      const left = center ? W / 2 : bg ? 30 : 0;
      x.font = `600 ${sub ? H * 0.42 : H * 0.5}px ${sans}`;
      x.fillText(text, left, sub ? H * 0.48 : H * 0.66);
      if (sub) {
        x.font = `400 ${H * 0.24}px ${sans}`;
        x.fillText(sub, left, H * 0.82);
      }
    });
    const m = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(w, h)),
      keep(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, map })),
    );
    m.renderOrder = 5;
    world.add(m);
    return m;
  };

  /* ---------- the 24 papers ---------- */
  const uScan = { value: -99 };
  const uGlow = { value: 0 };
  const sheetShape = keep(new THREE.PlaneGeometry(1, 1, 16, 8));
  const rect = (i: number) => new THREE.Vector4((i % 6) / 6, 1 - (Math.floor(i / 6) + 1) / 4, 1 / 6, 1 / 4);
  const whole = () => new THREE.Vector4(0, 0, 1, 1);
  const blank = draw(4, 4, (x) => { x.fillStyle = "#fff"; x.fillRect(0, 0, 4, 4); });
  const papers: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>[] = [];
  const uniforms: U[] = [];
  for (let i = 0; i < N; i++) {
    const who = ORDER[i];
    // The two sheets on top of the front pile use the sharper pictures.
    const sharp = who === 1 ? top1 : who === 2 ? top2 : null;
    const u: U = {
      uRA: { value: sharp ? whole() : rect(who) },
      uB: { value: i < 16 ? cellPicture(CELLS[i]) : blank },
      uC: { value: answers },
      uRC: { value: rect(who) },
      uM: { value: 0 }, uL: { value: 0 }, uDim: { value: 0 }, uFlat: { value: 0 }, uBend: { value: 0 },
      uScan, uGlow,
    };
    const m = keep(new THREE.MeshStandardMaterial({ map: sharp ?? sheets, roughness: 0.92, side: THREE.DoubleSide, transparent: true }));
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader =
        "uniform float uBend;varying vec3 vW;\n" +
        s.vertexShader
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\ntransformed.z+=uBend*(position.x*position.x*1.6+position.x*position.y+pow(max(0.,position.x-position.y-.55),2.)*3.);",
          )
          .replace("#include <project_vertex>", "#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;");
      s.fragmentShader =
        "uniform sampler2D uB,uC;uniform vec4 uRA,uRC;uniform float uM,uL,uDim,uFlat,uScan,uGlow;varying vec3 vW;\n" +
        s.fragmentShader
          .replace(
            "#include <map_fragment>",
            // Half a pixel in from each edge, so a neighbour in the shared picture never shows.
            "vec2 p=clamp(vMapUv,.003,.997);vec4 A=texture2D(map,uRA.xy+p*uRA.zw);A=mix(A,texture2D(uB,p),uM);A=mix(A,texture2D(uC,uRC.xy+p*uRC.zw),uL);diffuseColor*=A;",
          )
          .replace(
            "#include <opaque_fragment>",
            "float d=vW.x-uScan;float g=(smoothstep(.07,0.,abs(d))*1.+smoothstep(-1.3,0.,d)*step(d,0.)*.26)*uGlow;outgoingLight=mix(outgoingLight,diffuseColor.rgb,uFlat);outgoingLight=mix(outgoingLight,vec3(.78,.95,.5),clamp(g,0.,.8));outgoingLight*=1.-uDim;\n#include <opaque_fragment>",
          );
    };
    const mesh = new THREE.Mesh(sheetShape, m);
    mesh.castShadow = mesh.receiveShadow = true;
    world.add(mesh);
    papers.push(mesh);
    uniforms.push(u);
  }

  /* ---------- the desk: the rest of the front pile, three more, a pencil ---------- */
  const desk = new THREE.Group();
  const top = new THREE.Mesh(keep(new THREE.PlaneGeometry(60, 40)), keep(new THREE.ShadowMaterial({ opacity: 0.42 })));
  top.receiveShadow = true;
  desk.add(top);
  const THICK = 0.0108;
  const PW = 1.55;
  const PH = 2.02;
  const slab = keep(new THREE.BoxGeometry(PW, PH, THICK * 0.93));
  const slabPaper = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }));
  const pile = (x: number, y: number, n: number, turn: number, seed: number, face: THREE.Texture | null, cell?: number) => {
    const m = keep(new THREE.InstancedMesh(slab, slabPaper, n));
    const at = new THREE.Matrix4();
    const tone = new THREE.Color();
    let drift = 0;
    for (let z = 0; z < n; z++) {
      // Real piles shift in runs, where a set was tapped square and put down.
      if (z % 17 === 0) drift = rnd(seed + z) * 0.13;
      const stray = rnd(z * 3 + seed) > 0.42 ? 0.09 : 0.022;
      at.compose(
        new THREE.Vector3(x + drift + rnd(z * 5 + seed) * stray, y + drift * 0.6 + rnd(z * 7 + seed) * stray, THICK * (z + 0.5)),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, turn + drift * 0.35 + rnd(z * 11 + seed) * stray * 0.55)),
        new THREE.Vector3(1, 1, 1),
      );
      m.setMatrixAt(z, at);
      const v = 0.95 + rnd(z * 13 + seed) * 0.08;
      m.setColorAt(z, tone.setRGB(v, v * 0.995, v * 0.97));
    }
    m.castShadow = m.receiveShadow = true;
    desk.add(m);
    if (!face) return;
    let shape = sheetShape;
    if (cell !== undefined) {
      shape = keep(sheetShape.clone());
      const r = rect(cell);
      const uv = shape.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, r.x + uv.getX(k) * r.z, r.y + uv.getY(k) * r.w);
    }
    const f = new THREE.Mesh(shape, keep(new THREE.MeshStandardMaterial({ map: face, roughness: 0.92 })));
    f.scale.set(PW, PH, 1);
    f.position.set(x, y, THICK * n + 0.006);
    f.rotation.z = turn;
    f.castShadow = f.receiveShadow = true;
    desk.add(f);
  };
  const BASE = 42;
  pile(0, -0.35, BASE, 0.02, 40, null);
  pile(-1.95, 0.62, 78, 0.16, 3, essay1);
  pile(1.98, 0.78, 118, -0.11, 15, essay2);
  pile(0.2, 2.2, 56, 0.05, 27, sheets, 13);

  const pencil = new THREE.Group();
  const part = (geo: THREE.BufferGeometry, color: number, y: number, roughness = 0.45, metalness = 0) => {
    const m = new THREE.Mesh(keep(geo), keep(new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true })));
    m.position.y = y;
    m.castShadow = true;
    pencil.add(m);
  };
  part(new THREE.CylinderGeometry(0.042, 0.042, 1.5, 6), 0xd99a1f, 0);
  part(new THREE.CylinderGeometry(0.011, 0.042, 0.15, 6), 0xe3c193, 0.825, 0.9);
  part(new THREE.ConeGeometry(0.011, 0.04, 6), 0x2a2a2c, 0.92, 0.6);
  part(new THREE.CylinderGeometry(0.044, 0.044, 0.12, 14), 0xb9bdb9, -0.81, 0.35, 0.8);
  part(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 14), 0xc4776d, -0.92, 0.9);
  pencil.position.set(1.36, -1.02, 0.045);
  pencil.rotation.z = -0.42;
  desk.add(pencil);
  world.add(desk);

  const right = label("106", "12 match your key", 2.8, 0.83, "#d9ebd0", "#0c3222");
  const wrong = label("182", "12 made the same mistake", 2.8, 0.83, "#f6d9d4", "#8d1d19");
  const cols = ["DOK 1", "DOK 2", "DOK 3", "DOK 4"].map((t) => label(t, "", 1.5, 0.4, "", "#d9ebe0", true));
  const names: [string, string][] = [["4.OA", "Algebraic thinking"], ["4.NBT", "Base ten"], ["RI", "Informational text"], ["RL", "Literature"]];
  const rowsNarrow = names.map(([a, b]) => label(`${a}  ${b}`, "", 4.2, 0.34, "", "#ffffff"));
  const rowsWide = names.map(([a, b]) => label(a, b, 1.75, 0.62, "", "#ffffff"));
  const beam = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(0.045, 6.7)),
    keep(new THREE.MeshBasicMaterial({ color: 0xe6ffb8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })),
  );
  beam.position.z = 1;
  world.add(beam);

  /* ---------- where every paper sits in each of the five chapters ---------- */
  const E = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const TILT = -0.96;
  const deskTurn = E(TILT, 0, 0);
  let wide = true;
  let poses: Pose[][] = [];
  /** The camera for each chapter: how far back it is, and how far the picture moves left and up. */
  let views: [number, number, number][] = [];
  let near0 = 1;
  let deskY = 0;

  const layout = () => {
    // The desk is seen from closer than the rest of the story.
    near0 = wide ? 1.24 : 1.16;
    deskY = wide ? -0.6 : -0.75;
    poses = papers.map((_, i) => {
      const o: Pose[] = [];
      { // the front pile
        const p = V(rnd(i) * 0.12, rnd(i + 50) * 0.1 - 0.35, THICK * BASE + 0.012 + i * THICK).multiplyScalar(near0).applyQuaternion(deskTurn);
        p.y += deskY;
        p.z += wide ? 1.6 : 1;
        o.push([p, deskTurn.clone().multiply(E(0, 0, 0.02 + rnd(i + 9) * (i > 20 ? 0.2 : 0.1))), V(PW * near0, PH * near0, 1), 0.03]);
      }
      { // photographed: a gently curved wall
        const nx = wide ? 6 : 4;
        const ny = N / nx;
        const c = (i % nx) - (nx - 1) / 2;
        const r = Math.floor(i / nx) - (ny - 1) / 2;
        const k = wide ? 0.79 : 0.7;
        o.push([V(c * 1.36 * k, -r * 1.72 * k - (wide ? 0.12 : 0.3), c * c * 0.09), E(0, -c * 0.1, rnd(i) * 0.03), V(1.24 * k, 1.61 * k, 1), 0.03]);
      }
      { // two answer groups; the first twelve on the roster wrote 182
        const ok = ORDER[i] >= 12;
        const mates = papers.map((_p, k) => k).filter((k) => ORDER[k] >= 12 === ok);
        const n = mates.indexOf(i);
        if (wide) {
          const c = (n % 3) - 1;
          const r = Math.floor(n / 3) - 1.5;
          const side = ok ? -1 : 1;
          o.push([V(side * 1.94 + c * 1.22 + 0.22, -r * 0.74 - 0.32, n * 0.01), E(0, 0, rnd(i) * 0.03), V(1.15, 0.593, 1), 0.02]);
        } else {
          const c = (n % 4) - 1.5;
          const r = Math.floor(n / 4) - 1;
          o.push([V(c * 1.62, (ok ? 1.15 : -2.35) - r * 0.86, n * 0.01), E(0, 0, rnd(i) * 0.03), V(1.52, 0.785, 1), 0.02]);
        }
      }
      { // the class grid
        const c = i % 4;
        const r = Math.floor(i / 4) % 4;
        o.push([
          V((c - 1.5) * 1.62 + (wide ? 0.75 : 0), (1.5 - r) * (wide ? 1.04 : 1.46) - 0.15, i < 16 ? 0 : -0.3),
          E(0, 0, 0), i < 16 ? V(1.52, 0.94, 1) : V(0.9, 0.5, 1), 0,
        ]);
        // the lesson: the red box comes forward
        o.push(
          i === 1
            ? [V(0, -0.1, 1.2), E(0, wide ? -0.13 : 0, 0), wide ? V(4.1, 5.32, 1) : V(5, 6.48, 1), 0.012]
            : [V((c - 1.5) * 2.5, (1.5 - r) * 1.9, -5), E(0, 0, 0), i < 16 ? V(1.52, 0.94, 1) : V(0.9, 0.5, 1), 0],
        );
      }
      return o;
    });
    cols.forEach((m, c) => m.position.set((c - 1.5) * 1.62 + (wide ? 0.75 : 0), wide ? 2.12 : 3.2, 0));
    rowsWide.forEach((m, r) => m.position.set(-3.05, (1.5 - r) * 1.04 - 0.15, 0));
    rowsNarrow.forEach((m, r) => m.position.set(-1.1, (1.5 - r) * 1.46 + 0.5, 0.02));
    if (wide) {
      right.position.set(-2.08, 1.62, 0);
      wrong.position.set(1.8, 1.62, 0);
    } else {
      right.position.set(-1.74, 2.9, 0);
      wrong.position.set(-1.74, -0.6, 0);
    }
  };

  /** Lowered on a computer that can't keep up, so the motion stays smooth. */
  let ratio = Math.min(devicePixelRatio, 2);
  let fresh = true;
  const size = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    // The same split as marketing.css: words beside the scene, or under it.
    wide = w > 900 || (h <= 560 && w > 560);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const rail = home.querySelector<HTMLElement>(".ls-rail");
    const right = rail?.offsetWidth ? rail.offsetLeft : w;
    // Below the menu bar, which is closer to the edge on a phone held sideways.
    const bar = wide ? (h <= 560 ? 76 : 96) : 98;
    views = [...home.querySelectorAll<HTMLElement>(".ls-cap")].map((cap, i) => {
      const [top, bottom, l, r] = (wide ? WIDE : NARROW)[i];
      // Beside the words on a computer, above them on a phone, however long the words are.
      const x0 = wide ? cap.offsetLeft + cap.offsetWidth + 24 : 8;
      const x1 = right + (wide ? -24 : 10);
      const y1 = wide ? h - 28 : cap.offsetTop - 16;
      const unit = Math.min(Math.max(80, x1 - x0) / (r - l), Math.max(80, y1 - bar) / (top - bottom));
      return [
        h / unit / (2 * Math.tan(HALF_VIEW)),
        w / 2 + ((l + r) / 2) * unit - (x0 + x1) / 2,
        h / 2 - ((top + bottom) / 2) * unit - (bar + y1) / 2,
      ];
    });
    layout();
    fresh = true;
  };

  const at = new THREE.Vector3();
  const twist = new THREE.Quaternion();
  const turn = new THREE.Euler();
  /** Draws the story at s. The clock only drives a slight float, so nothing on screen is ever quite still. */
  const pose = (s: number, clock: number) => {
    const k = Math.min(3, Math.floor(s));
    const f = s - k;
    const pan = smooth(f);
    const v = (n: 0 | 1 | 2) => mix(views[k][n], views[k + 1][n], pan);
    camera.position.z = v(0);
    camera.setViewOffset(canvas.clientWidth, canvas.clientHeight, v(1), v(2), canvas.clientWidth, canvas.clientHeight);
    papers.forEach((m, i) => {
      // The top sheet leaves the pile first; the rest follow in one long wave.
      const lag = ((k === 0 ? N - 1 - i : i) / (N - 1)) * 0.36;
      const t = smooth(clamp((f - lag) / 0.64));
      const arc = Math.sin(t * Math.PI);
      const A = poses[i][k];
      const B = poses[i][k + 1];
      const u = uniforms[i];
      const teach = k === 3 && i === 1;
      const float = k === 0 ? t : 1;
      at.lerpVectors(A[0], B[0], t);
      at.x += arc * rnd(i + 31) * (k < 2 ? 0.9 : 0.3);
      at.y += arc * (k === 0 ? 0.5 : 0.12) + Math.sin(clock * 0.8 + i * 1.7) * 0.014 * float;
      at.z += arc * (k === 0 ? 1.8 : teach ? 0.8 : 1) * (1 + rnd(i));
      m.position.copy(at);
      const roll = k < 2 ? arc : arc * 0.35;
      turn.set(roll * 0.3 * (1 + rnd(i + 5)), roll * rnd(i + 17) * 0.9, roll * rnd(i + 23) * 0.5 + Math.sin(clock * 0.6 + i * 2.3) * 0.004 * float);
      m.quaternion.slerpQuaternions(A[1], B[1], t).multiply(twist.setFromEuler(turn));
      m.scale.lerpVectors(A[2], B[2], t);
      u.uBend.value = mix(A[3], B[3], t) + arc * 0.16 * Number(k < 2);
      const swap = smooth(clamp((t - 0.3) * 2.2));
      u.uM.value = k < 2 ? 0 : k === 2 ? swap : 1;
      u.uFlat.value = k < 1 ? t * 0.88 : k === 1 ? mix(0.88, 0.92, t) : k === 2 ? mix(0.92, 1, t) : 1;
      u.uC.value = teach ? lesson : answers;
      u.uRC.value = teach ? WHOLE : cellRect[i];
      u.uL.value = k === 3 ? (teach ? swap : 0) : k === 1 ? swap : k === 2 ? 1 - swap : 0;
      u.uDim.value = k === 3 && i !== 1 ? t * 0.6 : 0;
      // Four by four make the grid; at the end everything but the lesson falls away.
      m.material.opacity = i >= 16 && k >= 2 ? (k === 2 ? 1 - swap : 0) : k === 3 && !teach ? 1 - smooth(clamp((t - 0.3) / 0.6)) : 1;
      m.visible = m.material.opacity > 0.01;
      m.renderOrder = teach ? 3 : 0;
      m.castShadow = s < 1.2;
    });
    const away = clamp(s * 1.5);
    desk.position.set(0, deskY - away * away * (3 - 2 * away) * 9, wide ? 1.6 : 1);
    desk.scale.setScalar(near0);
    desk.quaternion.copy(deskTurn);
    desk.visible = away < 1;
    const show = (m: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, o: number) => {
      m.material.opacity = o;
      m.visible = o > 0;
    };
    const near = (c: number) => smooth(clamp(1.35 - Math.abs(s - c) * 4));
    show(right, near(2));
    show(wrong, near(2));
    for (const m of [...cols, ...(wide ? rowsWide : rowsNarrow)]) show(m, near(3));
    for (const m of wide ? rowsNarrow : rowsWide) m.visible = false;
    // The light passes while the wall is up.
    const pass = clamp((s - 0.72) / 0.75);
    uScan.value = mix(-5, 6.4, pass);
    uGlow.value = clamp((s - 0.7) * 8) * clamp((1.5 - s) * 6);
    beam.position.x = uScan.value;
    show(beam, uGlow.value * 0.75 * clamp((4 - Math.abs(uScan.value)) * 3));
  };
  const WHOLE = whole();
  const cellRect = ORDER.map(rect);

  size();
  const resize = new ResizeObserver(size);
  resize.observe(canvas);
  let mx = 0;
  let my = 0;
  const onPointer = (e: PointerEvent) => {
    mx = e.clientX / innerWidth - 0.5;
    my = e.clientY / innerHeight - 0.5;
  };
  addEventListener("pointermove", onPointer, { passive: true });
  let seen = true;
  const watch = new IntersectionObserver((e) => { seen = e[0].isIntersecting; });
  watch.observe(home);

  // Everything goes to the graphics card now, so no chapter stutters the first time it shows.
  const pictured = [...pictures, blank, lesson, ...uniforms.map((u) => u.uB.value as THREE.Texture)];
  for (const m of [right, wrong, ...cols, ...rowsWide, ...rowsNarrow]) pictured.push(m.material.map!);
  pictured.forEach((t) => renderer.initTexture(t));
  await renderer.compileAsync(scene, camera).catch(() => null);

  let raf = 0;
  let ready = false;
  let before = 0;
  let s = -1;
  let speed = 0;
  let drawn = -1;
  let lookX = 0;
  let lookY = 0;
  // How long frames take, on average. See "ratio" above.
  let pace = 16;
  let frames = 0;
  let still = false;
  /** The pace before the resolution was last lowered; -1 once it is settled. */
  let paceWas = 0;
  let clock = 0;
  const lost = () => onLost();
  const back = () => { ready = false; fresh = true; };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", back);
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const gap = now - before;
    before = now;
    if (!seen || !poses.length) return;
    const dt = Math.min(gap, 50) / 1000;
    const target = where();
    if (s < 0) s = target;
    else {
      // A spring that never overshoots, timed by the clock: the same glide at 60 or 120 frames a second.
      const pull = 11;
      const fade = Math.exp(-pull * dt);
      const off = s - target;
      const push = (speed + pull * off) * dt;
      speed = (speed - pull * push) * fade;
      s = clamp(target + (off + push) * fade, 0, 4);
      if (Math.abs(target - s) < 0.00005) { s = target; speed = 0; }
    }
    const follow = 1 - Math.exp(-4 * dt);
    const lookedX = lookX;
    const lookedY = lookY;
    lookX += (mx * 0.08 - lookX) * follow;
    lookY += (my * 0.05 - lookY) * follow;
    const moved = fresh || s !== drawn;
    // A computer that can't keep up draws only when something moved.
    if (still && !moved && Math.abs(lookX - lookedX) + Math.abs(lookY - lookedY) < 0.0002) return;

    if (gap < 250) pace += (gap - pace) * 0.08;
    if (++frames > 45 && pace > 23) {
      frames = 0;
      if (paceWas > 0 && pace > paceWas * 0.85 && pace < 40) {
        // Fewer pixels didn't help: the screen itself runs at 30, as a phone saving power does.
        ratio = Math.min(devicePixelRatio, 2);
        paceWas = -1;
        size();
      } else if (paceWas >= 0 && ratio > 1) {
        paceWas = pace;
        ratio = Math.max(1, ratio * 0.75);
        size();
      } else if (pace >= 40) still = true;
    }
    if (!still) clock += dt;
    // Between chapters the camera swings a little to one side and back.
    rig.rotation.y = -lookX + Math.sin(clock * 0.45) * 0.018 + Math.sin(s * Math.PI) * 0.1;
    rig.rotation.x = -lookY + Math.sin(clock * 0.37 + 1) * 0.01;
    pose(s, clock);
    if (moved) {
      chapter(s);
      renderer.shadowMap.needsUpdate = s < 1.3;
    }
    renderer.render(scene, camera);
    drawn = s;
    fresh = false;
    if (!ready && !renderer.getContext().isContextLost()) {
      ready = true;
      onReady();
    }
  };
  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      resize.disconnect();
      watch.disconnect();
      removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", back);
      trash.reverse().forEach((x) => x.dispose());
    },
  };
}
