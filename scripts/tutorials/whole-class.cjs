// Claims checked against: teacher-insights.tsx (roster tabs, student page, Building evidence), lib/mastery-levels.ts (cut-offs).
const { S, btn, make } = require('./common.cjs');
module.exports = make('whole-class', 5, 'See the whole class', 'Every confirmed answer becomes evidence', '/classes', 'link-b', [
  S(['Step five: see the whole class.', 'Every answer you confirm becomes evidence that builds from test to test.'], async (T, cue) => { await cue(1); await T.click(btn('View roster')); }),
  S(['Each card shows a student’s skills at a glance, and what to work on next.'], async (T) => { await T.hover('text=Jack A. >> nth=0'); await T.wait(900); await T.hover('text=Next: >> nth=0'); }),
  S(['Choose Mastery levels to see four groups: Beginning, Approaching, Proficient and Exceeding.'], async (T) => { await T.click('text="Mastery levels"'); await T.wait(1500); await T.page.mouse.wheel(0, 500); await T.wait(1500); await T.page.mouse.wheel(0, -500); }),
  S(['Choose Shared skill gaps to see who needs the same standard, ready for a small group or the whole class.'], async (T) => { await T.click('text="Shared skill gaps"'); await T.wait(1200); await T.hover('text=Multi-step word problems >> nth=0'); }),
  S(['Open any student to see mastery by standard and progress over time.', 'A level is named once there are three observations.'], async (T, cue) => {
    await T.click('text="Students" >> nth=-1'); await T.click('text=Amelia R. >> nth=0'); await T.wait(1200); await T.page.mouse.wheel(0, 450); await cue(1); await T.wait(600); await T.page.mouse.wheel(0, 450); }),
]);
