// Records one tutorial from the stand-in app: node record.cjs guided
// Frames come from Chrome's screencast (sharp text at 1920x1080); a drawn cursor shows every
// move and click. Each step is held for its narration: the real clip's length when
// audio/<name>/NN.wav exists, otherwise an estimate from the word count.
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const tut = require('./' + (process.argv[2]) + '.cjs');
const { chromium, context, page, BASE } = require('./standin.cjs');
const OUT = path.join(__dirname, 'out', tut.name); const AUD = path.join(__dirname, 'audio', tut.name);
fs.rmSync(path.join(OUT, 'frames'), { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, 'frames'), { recursive: true });

const words = (s) => s.split(/\s+/).filter(Boolean).length;
const clipLen = (i) => { const f = path.join(AUD, String(i + 1).padStart(2, '0') + '.wav'); if (!fs.existsSync(f)) return null; return +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim(); };
const durs = tut.steps.map((s, i) => { if (!s.say) return { real: true, d: 0 }; const real = clipLen(i); return { real: real !== null, d: real ?? words(s.say) / 2.55 + 0.3 }; });

const ZOOM = `(() => {
  const Z = 4 / 3; const done = new WeakSet();
  const fix = (rules) => { for (const r of rules) { if (r.cssRules && !r.style) { fix(r.cssRules); continue; } if (!r.style) continue;
    for (let k = 0; k < r.style.length; k++) { const prop = r.style[k]; const v = r.style.getPropertyValue(prop);
      if (/\\d(d|s|l)?vh/.test(v)) r.style.setProperty(prop, v.replace(/(-?[\\d.]+)(d|s|l)?vh/g, (m, n, u) => (+n / Z).toFixed(3) + (u || '') + 'vh'), r.style.getPropertyPriority(prop)); } } };
  const sweep = () => { for (const sh of document.styleSheets) { if (done.has(sh)) continue; try { fix(sh.cssRules); done.add(sh); } catch (e) {} } };
  const go = () => { if (!document.documentElement) return setTimeout(go, 5); document.documentElement.style.zoom = String(Z); sweep();
    new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true }); };
  go();
})();`;
const CURSOR = `(() => {
  const mk = () => {
    if (document.getElementById('tut-cursor') || !document.body) return;
    const c = document.createElement('div'); c.id = 'tut-cursor';
    c.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2 L3 24 L9 18.5 L13.2 27.5 L17 25.8 L12.9 17 L21 17 Z" fill="#1a2332" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: 2147483647, pointerEvents: 'none', transform: 'translate(-200px,-200px)', filter: 'drop-shadow(0 2px 3px rgba(0,0,0,.35))' });
    document.body.appendChild(c);
    // The page is zoomed (see ZOOM): the pointer sits inside it, so its offsets are in zoomed units.
    const z = () => parseFloat(document.documentElement.style.zoom) || 1;
    addEventListener('mousemove', (e) => { c.style.transform = 'translate(' + (e.clientX / z() - 2) + 'px,' + (e.clientY / z() - 1.5) + 'px)'; }, true);
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div');
      Object.assign(r.style, { position: 'fixed', left: e.clientX / z() - 22 + 'px', top: e.clientY / z() - 22 + 'px', width: '44px', height: '44px', borderRadius: '50%', border: '3px solid #7a9a2e', background: 'rgba(122,154,46,.2)', zIndex: 2147483646, pointerEvents: 'none', transition: 'transform .45s ease-out, opacity .45s ease-out', transform: 'scale(.4)', opacity: '1' });
      document.body.appendChild(r); requestAnimationFrame(() => { r.style.transform = 'scale(1.25)'; r.style.opacity = '0'; }); setTimeout(() => r.remove(), 600);
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
  const watch = () => { if (document.documentElement) new MutationObserver(mk).observe(document.documentElement, { childList: true, subtree: true }); else setTimeout(watch, 20); }; watch();
})();`;

(async () => {
  // A tutorial may pass browser flags (Pulpit Mode: a fake microphone, so voice-follow can run).
  const b = await chromium.launch(tut.launch || {});
  // Chrome's screencast ignores device pixel ratio, so the window is a true 1920x1080 and the page
  // is zoomed by 4/3: the same layout as a 1440x810 screen, drawn at full HD. Zoom does not
  // shrink vh units, so every vh/dvh in the page's stylesheets is scaled back by 3/4.
  const vp = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, ...(tut.contextOptions || {}) };  // e.g. a timezone, so "today" is a fresh day
  const ctx = await context(b, vp, tut.tweak);
  await ctx.addInitScript(ZOOM);
  if (tut.setup) await tut.setup(ctx);
  await ctx.addInitScript(CURSOR);
  const p = await page(ctx, tut.path);
  // Anything the tutorial must set up on the page before the first frame (the demo build: skip its tour, a first slide).
  if (tut.before) await tut.before(p);
  let mouse = { x: 960, y: 850 }; await p.mouse.move(mouse.x, mouse.y);

  const frames = []; const t0 = Date.now(); const now = () => (Date.now() - t0) / 1000;
  const cdp = await ctx.newCDPSession(p);
  cdp.on('Page.screencastFrame', async (f) => {
    const n = frames.length; const file = path.join(OUT, 'frames', String(n).padStart(6, '0') + '.jpg');
    frames.push({ file, t: now() }); fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch {}
  });
  const cast = { format: 'jpeg', quality: 93, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 };
  await cdp.send('Page.startScreencast', cast);

  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const glide = async (x, y) => { const sx = mouse.x, sy = mouse.y; const dist = Math.hypot(x - sx, y - sy); const n = Math.max(12, Math.min(45, Math.round(dist / 18))); for (let i = 1; i <= n; i++) { const k = ease(i / n); await p.mouse.move(sx + (x - sx) * k, sy + (y - sy) * k); await p.waitForTimeout(14); } mouse = { x, y }; };
  const loc = (sel) => p.locator(sel).first();
  const T = {
    // Keeps the last picture on screen while `fn` runs, so a page's loading never shows.
    cut: async (fn) => { await cdp.send('Page.stopScreencast'); await fn(); await cdp.send('Page.startScreencast', cast); },
    page: p,  // for a tutorial that must read the screen (Pulpit Mode reads its own words)
    wait: (ms) => p.waitForTimeout(ms),
    // Smooth scrollIntoView overshoots inside scrolling panels under the page zoom, so: jump there
    // instantly to learn where every scroller should end, put them back, then glide there.
    reveal: async (sel, block = 'center', settle = 800) => { const l = loc(sel); await l.waitFor({ state: 'visible', timeout: 15000 });
      await l.evaluate((el, block) => new Promise((done) => {
        const sc = []; for (let a = el.parentElement; a; a = a.parentElement) sc.push(a); sc.push(document.scrollingElement);
        const from = sc.map((a) => a.scrollTop); el.scrollIntoView({ block, behavior: 'instant' }); const to = sc.map((a) => a.scrollTop);
        sc.forEach((a, i) => { a.scrollTop = from[i]; });
        const t0 = performance.now(), D = 650, ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
        const step = (t) => { const k = Math.min(1, (t - t0) / D); sc.forEach((a, i) => { if (to[i] !== from[i]) a.scrollTop = from[i] + (to[i] - from[i]) * ease(k); }); if (k < 1) requestAnimationFrame(step); else done(); };
        requestAnimationFrame(step);
      }), block);
      await p.waitForTimeout(Math.max(0, settle - 650)); },
    hover: async (sel) => { const l = loc(sel); await l.waitFor({ state: 'visible', timeout: 15000 });
      // Hidden by the window or by a scrolling panel it sits in (a sheet, a list)? Scroll it into view smoothly first.
      const clipped = await l.evaluate((el) => { const r = el.getBoundingClientRect(); const top = Math.min(r.height, 60); for (let a = el.parentElement; a; a = a.parentElement) { const cs = getComputedStyle(a); if (/(auto|scroll)/.test(cs.overflowY) && a.scrollHeight > a.clientHeight) { const b = a.getBoundingClientRect(); if (r.top < b.top + 4 || r.top + top > b.bottom - 4) return true; } } return r.top < 50 || r.top + top > 1050; });
      if (clipped) await T.reveal(sel); let bx = await l.boundingBox(); const x = bx.x + Math.min(bx.width / 2, 210), y = bx.y + Math.min(bx.height / 2, 36); await glide(x, y); await p.waitForTimeout(160); },
    click: async (sel) => { await T.hover(sel); await p.mouse.down(); await p.waitForTimeout(70); await p.mouse.up(); await p.waitForTimeout(250); },
    type: async (sel, text, delay = 40) => { await p.keyboard.type(text, { delay }); },
    // Go to an app screen (or a slide) mid-tutorial; the screencast keeps running.
    goto: async (to, wait = 2200) => { await p.goto(BASE + to, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(wait); await p.mouse.move(mouse.x, mouse.y); },
    at: async (n, wait = 0) => { await p.evaluate((n) => window.__at && window.__at(n), n); if (wait) await p.waitForTimeout(wait); },
    hoverIf: async (sel) => { if (await loc(sel).isVisible().catch(() => false)) await T.hover(sel); },
    clickIf: async (sel) => { if (await loc(sel).isVisible().catch(() => false)) await T.click(sel); },
    // Drag across the start of an element's text to select it (the pointer is drawn the whole way).
    select: async (sel, width = 260) => { await T.hover(sel); const bx = await loc(sel).boundingBox(); await glide(bx.x + 4, bx.y + 12); await p.mouse.down();
      const n = 22; for (let i = 1; i <= n; i++) { await p.mouse.move(bx.x + 4 + (width * i) / n, bx.y + 12); await p.waitForTimeout(16); } mouse = { x: bx.x + 4 + width, y: bx.y + 12 }; await p.mouse.up(); await p.waitForTimeout(300); },
    gone: async (sel, timeout = 15000) => { await loc(sel).waitFor({ state: 'detached', timeout }); },
    key: async (k) => { await p.keyboard.press(k); await p.waitForTimeout(350); },
    fill: async (sel, text) => { await T.reveal(sel, 'center', 380); const l = loc(sel); const bx = await l.boundingBox(); await glide(bx.x + 80, bx.y + 32); await l.fill(text); },
  };

  await p.waitForTimeout(700);
  const timeline = [];
  for (let i = 0; i < tut.steps.length; i++) {
    const start = now(); const { d } = durs[i];
    const cue = async (k) => { const j = path.join(AUD, String(i + 1).padStart(2, '0') + '.json'); if (!fs.existsSync(j) || i < Number(process.env.FAST_TO || 0)) return;
      const { parts, gap } = JSON.parse(fs.readFileSync(j, 'utf8')); const at = start + parts.slice(0, k).reduce((a, d) => a + d + gap, 0); if (at > now()) await p.waitForTimeout((at - now()) * 1000); };
    try { await tut.steps[i].act(T, cue); } catch (e) {
      // Keep what was on screen, and say which step and which control, then stop.
      await p.screenshot({ path: path.join(OUT, `failed-step-${i + 1}.png`) }).catch(() => {});
      console.error(`Step ${i + 1} failed ("${(tut.steps[i].say || 'silent step').slice(0, 60)}…"): ${String(e.message || e).split('\n').slice(0, 3).join(' ')}`);
      console.error(`Screen saved: ${path.join(OUT, `failed-step-${i + 1}.png`)}`); await b.close(); process.exit(1);
    }
    // FAST_TO=n (checking a tutorial's later steps): run the steps before n without holding them for their narration.
    const left = i < Number(process.env.FAST_TO || 0) ? 0 : start + d + (d ? 0.6 : 0) - now(); if (left > 0) await p.waitForTimeout(left * 1000); else if (d) await p.waitForTimeout(400);
    timeline.push({ i, start, dur: d, end: now(), say: tut.steps[i].say });
    console.log(`step ${i + 1}: ${start.toFixed(2)}s, narration ${d.toFixed(2)}s${durs[i].real ? '' : ' (estimated)'}, held ${(now() - start).toFixed(2)}s`);
  }
  await p.waitForTimeout(1200); const end = now();
  await cdp.send('Page.stopScreencast'); await p.waitForTimeout(300);
  fs.writeFileSync(path.join(OUT, 'timeline.json'), JSON.stringify({ end, timeline, frames: frames.map((f) => ({ file: path.basename(f.file), t: f.t })), estimated: durs.some((x) => !x.real) }, null, 1));

  // Title and end cards, rendered in the same browser.
  const card = async (file, eyebrow, title, sub) => {
    const cp = await (await b.newContext({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 })).newPage();
    await cp.setContent(`<body style="margin:0;height:810px;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at 50% 40%,#35604f 0%,#243f37 60%,#1b302a 100%);color:#fbf9f2;font-family:Manrope,Inter,system-ui,sans-serif">
      <div style="text-align:center;max-width:1180px"><div style="letter-spacing:.32em;text-transform:uppercase;font-size:17px;color:#d5e79a;font-weight:700">${eyebrow}</div>
      <div style="width:64px;height:3px;background:#d5e79a;margin:30px auto"></div>
      <div style="font-size:76px;font-weight:800;line-height:1.08">${title}</div>
      <div style="margin-top:28px;font-size:26px;color:#d9e4dd">${sub}</div></div></body>`);
    await cp.waitForTimeout(200); await cp.screenshot({ path: file, type: 'jpeg', quality: 95 }); await cp.close();
  };
  await card(path.join(OUT, 'card-start.jpg'), tut.title.eyebrow, tut.title.title, tut.title.sub);
  await card(path.join(OUT, 'card-end.jpg'), tut.end.eyebrow, tut.end.title, tut.end.sub);
  console.log(`${frames.length} frames, ${end.toFixed(1)}s`);
  await b.close();
})();
