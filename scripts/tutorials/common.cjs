// Parker's delivery and the step shape, as approved for MinistryOS (handoff, 22 Dec 2026).
const NORMAL = [{ emotion: 'happy', speed: 1.07 }, { emotion: 'confident', speed: 1.05 }];
const S = (parts, act) => ({ parts, partVoice: NORMAL, say: parts.join(' '), caps: parts, act: act || (async () => {}) });
const btn = (name) => `button:has-text("${name}")`;
const tab = (name) => `[role=tab]:has-text("${name}")`;
const make = (name, n, title, sub, path, bed, steps) => ({
  name, path, steps, lines: steps.map((s, i) => ({ id: String(i + 1), parts: s.parts, partVoice: s.partVoice })),
  title: { eyebrow: n ? `How to use GradeLume · Step ${n} of 6` : 'How to use GradeLume', title, sub },
  end: { eyebrow: 'GradeLume', title: n === 6 ? 'That’s the whole loop' : 'Ready when you are', sub: 'gradelume.com' },
  SECTIONS: [[0, 'all']], beds: { all: bed }, outro: 4.5,
});
module.exports = { S, btn, tab, make };
