// RULE (Ricky Munoz, Slack 1 Dec 2026): a mastery level ALWAYS maps to the same
// colour, everywhere it is shown or decided:
//   Beginning = red, Approaching = yellow, Proficient = BLUE, Exceeding = GREEN.
// This test fails if any level-colour mapping -- the table, a CSS `level-*`
// rule, or a rendered grid legend -- ever puts Proficient on green or Exceeding
// on blue (or Beginning off red / Approaching off yellow).
//
// It may pass on an unchanged tree: the code already follows the rule. It exists
// so a future edit that swaps blue and green (the thing Ricky saw) cannot land
// unnoticed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bundle } from "./lib/bundle.mjs";

const { MASTERY_LEVELS } = bundle("lib/mastery-levels.ts");
const TONE = { Beginning: "red", Approaching: "yellow", Proficient: "blue", Exceeding: "green" };

// Which hue a hex belongs to. Yellow = red and green both well above blue and
// close to each other (covers pale #fff5cc and dark amber #7a5a00 alike); then
// whichever single channel dominates is that hue. Near-neutral greys return
// null and are skipped.
function hueOf(hex) {
  const m = hex.replace("#", "").match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return null;
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 8) return null;
  if (b === min && r - b > 12 && g - b > 12 && Math.abs(r - g) <= max * 0.4) return "yellow";
  if (r === max && r - Math.max(g, b) > 8) return "red";
  if (g === max && g - Math.max(r, b) > 6) return "green";
  if (b === max && b - Math.max(r, g) > 6) return "blue";
  return null;
}
const HUE = { red: "red", yellow: "yellow", blue: "blue", green: "green" };

test("the mastery table maps each level to its required tone", () => {
  for (const l of MASTERY_LEVELS) {
    assert.equal(l.tone, TONE[l.level], `${l.level} must be ${TONE[l.level]}, not ${l.tone}`);
  }
});

test("every CSS `level-blue` rule is actually blue and every `level-green` rule is actually green", () => {
  const css = readFileSync("app/globals.css", "utf8");
  // Pull each `...level-<tone>...{ ... }` rule and check the first colour-ish
  // hex inside it belongs to that tone's hue. Covers .dok-cell, .score, .pill,
  // .meter, .mastery-blocks, .heatmap-legend, .band-*, .next-step-action,
  // .super-grid-standards, the print/analysis variants -- wherever a level is
  // painted. (band-* is the student-card border, also keyed to the level.)
  const rules = css.match(/(?:level|band)-(?:red|yellow|blue|green)\{[^}]*\}/g) || [];
  assert.ok(rules.length >= 8, "found the level/band colour rules (" + rules.length + ")");
  let blue = 0;
  let green = 0;
  for (const rule of rules) {
    const tone = rule.match(/(?:level|band)-(red|yellow|blue|green)\{/)[1];
    const hexes = rule.match(/#[0-9a-f]{6}/gi) || [];
    for (const hex of hexes) {
      const hue = hueOf(hex);
      if (hue === null) continue; // a neutral/near-white tint we can't classify
      assert.equal(hue, HUE[tone], `a ${tone} rule paints ${hex} (${hue}); it must be ${HUE[tone]}: ${rule}`);
      if (tone === "blue") blue++;
      if (tone === "green") green++;
    }
  }
  assert.ok(blue > 0 && green > 0, `classified at least one blue (${blue}) and one green (${green}) rule`);
});

test("the student report (print) paints each level by the table tone, blue->blue and green->green", () => {
  const report = readFileSync("lib/student-report.ts", "utf8");
  // The cell class is `lv-${cell.level.tone}` -- the table tone, nothing else.
  assert.match(report, /class="lv-\$\{cell\.level\.tone\}"/);
  // And lv-blue is a blue background, lv-green a green one.
  const blue = report.match(/\.lv-blue\{background:(#[0-9a-f]{6})\}/i);
  const green = report.match(/\.lv-green\{background:(#[0-9a-f]{6})\}/i);
  assert.ok(blue && green, "lv-blue and lv-green backgrounds are defined");
  assert.equal(hueOf(blue[1]), "blue", `lv-blue is ${blue[1]}`);
  assert.equal(hueOf(green[1]), "green", `lv-green is ${green[1]}`);
});

test("the rendered legends (DOK grid, class + student super grid, writing trait grid) map the level to its tone", () => {
  // Each grid builds its legend by iterating MASTERY_LEVELS and emitting
  // `level-${l.tone}` -- so a swap would have to be in the table (covered above)
  // or a hand-written class. Assert the legend markup uses the table tone, not a
  // literal, in every grid.
  const grid = readFileSync("components/class-super-grid.tsx", "utf8");
  assert.match(grid, /MASTERY_LEVELS\.map\(\(l\) => \([\s\S]*?className=\{"level-" \+ l\.tone\}/);
  const dok = readFileSync("components/dok-grid.tsx", "utf8");
  assert.match(dok, /level-" \+ \w+\.tone/);
  const trait = readFileSync("components/writing-trait-grid.tsx", "utf8");
  assert.match(trait, /level-" \+ cell\.levelInfo\.tone/);
});
