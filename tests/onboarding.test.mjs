// First-login onboarding and the walkthrough (Troy, 22 Dec 2026). Proven when:
//   - only an account made after this shipped starts as "new"; an existing one
//     and an erased one are left alone;
//   - every step's target is really in the app, and every step that opens a
//     test does so only in the sample class;
//   - the steps fit the screen and the class, and a remembered step that no
//     longer applies moves on to one that does;
//   - finishing or skipping moves a new teacher into their own class, and an existing one
//     nowhere;
//   - the set-up list counts only the teacher's own classes and tests.
// The tapping itself: scripts/browser-check/onboarding.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { buildSync } from "esbuild";

function bundle(path) {
  const r = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
  return m.exports;
}
const O = bundle("lib/onboarding.ts");
const { createDemoWorkspace } = bundle("lib/teacher-data.ts");
const sources = readdirSync("components").filter((f) => f.endsWith(".tsx")).map((f) => readFileSync("components/" + f, "utf8")).join("\n")
  + readFileSync("components/onboarding/onboarding.tsx", "utf8");
const own = { id: "mine", name: "Period 3", grade: 4, framework: "California", demo: false };
const now = new Date("2026-12-22T12:00:00Z");

test("only a brand-new account starts as new", () => {
  const route = readFileSync("app/api/workspace/route.ts", "utf8");
  assert.equal(route.match(/withOnboarding\(/g).length, 1);
  assert.match(route, /async function firstWorkspace[\s\S]*?withOnboarding\(createDemoWorkspace\(\), "new"\)/);
  assert.equal(createDemoWorkspace().settings.onboarding, undefined, "the sample itself carries no status");
  const screen = readFileSync("components/onboarding/onboarding.tsx", "utf8");
  assert.match(screen, /if \(readOnly\) return null;[\s\S]*?status !== "new"\) return null/);
});

test("every step's target is in the app", () => {
  // The menu's links are named from their ids.
  const menu = [...readFileSync("components/teacher-app.tsx", "utf8").matchAll(/\{ id: "(\w+)", label: "[^"]+", icon/g)].map((m) => "nav-" + m[1]);
  for (const s of O.TOUR_STEPS) {
    if (!s.target) continue;
    const there = menu.includes(s.target) || new RegExp(`(data-tour|tour)=("${s.target}"|\\{[^}]*"${s.target}")`).test(sources);
    assert.ok(there, `${s.id} lights ${s.target}, which nothing carries`);
  }
  assert.equal(new Set(O.TOUR_STEPS.map((s) => s.id)).size, O.TOUR_STEPS.length);
});

test("a test is opened only in the sample class", () => {
  const steps = (c) => O.stepsFor({ sample: true, phone: false, students: 24, test: true, ...c }).map((s) => s.id);
  const inside = ["go-test", "test-tabs", "go-key", "go-work", "work-steps"];
  for (const id of inside) {
    assert.ok(steps({}).includes(id), id);
    assert.ok(!steps({ sample: false }).includes(id), id + " in a teacher's own class");
    assert.ok(!steps({ test: false }).includes(id), id + " with no sample test to open");
  }
  assert.match(sources, /x\.source === "sample" && preparationGaps\(x\)\.ready/);
  assert.ok(steps({ phone: true }).includes("menu") && !steps({}).includes("menu"));
  assert.ok(!steps({ students: 0 }).includes("student"));
});

test("a remembered step that no longer applies moves on", () => {
  const steps = O.stepsFor({ sample: false, phone: false, students: 0, test: false });
  assert.equal(O.resolveStep(steps, "go-key").id, "go-lessons");
  assert.equal(O.resolveStep(steps, "grid").id, "grid");
  assert.equal(O.resolveStep(steps, "gone-from-the-app").id, "start");
  const part = O.stepsFor({ sample: true, phone: false, students: 24, test: true }, "Lesson Planning");
  assert.deepEqual(part.map((s) => s.id), ["go-lessons", "grid", "plan"], "one part on its own stops at its end");
});

test("finishing or skipping moves a new teacher to their own class, and an existing one nowhere", () => {
  const w = createDemoWorkspace();
  const fresh = O.withOnboarding({ ...w, classes: [...w.classes, own] }, "started", now);
  const done = O.endOnboarding(fresh, "done", now);
  assert.equal(done.activeClassId, "mine");
  assert.equal(done.settings.onboarding.status, "done");
  assert.deepEqual(done.students, w.students);
  const skipped = O.endOnboarding(fresh, "skipped", now);
  assert.deepEqual([skipped.activeClassId, skipped.settings.onboarding.status], ["mine", "skipped"]);
  assert.equal(O.endOnboarding(O.withOnboarding(w, "started", now), "done", now).activeClassId, "demo", "no class of their own yet");
  const second = { ...own, id: "second" };
  const again = O.restartWalkthrough({ ...skipped, classes: [...skipped.classes, second], activeClassId: "second" }, now);
  assert.deepEqual([again.activeClassId, again.settings.onboarding.status], ["demo", "started"], "shown around again in the sample class");
  const { settingsSchema } = bundle("lib/settings-schema.ts");
  const reopened = { ...again, settings: settingsSchema.parse(again.settings) };
  const back = O.endOnboarding(reopened, "skipped", now);
  assert.equal(back.activeClassId, "second", "and back to the class it was started from, even after a save and reload");
  assert.ok(!("home" in back.settings.onboarding));
  const old = O.endOnboarding({ ...w, classes: [...w.classes, own] }, "done", now);
  assert.equal(old.activeClassId, "demo");
  assert.equal(O.showsSetup(old), false, "and gets no set-up list");
});

test("the set-up list counts only the teacher's own work", () => {
  const w = O.withOnboarding(createDemoWorkspace(), "skipped", now);
  const done = (x) => O.setupItems(x).filter((i) => i.done).map((i) => i.id);
  assert.deepEqual(done(w), [], "the sample class counts for nothing");
  const mine = { ...w, classes: [...w.classes, own], students: [...w.students, { ...w.students[0], id: "x", classId: "mine" }] };
  assert.deepEqual(done(mine), ["class", "students"]);
  const paper = { ...w.assessments[1], id: "t", classId: "mine", source: "upload", answerKeyVerified: false, responses: [] };
  const added = { ...mine, assessments: [...w.assessments, paper] };
  assert.ok(done(added).includes("assessment"));
  assert.match(O.setupItems(added).find((i) => i.id === "key").href, /id=t&tab=key/);
  const all = { ...mine, assessments: [{ ...paper, answerKeyVerified: true, responses: w.assessments[1].responses.slice(0, 1) }] };
  assert.equal(O.showsSetup(all), false, "finished: it goes away");
  assert.equal(O.showsSetup(createDemoWorkspace()), false, "never for an existing teacher");
});
