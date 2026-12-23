// The district film, in the hero of /for-districts: voice-parts, record, build, then web.cjs districts districts.
// Every claim is one the districts page makes (and docs/system-map.md, "Public pages", allows): no district
// dashboard (there is none), no accuracy or time-saved figure, no quote. The one statistic is the page's own
// (Pew Research Center, 2024).
const { S, btn, tab } = require('./common.cjs');
const slides = require('./story-slides.cjs');
const { slide, label, zoom, unzoom, open } = require('./film.cjs');

const steps = [
  slide(['Every week, students in your district show you what they know.', 'Most of it is on paper.', 'The question is how quickly anyone can act on it.'], 'd-weekly', [1, 2]),
  slide(['Teachers are already stretched.', 'In a Pew Research Center survey, eighty-four percent of public school teachers said the workday isn’t long enough to get it all done.', 'Grading is a big part of that pile.'], 'd-pew', [1, 1, 1]),
  slide(['GradeLume helps every teacher know what to teach next.', 'It turns the tests they already give into standards evidence, small groups and ready-to-teach lessons, while there’s still time to change the unit.'], 'd-meet', [1]),
  slide(['And it asks very little of your schools.', 'Teachers keep their own tests and their own curriculum.', 'Students work on paper, with no accounts and no devices.'], 'd-paper', [1, 2, 2]),
  S(['Here’s what that looks like.', 'A teacher chooses the standards, adds the test, and confirms the answer key.', 'Nothing is graded until they say the key is right.'], async (T, cue) => {
    await open(T, '/scan'); await label(T, 'Set up', 'Standards first'); await cue(1); await T.click('[role=checkbox] >> nth=0'); await T.click('[role=checkbox] >> nth=1');
    await open(T, '/assessments?id=math-demo'); await T.click(tab('2. Answer key')); await label(T, 'Set up', 'The teacher’s key is the standard'); await cue(2); await zoom(T, 'textarea:visible >> nth=0', 1.3); }),
  S(['Then they photograph the class set with a phone.', 'Pages are matched to students by name, and students who gave the same answer are grouped together.', 'One decision covers the whole group.'], async (T, cue) => {
    await open(T, '/assessments?id=ela-demo&tab=responses'); await T.reveal(tab('3. Student work'), 'start'); await label(T, 'Grade', 'Scan the whole class'); await T.hover(btn('Scan student work'));
    await cue(1); await T.hover('text=Match names'); await T.wait(900); await T.goto('/__film/group', 350); await T.page.evaluate(() => window.show(0)); await cue(2); await T.page.evaluate(() => window.show(1)); }),
  S(['Right away, the teacher sees the whole class by standard, and by depth of knowledge.', 'Red means reteach. Blue means ready for more.'], async (T, cue) => {
    await open(T, '/lessons'); await label(T, 'See it', 'Every confirmed answer, in one picture'); await zoom(T, 'text=Class super grid', 1.12); await cue(1); await unzoom(T); await T.hover('text=Reteach Recommended >> nth=0'); await zoom(T, 'text=Reteach Recommended >> nth=0', 1.45); }),
  slide(['That gives teachers a shared language.', 'California standards from kindergarten to grade eight are built in, in the state’s own wording.', 'You can report in percentages, or standards-based scores, and teachers can add district standards too.'], 'd-language', [1, 2, 2]),
  slide(['It can also check a test before students take it.', 'Which standards are missing or thin?', 'Do the questions go beyond recall?', 'And when a question is weakly matched, it suggests a stronger one.'], 'd-test', [1, 2, 3]),
  S(['Intervention time is precious, so the group matters.', 'GradeLume lists the students who share a gap on the same skill.'], async (T, cue) => {
    await open(T, '/students'); await T.click('text="Shared skill gaps"'); await label(T, 'Act', 'Groups by need'); await cue(1); await zoom(T, 'text=Multi-step word problems >> nth=0', 1.22); await T.hover('text=Multi-step word problems >> nth=0'); }),
  S(['Then it drafts the lesson, with an objective, timed phases, practice and an exit ticket.', 'There are visual, hands-on and auditory versions, and the teacher can edit every line.'], async (T, cue) => {
    await open(T, '/lessons'); await T.reveal(btn('Reteach a Standard')); await T.click(btn('Reteach a Standard')); await label(T, 'Act', 'A lesson for the gap'); await T.wait(600); await T.reveal(btn('Save to lesson plans')); await cue(1); await T.page.mouse.wheel(0, -500); await T.wait(900); await T.page.mouse.wheel(0, 350); }),
  slide(['For a family conference, a team meeting or an I E P team, a teacher can print one student’s progress by standard.', 'It’s one input among many, with no classmate’s name or score on the page.'], 'd-meeting', [0, 0, 1]),
  slide(['Writing counts too.', 'With the teacher’s own rubric, every trait gets a suggested score, and the teacher can change any of them.'], 'writing', [1, 1]),
  slide(['So the benefit reaches every level.', 'In the classroom, less time sorting papers and a lesson to start from.', 'In the school, teams that compare the same kind of evidence.', 'At the district office, nothing new to schedule and no devices to hand out.'], 'd-levels', [1, 2, 3]),
  slide(['Through it all, teachers stay in charge.', 'AI takes the first pass.', 'The teacher confirms the key, and can change any standard or score.'], 'd-teachers', [1, 2, 2]),
  slide(['Now, student privacy.', 'Worksheet photos are deleted automatically after fourteen days.', 'Student work is never used to train AI, there are no ads, and student data is never sold.', 'Names are optional, and grading never sends a class list to the AI.'], 'd-privacy', [1, 2, 2, 3]),
  slide(['And we’ll put it in writing.', 'A SOPIPA compliance statement, the California Student Data Privacy Agreement, and A B fifteen eighty-four provisions.', 'Any school can direct us to delete student data.'], 'd-writing-agreements', [1, 1, 1, 2]),
  slide(['You don’t have to decide for the whole district at once.', 'Sign the agreement first.', 'Pick one team, and have them use it for one unit.', 'Then ask them: did it save time, and did it change what you taught?'], 'd-pilot', [1, 2, 2, 3]),
  slide(['Bring us your hardest question.', 'Talk to us about your district, and let’s help every teacher know what to teach next!'], 'd-start', [1, 1]),
];

module.exports = {
  name: 'districts', path: '/__film/d-weekly', steps,
  lines: steps.map((s, i) => ({ id: String(i + 1), parts: s.parts, partVoice: s.partVoice })),
  title: { eyebrow: 'GradeLume for districts', title: 'Help every teacher know<br>what to teach next.', sub: 'What it does, who it helps and how it protects students' },
  end: { eyebrow: 'GradeLume', title: 'Talk to us about your district', sub: 'gradelume.com' },
  setup: slides.setup,
  SECTIONS: [[0, 'problem'], [2, 'meet'], [4, 'work'], [12, 'levels'], [15, 'privacy'], [17, 'close']],
  beds: { problem: 'built-a', meet: 'open-b', work: 'road-a', levels: 'demo-b', privacy: 'link-b', close: 'close-a' },
  outro: 5,
};
