// Claims checked against: teacher-planning.tsx (super grid, Reteach a Standard, approaches, Generate, Save, exit ticket Record results).
const { S, btn, tab, make } = require('./common.cjs');
module.exports = make('reteach', 6, 'Plan the reteach lesson', 'Turn the gap you found into tomorrow’s lesson', '/lessons', 'built-a', [
  S(['Step six: plan your reteach lesson.', 'The class super grid shows each standard cluster, and how deep the questions went.'], async (T, cue) => { await cue(1); await T.hover('text=Reteach Recommended >> nth=0'); }),
  S(['Press Reteach a Standard, and it starts on your weakest one.', 'You can change it any time.'], async (T) => { await T.reveal(btn('Reteach a Standard')); await T.click(btn('Reteach a Standard')); }),
  S(['Pick how you want to teach it: visual, hands-on, or auditory.'], async (T) => {
    await T.reveal(tab('Visual')); await T.click(tab('Hands-on')); await T.wait(700); await T.click(tab('Auditory')); await T.wait(700); await T.click(tab('Visual')); }),
  S(['Press Generate an AI lesson plan for a complete plan built around that approach, with practice tasks and an exit ticket.'], async (T) => { await T.reveal(btn('Generate an AI lesson plan')); await T.hover(btn('Generate an AI lesson plan')); }),
  S(['Edit anything you like, then save it to your lesson plans.'], async (T) => { await T.reveal(btn('Save to lesson plans')); await T.click(btn('Save to lesson plans')); }),
  S(['After you teach it, press Record exit check on the saved plan, and mastery updates for your students.', 'Teach, check, and watch them grow!'], async (T) => {
    await T.hover(btn('Record exit check')); await T.wait(2200); await T.click(btn('Record exit check')); await T.wait(1200); }),
]);
