// The public overview on the home page. Claims checked against: the landing page's own wording,
// teacher-class-scan.tsx (camera, names), teacher-review.tsx (grouping, confirm), teacher-insights.tsx (gaps),
// teacher-planning.tsx (lesson), public.plans (36 free credits, one a page). "AI" is fine in public videos.
const { S, btn, tab, make } = require('./common.cjs');
const tut = make('overview', 0, 'See how it works', 'From a stack of papers to the next lesson', '/scan', 'open-b', [
  S(['Meet GradeLume!', 'Photograph student work, and see exactly what to reteach.', 'Start by choosing the standards you are teaching.'], async (T, cue) => {
    await cue(2); await T.click('[role=checkbox] >> nth=0'); await T.click('[role=checkbox] >> nth=1'); }),
  S(['Upload your test.', 'Each question is matched to a standard, and you check every match.'], async (T, cue) => {
    await T.click(btn('Continue to upload')); await T.hover(btn('Choose files')); await cue(1); await T.goto('/assessments?id=math-demo', 1200); await T.reveal('text=Check what each question measures', 'start'); await T.hover('tbody tr >> nth=1'); }),
  S(['Then scan the whole class with your phone.', 'AI reads the names and the answers for you to check.'], async (T, cue) => {
    await T.goto('/assessments?id=ela-demo&tab=responses', 1200); await T.reveal(tab('3. Student work'), 'start'); await T.hover(btn('Scan student work')); await cue(1); await T.hover('text=Match names'); }),
  S(['Matching answers are grouped together, so you decide each group once.'], async (T) => {
    await T.reveal('h2:has-text("Grade by question"), h3:has-text("Grade by question")', 'start'); await T.wait(800); await T.page.mouse.wheel(0, 300); }),
  S(['Right away, you see who needs the same skill.'], async (T) => {
    await T.goto('/students', 1000); await T.click('text="Shared skill gaps"'); await T.hover('text=Multi-step word problems >> nth=0'); }),
  S(['Turn that gap into a reteach lesson, and save it for tomorrow.'], async (T) => {
    await T.goto('/lessons', 1000); await T.reveal(btn('Reteach a Standard')); await T.click(btn('Reteach a Standard')); await T.wait(500); await T.reveal(btn('Save to lesson plans')); await T.hover(btn('Save to lesson plans')); }),
  S(['Get your evenings back!', 'Start free today, with thirty-six pages every month, and no card.'], async (T) => {
    await T.goto('/reports', 900); await T.click('[role=combobox] >> nth=-1'); await T.click('[role=option]:has-text("Sofia")'); }),
]);
tut.title = { eyebrow: 'GradeLume', title: 'See how it works', sub: 'From a stack of papers to the next lesson' };
tut.end = { eyebrow: 'GradeLume', title: 'Start free', sub: 'gradelume.com' };
tut.SECTIONS = [[0, 'open'], [2, 'work'], [5, 'close']];
tut.beds = { open: 'open-b', work: 'road-a', close: 'built-b' };
module.exports = tut;
