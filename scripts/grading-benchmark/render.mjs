/** Draws the made-up papers: one JPEG per student and page, in a browser. The
 * "handwriting" is a slanted, jittered font with a hand-drawn wobble -- enough to
 * tell crossed-out, erased, faint and messy apart, not a stand-in for children's
 * real handwriting (see README.md, Limits). */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TESTS, STUDENTS } from "./cases.mjs";

const PER_PAGE = 7;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** Seeded, so the same papers are drawn every time. */
function random(seed) {
  let x = seed * 7919 + 17;
  return () => ((x = (x * 48271) % 2147483647) / 2147483647);
}

function ink(a, rnd) {
  if (!a.ink) return "";
  if (a.look === "scrawl") {
    const line = () => `<path d="M4 ${(8 + rnd() * 24).toFixed(0)} ${Array.from({ length: 30 }, () => `L${(4 + rnd() * 110).toFixed(0)} ${(3 + rnd() * 34).toFixed(0)}`).join(" ")}" />`;
    return `<div class="ink"><svg viewBox="0 0 200 40">${line()}</svg></div>`;
  }
  const wild = a.look === "messy" ? 3 : 1;
  const letters = a.ink
    .split(/(~~.*?~~|\^\^.*?\^\^)/)
    .filter(Boolean)
    .map((run) => {
      const gone = run.startsWith("~~"), rubbed = run.startsWith("^^");
      const chars = [...(gone || rubbed ? run.slice(2, -2) : run)]
        .map((c) => `<i style="transform:translateY(${((rnd() - 0.5) * 4 * wild).toFixed(1)}px) rotate(${((rnd() - 0.5) * 7 * wild).toFixed(1)}deg)">${c === " " ? "&nbsp;" : esc(c)}</i>`)
        .join("");
      return gone ? `<span class="gone">${chars}</span>` : rubbed ? `<span class="erased" style="display:inline-block">${chars}</span>` : `<span>${chars}</span>`;
    })
    .join("");
  return `<div class="ink ${a.look}">${letters}</div>`;
}

export function pages(test, s) {
  const out = [];
  for (let from = 0; from < test.questions.length; from += PER_PAGE) {
    const rnd = random((s + 1) * 100 + from + test.id.length);
    const rows = test.questions
      .slice(from, from + PER_PAGE)
      .map((q, i) => `<section><p><b>${from + i + 1}.</b> ${esc(q.text)}</p><div class="box">${ink(q.answers[s], rnd)}</div></section>`)
      .join("");
    out.push(`<!doctype html><meta charset="utf-8"><style>
      body{margin:0;width:850px;height:1100px;padding:40px 50px;box-sizing:border-box;background:#fdfcf8;font:18px "DejaVu Serif",serif;color:#222;transform:rotate(${((rnd() - 0.5) * 1.2).toFixed(2)}deg)}
      header{display:flex;justify-content:space-between;margin-bottom:14px} .box{height:74px;border-bottom:1px solid #bbb;padding-left:30px;overflow:hidden}
      p{margin:8px 0 0} .ink{font:italic 30px "FreeSerif",serif;color:#26356b;padding-top:14px;position:relative} .ink i{display:inline-block}
      .gone{position:relative;display:inline-block;margin-right:22px;opacity:.8} .gone::after{content:"";position:absolute;left:-5px;right:-5px;top:50%;border-top:4px solid #26356b;transform:rotate(-6deg)} .faint{opacity:.45} .erased{opacity:.09;filter:blur(1px)}
      svg{position:absolute;left:0;top:8px;width:210px;height:44px} path{fill:none;stroke:#26356b;stroke-width:3}
      .passage{font-size:16px;margin-bottom:6px}
    </style><header><span>${esc(test.title)}</span><span>Name: <span class="ink" style="padding:0">${esc(STUDENTS[s])}</span></span></header>${test.passage && !from ? `<div class="passage">${esc(test.passage)}</div>` : ""}${rows}`);
  }
  return out;
}

export async function render(dir, tests = TESTS) {
  const { chromium } = await import("playwright");
  const { chromiumPath } = await import("../browser-check/chromium.mjs");
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ executablePath: chromiumPath() });
  const page = await browser.newPage({ viewport: { width: 850, height: 1100 }, deviceScaleFactor: 1.5 });
  const files = {};
  for (const test of tests)
    for (let s = 0; s < STUDENTS.length; s++) {
      files[`${test.id}-s${s + 1}`] = [];
      for (const [n, html] of pages(test, s).entries()) {
        const file = path.join(dir, `${test.id}-s${s + 1}-p${n + 1}.jpg`);
        await page.setContent(html);
        writeFileSync(file, await page.screenshot({ type: "jpeg", quality: 85 }));
        files[`${test.id}-s${s + 1}`].push(file);
      }
    }
  await browser.close();
  return files;
}
