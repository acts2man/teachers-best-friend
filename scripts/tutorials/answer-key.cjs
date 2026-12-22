// Claims checked against: teacher-answer-key.tsx (upload, photograph, paste, edit, confirm), README (grading only after confirm).
const { S, btn, tab, make } = require('./common.cjs');
module.exports = make('answer-key', 3, 'Confirm the answer key', 'Grading starts only after you say so', '/assessments?id=math-demo', 'road-b', [
  S(['Step three: your answer key.', 'Open your assessment and choose the Answer key tab.'], async (T, cue) => {
    await cue(1); await T.click(tab('2. Answer key')); await T.reveal(tab('2. Answer key'), 'start'); }),
  S(['Upload your key, or photograph it, and the answers fill in by number.'], async (T) => { await T.hover(btn('Upload answer key')); await T.wait(1200); await T.hover(btn('Photograph key')); }),
  S(['Rather type?', 'Paste a numbered key, or edit any answer right where it is.', 'Math symbols are one tap away.'], async (T, cue) => {
    await T.hover('text=Paste a numbered answer key'); await cue(1); await T.click('textarea:visible >> nth=0'); await cue(2); await T.hover(btn('π')); }),
  S(['Read down the list once.', 'Your key is what every student answer is compared against.'], async (T) => { await T.page.mouse.wheel(0, 500); await T.wait(1500); await T.page.mouse.wheel(0, 700); }),
  S(['When every answer looks right, press Confirm answer key.', 'Now you are ready for student work!'], async (T) => { await T.click(btn('Confirm answer key')); }),
]);
// Step 2 is done by now: every standard reviewed, so Confirm answer key can be pressed.
module.exports.tweak = (w) => w.assessments.find((a) => a.id === 'math-demo').questions.forEach((q) => { q.verified = true; });
