// Claims checked against: teacher-scan.tsx (standards, upload or paste), teacher-assessments.tsx (review table, confirm, Standards report).
const { S, btn, tab, make } = require('./common.cjs');
module.exports = make('assessment', 2, 'Create an assessment', 'Standards first, then upload your test', '/scan', 'road-a', [
  S(['Step two: create an assessment.', 'Start with what you want it to measure.', 'Choose the grade, the subject and your standards.'], async (T, cue) => {
    await cue(1); await T.hover('text=What should this assessment measure?'); await cue(2); await T.hover('text=Grade or course'); }),
  S(['Tick each standard you are teaching, then continue.'], async (T) => {
    await T.click('[role=checkbox] >> nth=0'); await T.click('[role=checkbox] >> nth=1'); await T.click(btn('Continue to upload')); }),
  S(['Name your assessment.', 'Then upload the blank test as a file or a photo, or paste the questions in.', 'GradeLume reads the questions for you.'], async (T, cue) => {
    await T.click('input[placeholder*="Multiplication"]'); await T.type('', 'Multiplication check · Week 3', 40); await cue(1);
    await T.hover(btn('Choose files')); await T.wait(600); await T.hover(btn('Take a photo')); await T.wait(600); await T.hover(tab('Paste questions')); }),
  S(['Here is a finished one.', 'Every question shows its standard, its skill and its depth of knowledge.', 'Check the suggestions, and open any question to change it.'], async (T, cue) => {
    await T.goto('/assessments?id=math-demo'); await cue(1); await T.reveal('text=Check what each question measures', 'start'); await T.hover('th:has-text("Skill")'); await T.wait(700); await T.hover('th:has-text("Depth")'); await cue(2); await T.hover('tbody tr >> nth=1'); }),
  S(['Happy with them?', 'Confirm the clear matches in one click.'], async (T, cue) => { await T.hover(btn('clear matches')); await cue(1); await T.click(btn('clear matches')); }),
  S(['Open the Standards report to see which of your standards the test covers, and where to make it stronger.'], async (T) => {
    await T.reveal(tab('Standards report')); await T.click(tab('Standards report')); await T.wait(1200); await T.page.mouse.wheel(0, 350); }),
]);
