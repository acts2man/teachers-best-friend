// A signed-in GradeLume with the fictional sample class. Every /api call is
// answered here: no real students, no database, no AI spend.
// Needs: scripts/browser-check/make-fixture.mjs run once, and `next start -p 3180`.
const fs = require('fs'); const path = require('path'); const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:3180';
const fixture = () => JSON.parse(fs.readFileSync(path.join(__dirname, '../browser-check/out/fixture.json'), 'utf8'));
// tweak: a tutorial's own change to the sample data before it starts.
async function context(browser, opts, tweak) {
  const ctx = await browser.newContext(opts);
  let workspace = fixture(), revision = 1;
  if (tweak) tweak(workspace);
  const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await ctx.route('**/api/**', (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/api/workspace') {
      if (route.request().method() === 'GET') return route.fulfill(json({ workspace, revision, aiReady: true, authProvider: 'supabase', impersonating: null }));
      workspace = route.request().postDataJSON().workspace; return route.fulfill(json({ revision: ++revision }));
    }
    if (p === '/api/quota') return route.fulfill(json({ plan_id: 'starter', quota: 150, used: 20, remaining: 130, can_scan: true }));
    if (p === '/api/scans/session') return route.fulfill(json({ state: null, revision: 0 }));
    return route.fulfill(json({}));
  });
  return ctx;
}
async function page(ctx, to) { const p = await ctx.newPage(); await p.goto(BASE + to, { waitUntil: 'networkidle' }); return p; }
module.exports = { chromium, context, page, BASE };
