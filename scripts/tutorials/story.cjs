// The home page's sales film (about three and a half minutes): node voice-parts.cjs story, record.cjs, build.cjs,
// web.cjs story story. Slides (story-slides.cjs) alternate with the real app on the sample class.
// Claims checked against the public pages and the app. No time-saved figure, accuracy figure or quote, and
// nothing about why a student missed a question (docs/system-map.md, "Public pages").
const { S, btn, tab } = require('./common.cjs');
const slides = require('./story-slides.cjs');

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

const steps = [
  // 1. What teachers deal with
  slide(['It’s Sunday night.', 'The papers are still on the table.', 'You already taught the lesson. Now you have to find out who actually got it.'], 'sunday', [1, 2]),
  slide(['Think about one test.', 'Thirty students, eight questions each.', 'That’s two hundred and forty answers to read, and that’s just one class.'], 'math', [1, 2]),
  slide(['So you mark them, you total them, you type in the grades.', 'And after all of that, what you have is a number.'], 'chores', [1]),
  // 2. Why it matters
  slide(['But a score doesn’t tell you what to teach tomorrow.', 'Twelve out of twenty-four missed question four.', 'Do you reteach the whole class? Or guess?'], 'score', [1, 2]),
  slide(['The papers know more than the score does.', 'Say all twelve wrote the very same wrong answer.', 'Now you have one small group and one short lesson, and everyone else can move on!'], 'papers', [1, 2]),
  // 3. What it is and who it's for
  slide(['That’s why we built GradeLume.', 'You photograph the student work, and it shows you what to reteach, and who needs it.'], 'meet', [1]),
  slide(['It’s made for classroom teachers.', 'Math, reading and writing.', 'California standards from kindergarten through eighth grade are built in.', 'For other states and high school, AI looks them up, and you check the codes.'], 'who', [0, 1, 2, 3]),
  // 4. How it works, on the real screens
  S(['Here’s how it works.', 'First, pick the standards you’re teaching.', 'Now your test measures exactly what you meant it to.'], async (T, cue) => {
    await open(T, '/scan'); await label(T, 'Step 1', 'Choose your standards'); await cue(1); await zoom(T, '[role=checkbox] >> nth=0', 1.18); await T.wait(900);
    await unzoom(T); await T.click('[role=checkbox] >> nth=0'); await T.click('[role=checkbox] >> nth=1'); }),
  S(['Then upload your test, or snap a photo of it.', 'You don’t have to type a single question.'], async (T, cue) => {
    await T.click(btn('Continue to upload')); await label(T, 'Step 2', 'Add your own test'); await T.hover(btn('Choose files')); await cue(1); await T.hover(btn('Take a photo')); }),
  S(['Each question gets matched to a standard, with its depth of knowledge.', 'You confirm every match, or change it.'], async (T, cue) => {
    await open(T, '/assessments?id=math-demo'); await T.reveal('text=Check what each question measures', 'start'); await label(T, 'Step 2', 'Every question, matched');
    await zoom(T, 'tbody tr >> nth=2', 1.2); await cue(1); await T.hover('tbody tr >> nth=2'); await T.wait(600); await unzoom(T); await T.hover(btn('Looks good')); }),
  S(['Next, your answer key.', 'Nothing gets graded until you say it’s right.'], async (T, cue) => {
    await T.click(tab('2. Answer key')); await label(T, 'Step 3', 'Your key is the standard'); await cue(1); await zoom(T, 'textarea:visible >> nth=0', 1.3); await T.hover('textarea:visible >> nth=0'); }),
  S(['Now grab the whole stack.', 'Hold your phone over each page, and the camera takes the shot when it’s steady.', 'Pages are matched to your students by the name on the paper, and if a name isn’t clear, it asks you.'], async (T, cue) => {
    await open(T, '/assessments?id=ela-demo&tab=responses'); await T.reveal(tab('3. Student work'), 'start'); await label(T, 'Step 4', 'Scan the whole class');
    await cue(1); await zoom(T, 'button:has-text("Scan student work")', 1.3); await T.hover(btn('Scan student work')); await cue(2); await unzoom(T); await T.hover('text=Match names'); }),
  S(['Then comes the part teachers love.', 'Students who gave the same answer are grouped together.', 'You decide once, and it counts for every student in the group.'], async (T, cue) => {
    await T.goto('/__film/group', 350); await cue(1); await T.page.evaluate(() => window.show(0)); await cue(2); await T.page.evaluate(() => window.show(1)); }),
  slide(['A faint or unusual answer waits for you to read it.', 'And you can change any score, for one student or a whole group, at any time.', 'It does the first pass. You make the call.'], 'control', [0, 1, 2]),
  // 5. What you get back
  S(['Now look what you get back.', 'Your whole class, on one screen, by standard and by depth of knowledge.', 'Red means reteach. Blue means they’re ready for more.'], async (T, cue) => {
    await open(T, '/lessons'); await label(T, 'Your results', 'The whole class in one picture'); await cue(1); await zoom(T, 'text=Class super grid', 1.12); await T.wait(800); await unzoom(T);
    await cue(2); await T.hover('text=Reteach Recommended >> nth=0'); await zoom(T, 'text=Reteach Recommended >> nth=0', 1.45); }),
  S(['See exactly which students share a gap.', 'You’ve got your small group before the next bell rings.'], async (T, cue) => {
    await open(T, '/students'); await T.click('text="Shared skill gaps"'); await label(T, 'Your groups', 'Who needs the same skill'); await zoom(T, 'text=Multi-step word problems >> nth=0', 1.2); await cue(1); await T.hover('text=Multi-step word problems >> nth=0'); }),
  S(['Then tap, and get the lesson.', 'It has an objective, timed phases, practice and an exit ticket, on the exact standard they missed.', 'You get visual, hands-on and auditory versions, and you can edit every line.'], async (T, cue) => {
    await open(T, '/lessons'); await T.reveal(btn('Reteach a Standard')); await T.click(btn('Reteach a Standard')); await label(T, 'Your next lesson', 'Ready to teach, yours to edit'); await cue(1);
    await T.reveal(btn('Save to lesson plans')); await T.wait(900); await cue(2); await T.page.mouse.wheel(0, -500); await T.wait(900); await T.page.mouse.wheel(0, 350); }),
  S(['And every student has their own report, ready to print for a conference or a parent night.'], async (T) => {
    await open(T, '/reports'); await label(T, 'For families', 'A report for every student'); await T.click('[role=combobox] >> nth=-1'); await T.click('[role=option]:has-text("Sofia")'); await T.wait(500); await zoom(T, 'text=Student super grid >> nth=-1', 1.12); }),
  slide(['Writing too!', 'Add your own rubric, and you get a suggested score for every trait.', 'Disagree with one? Change it.'], 'writing', [1, 2]),
  // 6. What it gives you, privacy, price
  slide(['So think about what changes.', 'Less sorting, less tallying, less guessing.', 'More time teaching the kids who need you, and more of your evening back.'], 'back', [1, 2]),
  slide(['And your students are protected.', 'Names are optional, so initials or a seat number work fine.', 'Worksheet photos are deleted automatically after fourteen days.', 'Student work is never used to train AI, and there are no ads.'], 'privacy', [1, 2, 3]),
  slide(['Start free.', 'You get thirty-six credits every month, with no card.', 'One credit is one page you scan or upload, or one new lesson plan.'], 'price', [0, 1, 2]),
  slide(['Try it with one class set.', 'See what your students are really telling you.', 'GradeLume. The stack goes in, and Monday’s lesson comes out!'], 'start', [1, 2]),
];

module.exports = {
  name: 'story', path: '/__film/sunday', steps,
  lines: steps.map((s, i) => ({ id: String(i + 1), parts: s.parts, partVoice: s.partVoice })),
  title: { eyebrow: 'GradeLume', title: 'The stack goes in.<br>Monday’s lesson comes out.', sub: 'What GradeLume is, who it’s for and how it works' },
  end: { eyebrow: 'GradeLume', title: 'Grade a class set free', sub: 'gradelume.com' },
  setup: slides.setup,
  SECTIONS: [[0, 'problem'], [5, 'meet'], [7, 'work'], [14, 'payoff'], [19, 'close']],
  beds: { problem: 'road-a', meet: 'built-b', work: 'demo-b', payoff: 'link-b', close: 'close-b' },
  outro: 5,
};
