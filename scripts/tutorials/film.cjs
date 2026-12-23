// Shared by the two films (story.cjs, districts.cjs): slides, labels over the app, push-ins and clean page changes.
const { S } = require('./common.cjs');

// A slide, then its items come in on the sentences named (item k with sentence at[k]).
const slide = (parts, id, at = []) => S(parts, async (T, cue) => {
  await T.goto('/__film/' + id, 350);
  for (let k = 0; k < at.length; k++) { await cue(at[k]); await T.page.evaluate((k) => window.show(k), k); }
});
// A label over the app, and a slow push in on part of the screen.
const label = (T, step, text) => T.page.evaluate(([step, text]) => {
  document.getElementById('film-label')?.remove();
  const d = document.createElement('div'); d.id = 'film-label';
  d.innerHTML = `<b>${step}</b><span>${text}</span>`;
  d.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translate(-50%,16px);opacity:0;transition:all .5s ease;z-index:2147483000;display:flex;gap:14px;align-items:center;white-space:nowrap;background:#04231a;color:#fff;border-radius:999px;padding:10px 26px 10px 10px;font:600 20px/1.2 Figtree,Manrope,system-ui,sans-serif;box-shadow:0 12px 36px rgba(0,0,0,.3)';
  d.firstChild.style.cssText = 'background:#c3ec62;color:#0a2a1d;border-radius:999px;padding:8px 16px;font-size:15px;letter-spacing:.06em;text-transform:uppercase';
  document.documentElement.appendChild(d);
  requestAnimationFrame(() => requestAnimationFrame(() => { d.style.opacity = '1'; d.style.transform = 'translate(-50%,0)'; }));
}, [step, text]);
const zoom = (T, sel, scale = 1.25) => T.page.locator(sel).first().evaluate((el, scale) => {
  const b = document.body, r = el.getBoundingClientRect(), br = b.getBoundingClientRect(), z = parseFloat(document.documentElement.style.zoom) || 1;
  b.style.transformOrigin = `${(r.left + r.width / 2 - br.left) / z}px ${(r.top + r.height / 2 - br.top) / z}px`;
  b.style.transition = 'transform 1.4s cubic-bezier(.4,0,.2,1)'; b.style.transform = `scale(${scale})`;
}, scale);
const unzoom = async (T) => { await T.page.evaluate(() => { document.body.style.transform = 'none'; }); await T.wait(900); };

// An app screen, shown only once it has finished loading.
const open = (T, to) => T.cut(async () => {
  await T.goto(to, 500); await T.page.getByText('Opening your classroom').waitFor({ state: 'hidden', timeout: 15000 }); await T.wait(700);
});

module.exports = { slide, label, zoom, unzoom, open };
