// The slides of the sales film (story.cjs), served to the recording browser at /__film/<id> with the public
// site's own fonts and colors. Items with class "i" come in when the film calls window.show(k).
const fs = require('fs'); const path = require('path');
const { BASE } = require('./standin.cjs');
const PUB = path.join(__dirname, '../../public');

const photo = (img, h, items = '') => `<img class="bg" src="/__film/img/images/${img}"><div class="shade"></div><div class="over"><h1>${h}</h1>${items}</div>`;
const head = (eyebrow, h) => `<p class="eb a">${eyebrow}</p><h1 class="a">${h}</h1>`;
const cards = (list) => `<div class="row">${list.map(([b, t]) => `<div class="i card"><b>${b}</b><span>${t}</span></div>`).join('')}</div>`;
const dots = Array.from({ length: 240 }, (_, i) => `<u style="animation-delay:${(i * 9)}ms"></u>`).join('');

const SLIDES = {
  sunday: ['dark', photo('teacher-overwhelmed.png', 'Sunday night.', '<p class="i big">The papers are still on the table.</p><p class="i big lime">Who actually got it?</p>')],
  math: ['', `${head('One test, one class', '30 students × 8 questions')}<div class="i dots">${dots}</div><p class="i big"><b>240</b> answers to read. That’s just one class.</p>`],
  chores: ['dark', `${head('The weekend job', 'And all you get is a number.')}${cards([['Mark', 'every paper'], ['Total', 'every score'], ['Type', 'every grade']]).replace(/class="i card"/g, 'class="a card"')}<p class="i huge sm">72%</p>`],
  score: ['', `${head('What the score says', 'Question 4')}<p class="i huge">12 of 24</p><p class="i big">Reteach everyone? Or guess?</p>`],
  papers: ['green', `${head('What the papers say', 'The same wrong answer')}<div class="i same">${Array.from({ length: 12 }, () => '<s>182</s>').join('')}</div><p class="i big">One small group. One short lesson. <b class="lime">Everyone else moves on.</b></p>`],
  meet: ['dark', `<img class="logo a" src="/__film/img/brand/gradelume-logo.png"><h1 class="a">The stack goes in.<br>Monday’s lesson comes out.</h1><p class="i big">Photograph student work. See what to reteach, and who needs it.</p>`],
  who: ['', `<div class="split"><div>${head('Who it’s for', 'Classroom teachers')}<ul><li class="i">Your own tests and worksheets</li><li class="i">Math, reading and writing</li><li class="i">California K–8 standards built in</li><li class="i">Other states and high school looked up by AI. Check the codes</li></ul></div><img src="/__film/img/images/one-on-one.png"></div>`],
  group: ['', `<div class="split shot"><div>${head('Grade the answer, not the paper', 'Same answer, same group')}<p class="i big">Twelve students wrote 182.</p><p class="i big green-t">Decide once for all twelve.</p></div><div class="frame"><img class="pan" src="/__film/img/images/screens/q4.webp"></div></div>`],
  control: ['green', `${head('You’re in charge', 'It does the first pass.')}${cards([['Unclear?', 'It waits for you to read it'], ['Disagree?', 'Change any score, any time'], ['Your call', 'You make the final decision']])}`],
  writing: ['', `<div class="split"><div>${head('Writing', 'Scored with your rubric')}<p class="i big">A suggested score for every trait.</p><p class="i big green-t">Change any you disagree with.</p></div><img src="/__film/img/images/marking-work.png"></div>`],
  back: ['dark', photo('one-on-one.png', 'What changes', '<p class="i big">Less sorting. Less tallying. Less guessing.</p><p class="i big lime">More time with the students. More of your evening.</p>')],
  privacy: ['navy', `${head('Student privacy', 'Built to protect your students')}${cards([['Names optional', 'Initials or seat numbers work'], ['14 days', 'Then worksheet photos are deleted'], ['No training, no ads', 'Student work never trains AI']])}`],
  price: ['', `${head('Start free', 'No card needed')}<p class="i huge">36</p><p class="i big">credits every month, free</p><p class="i note">One credit is one page you scan or upload, or one new lesson plan.</p>`],
  start: ['dark', `<img class="logo a" src="/__film/img/brand/gradelume-logo.png"><h1 class="a">Try it with one class set.</h1><p class="i big">See what your students are really telling you.</p><p class="i pill">gradelume.com</p>`],
};

// The district film (districts.cjs).
const list = (items) => `<ul>${items.map((t) => `<li class="i">${t}</li>`).join('')}</ul>`;
const side = (eyebrow, h, items, pic, shot) => `<div class="split${shot ? ' shot' : ''}"><div>${head(eyebrow, h)}${list(items)}</div>${pic}</div>`;
const img = (p) => `<img src="/__film/img/images/${p}">`;
const card = (p) => `<div class="screen a"><img src="/__film/img/images/screens/${p}"></div>`;
Object.assign(SLIDES, {
  'd-weekly': ['dark', photo('district-small-group.webp', 'Every week.', '<p class="i big">Students show what they know, on paper.</p><p class="i big lime">How fast can anyone act on it?</p>')],
  'd-pew': ['', `${head('Teacher time', 'The workday runs out')}<p class="i huge">84%</p><p class="i big">of U.S. public K–12 teachers say there isn’t enough time in the workday for all of it.</p><p class="i note">Pew Research Center, 2024</p>`],
  'd-meet': ['dark', `<img class="logo a" src="/__film/img/brand/gradelume-logo.png"><h1 class="a">Help every teacher know<br>what to teach next.</h1><p class="i big">From the tests they already give to evidence, small groups and lessons.</p>`],
  'd-paper': ['green', `${head('Nothing new to roll out', 'Keep what already works')}${cards([['Your tests', 'The ones teachers already give'], ['Paper', 'No student accounts or devices'], ['Your curriculum', 'Nothing to replace']])}`],
  'd-language': ['', side('A shared language', 'Same standards, same meaning', ['California K–8 math and ELA, in the state’s own wording', 'Percentages, or standards-based 0 to 4', 'District standards can sit beside the state’s'], card('grid.webp'))],
  'd-test': ['', side('Before the test is given', 'Check the test itself', ['Which standards are missing or thin', 'How deep the questions really go', 'A suggestion for a weak question'], `<div class="pair">${card('coverage.webp')}${card('demand.webp')}</div>`)],
  'd-groups': ['', side('Intervention time', 'The right students in the group', ['Grouped by the gap they share', 'A lesson drafted for that skill', 'Exit ticket results count next time'], img('district-small-group.webp'))],
  'd-meeting': ['', side('Teams and families', 'Walk in with evidence', ['One student per report', 'Progress by standard, with dates', 'Print it, save it or export it'], card('report.webp'))],
  'd-levels': ['dark', `${head('Every level of a district', 'Who it helps')}${cards([['Classroom', 'Who needs what, and a lesson to start from'], ['School', 'Teams compare the same kind of evidence'], ['District office', 'Nothing to schedule, and no devices']]).replace(/class="i card"/g, 'class="i card"')}`],
  'd-privacy': ['navy', `${head('Student privacy', 'Built for a privacy officer to check')}${cards([['14 days', 'Then worksheet photos are deleted'], ['No training', 'Student work never trains AI'], ['No ads', 'Student data is never sold']])}<p class="i big">Grading never sends a class list to the AI, or a name as text.</p>`],
  'd-writing-agreements': ['', side('In writing', 'Agreements you can sign', ['SOPIPA compliance statement', 'California Student Data Privacy Agreement', 'AB 1584 provisions on request', 'Deletion on your direction'], img('district-hallway.webp'))],
  'd-teachers': ['green', `${head('Professional judgment', 'Teachers decide')}<p class="i big">AI takes the first pass.</p><p class="i big">The teacher confirms the answer key.</p><p class="i big lime">Every standard and score can be changed.</p>`],
  'd-pilot': ['', `${head('A first step', 'Start small')}${cards([['1. Sign', 'Privacy review comes first'], ['2. One team', 'A grade level or department'], ['3. One unit', 'Tests they planned to give'], ['4. Ask them', 'Time saved? Teaching changed?']])}`],
  'd-start': ['dark', photo('district-hallway.webp', 'Bring us your hardest question.', '<p class="i big">Talk to us about your district.</p><p class="i pill">gradelume.com</p>')],
});

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1440px;height:810px;overflow:hidden}
body{font-family:var(--font-figtree),Figtree,system-ui,sans-serif;background:#edf2ec;color:#0c2219;animation:fade .5s ease both}
main{position:relative;width:1440px;height:810px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:26px;padding:60px 90px}
body.dark{background:#04231a;color:#fff} body.green{background:#0b3a2a;color:#fff} body.navy{background:#0d2238;color:#fff}
h1{font-family:var(--font-newsreader),Newsreader,Georgia,serif;font-weight:500;font-size:74px;line-height:1.05;letter-spacing:-.02em;max-width:1200px}
.eb{font-weight:700;font-size:18px;letter-spacing:.28em;text-transform:uppercase;color:#4d7a1f}
.dark .eb,.green .eb,.navy .eb{color:#c3ec62}
.big{font-size:34px;line-height:1.3;max-width:1150px} .huge{font-family:var(--font-newsreader),Georgia,serif;font-size:210px;line-height:1;color:#0b3a2a}
.huge.sm{font-size:150px;margin-top:20px} .note{font-size:24px;color:#465a50} .lime{color:#c3ec62} .green-t{color:#35701f}
b.lime,.dark .huge,.green .huge{color:#c3ec62}
.a{animation:rise .7s cubic-bezier(.2,.7,.2,1) both}
.i{opacity:0;transform:translateY(22px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.7,.2,1)} .i.on{opacity:1;transform:none}
.row{display:flex;gap:26px;margin-top:20px}
.card{width:360px;padding:38px 30px;border-radius:22px;background:#fff;color:#0c2219;display:flex;flex-direction:column;gap:12px;box-shadow:0 18px 50px rgba(0,0,0,.18)}
.card b{font-family:var(--font-newsreader),Georgia,serif;font-weight:600;font-size:36px;line-height:1.1} .card span{font-size:22px;color:#465a50;line-height:1.35}
.card.a:nth-child(2){animation-delay:.5s} .card.a:nth-child(3){animation-delay:1s}
.dots{display:grid;grid-template-columns:repeat(30,24px);gap:10px;margin:10px 0}
.dots u{width:24px;height:30px;border-radius:4px;background:#fff;border:2px solid #9db3a6;opacity:0} .dots.on u{animation:pop .3s ease forwards}
.same{display:grid;grid-template-columns:repeat(6,150px);gap:20px}
.same s{text-decoration:none;font:600 46px/1 'Caveat',var(--font-newsreader),cursive;color:#1a2b4a;background:#fffdf6;border-radius:8px;padding:30px 0;box-shadow:0 10px 26px rgba(0,0,0,.3)}
.same s:nth-child(odd){transform:rotate(-2deg)} .same s:nth-child(3n){transform:rotate(2.5deg)}
.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;animation:kb 16s ease-out both}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(3,26,19,.94) 0%,rgba(3,26,19,.78) 45%,rgba(3,26,19,.15) 100%)}
.over{position:relative;align-self:flex-start;text-align:left;display:flex;flex-direction:column;gap:28px;max-width:760px;color:#fff;animation:rise .8s ease both}
.over h1{font-size:96px}
.split{display:grid;grid-template-columns:1fr 1.05fr;gap:70px;align-items:center;text-align:left;width:100%}
.split>div:first-child{display:flex;flex-direction:column;gap:26px}
.split>img{width:100%;height:560px;object-fit:cover;border-radius:24px;box-shadow:0 24px 60px rgba(0,0,0,.2);animation:kb 14s ease-out both}
ul{list-style:none;display:flex;flex-direction:column;gap:18px} li{font-size:29px;line-height:1.3;padding-left:42px;position:relative}
li::before{content:'';position:absolute;left:4px;top:8px;width:20px;height:11px;border-left:4px solid #4d7a1f;border-bottom:4px solid #4d7a1f;transform:rotate(-45deg)}
.frame{height:650px;overflow:hidden;border-radius:20px;background:#fff;box-shadow:0 24px 70px rgba(0,0,0,.22);border:1px solid #cfd9d1}
.pan{width:100%;display:block;animation:pan 11s 1.5s ease-in-out both}
.logo{width:340px;background:#fff;border-radius:18px;padding:16px 24px}
.pill{font-weight:700;font-size:30px;background:#c3ec62;color:#0a2a1d;border-radius:999px;padding:16px 40px;margin-top:10px}
@keyframes fade{from{opacity:0}} @keyframes rise{from{opacity:0;transform:translateY(24px)}} @keyframes pop{to{opacity:1}}
@keyframes kb{from{transform:scale(1)}to{transform:scale(1.09)}} @keyframes pan{to{transform:translateY(calc(-100% + 650px))}}
.screen{background:#fff;border-radius:18px;padding:12px;box-shadow:0 24px 60px rgba(0,0,0,.2);border:1px solid #cfd9d1} .screen img{width:100%;display:block;max-height:540px;object-fit:contain}
.pair{display:flex;flex-direction:column;gap:18px} .pair .screen img{max-height:270px}
.row .card{width:300px;flex:1} .row{width:100%;justify-content:center;max-width:1260px}
.over .pill{align-self:flex-start} .over h1{max-width:760px}
#tut-cursor{display:none!important}`;

// The site's stylesheets and font variables, taken from its own home page.
async function setup(ctx) {
  const home = await (await fetch(BASE + '/')).text();
  const sheets = [...home.matchAll(/href="(\/_next\/static\/[^"]+\.css[^"]*)"/g)].map((m) => `<link rel="stylesheet" href="${m[1]}">`);
  const vars = (home.match(/class="tbf mk ([^"]*)"/) || [, ''])[1];
  if (!sheets.length || !vars) throw new Error('Could not read the site’s styles from ' + BASE);
  await ctx.route('**/__film/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace('/__film/', '');
    if (p.startsWith('img/')) {
      const f = path.join(PUB, p.slice(4)); const type = f.endsWith('.webp') ? 'image/webp' : 'image/png';
      return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(f) });
    }
    const [tone, body] = SLIDES[p];
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html class="${vars}"><head><meta charset="utf-8">${sheets.join('')}<style>${CSS}</style></head><body class="${tone}"><main>${body}</main>
<script>window.show=(k)=>{const e=document.querySelectorAll('.i')[k];if(e)e.classList.add('on')}</script></body></html>` });
  });
}
module.exports = { setup, SLIDES };
