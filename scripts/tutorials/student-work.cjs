// Claims checked against: teacher-class-scan.tsx (Scan, Next student, Finished, Match names, More options), teacher-review.tsx (Grade by question, confirm matches).
const { S, btn, tab, make } = require('./common.cjs');
module.exports = make('student-work', 4, 'Add student work', 'Scan the class, match names, grade by question', '/assessments?id=ela-demo', 'demo-a', [
  S(['Step four: student work.', 'Open the Student work tab, and follow three simple moves: scan, match names, and grade.'], async (T, cue) => {
    await T.click(tab('3. Student work')); await T.reveal(tab('3. Student work'), 'start'); await cue(1); await T.hover('text=Match names'); }),
  S(['Press Scan student work and photograph each page with your phone.', 'Tap Next student between students, and Finished when the class is done.'], async (T, cue) => {
    await T.hover('button.ui-button:has-text("Scan student work"), button:has-text("Scan student work")'); await cue(1); await T.hover('text=Take a photo of each page'); }),
  S(['Already have photos or a scanned stack?', 'Open More options to choose files or import them.'], async (T, cue) => {
    await cue(1); await T.click('text=More options'); await T.hover(btn('Choose files')); await T.wait(900); await T.hover(btn('Import from Photos')); }),
  S(['GradeLume reads the name on each paper.', 'You check the matches before anything is graded.'], async (T) => { await T.hover('text=Match names'); }),
  S(['Then grade by question.', 'Students who reached the same answer are grouped together, so you decide each group once.'], async (T, cue) => {
    await T.reveal('h2:has-text("Grade by question"), h3:has-text("Grade by question")', 'start'); await cue(1); await T.page.mouse.wheel(0, 350); await T.wait(1500); await T.page.mouse.wheel(0, 350); }),
  S(['Answers are suggestions until you confirm them.', 'Missing or unclear answers wait for your eyes, and you always have the last word.'], async (T, cue) => {
    await T.page.mouse.wheel(0, -350); await cue(1); await T.hoverIf(btn('Look again')); }),
  S(['Finally, open Student Reports, pick a student, and print their report.'], async (T) => { await T.click('a:has-text("Student Reports")'); await T.wait(900); await T.click('[role=combobox] >> nth=-1'); await T.wait(500); await T.click('[role=option]:has-text("Amelia")'); }),
]);
