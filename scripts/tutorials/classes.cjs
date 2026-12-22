// Claims checked against: teacher-classes.tsx (Add class dialog), teacher-insights.tsx (Add students, Rename), teacher-app.tsx (switcher).
const { S, btn, make } = require('./common.cjs');
module.exports = make('classes', 1, 'Set up your classes', 'One class for each period or group', '/classes', 'open-b', [
  S(['Welcome to GradeLume!', 'Step one is setting up your classes, one for each period or group.'], async (T, cue) => { await cue(1); await T.hover('text=The Explorers >> nth=0'); }),
  S(['Press Add class.', 'Give it the name you already use, then pick the grade and your state’s standards.'], async (T, cue) => {
    await T.click(btn('Add class')); await cue(1); await T.click('[role=dialog] input'); await T.type('', 'Period 3 · Math', 60); await T.wait(300);
    await T.hover('[role=dialog] [role=combobox] >> nth=0'); await T.wait(600); await T.hover('[role=dialog] [role=combobox] >> nth=1'); }),
  S(['Choose your grading style now: percentage, or standards based on a zero to four scale.', 'It stays with the class for good.'], async (T, cue) => {
    await T.hover(btn('Percentage')); await T.wait(900); await T.hover(btn('Standards-Based')); await cue(1); await T.hover(btn('Create class')); }),
  S(['Next, open your class and press Add students.'], async (T) => { await T.key('Escape'); await T.click(btn('View roster')); await T.wait(900); await T.click(btn('Add students')); }),
  S(['Import a spreadsheet, upload or photograph a printed roster, or simply type the names.', 'You check every name before it is saved.'], async (T, cue) => {
    await T.hover(btn('Import a list')); await T.wait(700); await T.hover(btn('Upload a roster')); await T.wait(700); await T.hover(btn('Photograph a roster')); await T.wait(500);
    await T.click('[role=dialog] textarea'); await T.type('', 'Maya R.\nJordan T.\nPriya S.', 45); await cue(1); await T.hover(btn('Review these names')); }),
  S(['Spelled a name wrong?', 'Open that student and press Rename, and their work stays with them.'], async (T, cue) => {
    await T.key('Escape'); await cue(1); await T.click('text=Amelia R. >> nth=0'); await T.wait(900); await T.hoverIf(btn('Rename')); }),
  S(['Switch classes any time from the menu at the top of the screen.', 'Now your roster is ready for its first assessment!'], async (T) => {
    await T.hover('text=Classroom >> nth=0'); }),
]);
