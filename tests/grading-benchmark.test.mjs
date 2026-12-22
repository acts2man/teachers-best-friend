// The grading benchmark's own checks: its truth table is consistent with its
// answer keys, its scorer counts each kind of mistake, and what the app catches
// from a careless model does not slip. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { careful, gradeWith, live, load, sameAnswer, saysBlank, saysMatch, scoreOutputs, scoreRun, simulated, truth } from "../scripts/grading-benchmark/run.mjs";
import { consistency } from "../scripts/grading-benchmark/score.mjs";

const { provablyDifferent } = load("lib/math-answer.ts");
const count = (t) => truth.filter((x) => x.truth === t).length;

test("the class is the size and mix the README states", () => {
  assert.deepEqual([truth.length, count("correct"), count("wrong"), count("blank"), count("unreadable")], [96, 40, 41, 12, 3]);
  assert.ok(new Set(truth.map((t) => t.kind)).size >= 20);
});

test("no answer marked right in the truth table contradicts its key", () => {
  for (const t of truth.filter((x) => x.truth === "correct")) assert.equal(provablyDifferent(t.final, t.key), false, `${t.final} for ${t.key}`);
  // And no answer marked wrong is the key itself.
  for (const t of truth.filter((x) => x.truth === "wrong")) assert.equal(sameAnswer(t.final, t.key), false, `${t.final} for ${t.key}`);
});

test("a careful model scores full marks, so a lower score is the model's or the app's doing", () => {
  const s = scoreRun(gradeWith(careful));
  assert.equal(s.right, 96);
  assert.equal(s.passed, true);
  assert.equal(s.falseConfident + s.omitted + s.misattributed + s.missedCorrect, 0);
});

test("a model that calls everything a match: every blank and every provable difference still reaches the teacher", () => {
  const s = scoreRun(gradeWith(saysMatch));
  assert.equal(s.passed, false);
  assert.equal(s.missedCorrect, 0, "no right answer is held back");
  // The 11 left are words, choices, "any number between", swapped parts and a wrong unit, which the app
  // cannot prove wrong. A rise means a guard was lost; a fall means one was gained
  // (lower this number).
  assert.equal(s.falseCorrect, 11);
  assert.ok(!s.misses.some((m) => m.truth === "blank" && m.settled === "correct"));
});

test("a model that calls everything blank: nothing it read is scored blank", () => {
  const s = scoreRun(gradeWith(saysBlank));
  assert.ok(s.misses.filter((m) => m.problems.includes("falseBlank")).every((m) => m.truth === "unreadable"));
});

test("the scorer sees a skipped question, a swapped paper and a change of mind", () => {
  const skip = (paper, student) => {
    const out = careful(paper, student);
    out.groups[0].responses.shift();
    return out;
  };
  assert.equal(scoreRun(gradeWith(skip)).omitted, 12);

  // Student A's math paper graded with Student B's answers.
  const swap = (paper, student) => careful(paper, student.id === "math-s1" ? paper.students[1] : student);
  const s = scoreRun(gradeWith(swap));
  assert.ok(s.misattributed >= 8, String(s.misattributed));
  assert.ok(s.falseCorrect + s.missedCorrect > 0);

  const one = gradeWith(careful).saved;
  assert.equal(consistency([one, one]), 1);
  assert.equal(consistency([one]), null);
  const two = gradeWith(simulated((t) => ({ verdict: t.number === 1 ? "unsure" : { correct: "match", wrong: "other", blank: "blank", unreadable: "unsure" }[t.truth] }))).saved;
  assert.ok(consistency([one, two]) < 1);
});

test("answers nobody graded, or graded from a misread, never look like a good score", () => {
  const onlyEasy = (paper, student) => {
    const out = careful(paper, student);
    out.groups[0].responses = out.groups[0].responses.filter((r) => r.verdict === "match" || r.verdict === "blank");
    return out;
  };
  const s = scoreRun(gradeWith(onlyEasy));
  assert.equal(s.omitted, 44);
  assert.equal(s.right, 52);
  assert.equal(s.passed, false);

  const misreads = simulated((t) => (t.truth === "wrong" ? { verdict: "other", answer: "999", finalAnswer: "999" } : { verdict: { correct: "match", blank: "blank", unreadable: "unsure" }[t.truth] }));
  assert.equal(scoreRun(gradeWith(misreads)).misread, 41);
  assert.equal(scoreRun(gradeWith(careful)).misread, 0);

  // A reply the app would refuse stores nothing, and does not stop the scoring.
  assert.equal(scoreRun(gradeWith(() => ({ groups: [{ nonsense: true }] }))).passed, false);
});

test("a live run keeps what was paid for when a request fails, and says so", async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "bench-test-")), "results.json");
  const real = { fetch: globalThis.fetch, key: process.env.OPENAI_API_KEY, error: console.error, log: console.log };
  const said = [];
  let calls = 0;
  process.env.OPENAI_API_KEY = "test";
  console.error = console.log = (line) => said.push(line);
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return new Response("<html>Bad gateway</html>", { status: 502 }); // tried again
    if (calls === 2) return Response.json({ error: { message: "bad request" } }, { status: 400 }); // not tried again
    if (calls === 3) return Response.json({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] });
    return Response.json({ status: "completed", output: [{ content: [{ type: "output_text", text: '{"groups":[]}' }] }] });
  };
  try {
    scoreOutputs(await live(1, file, 1, async () => Object.fromEntries(["math", "reading"].flatMap((t) => [1, 2, 3, 4, 5, 6].map((n) => [`${t}-s${n}`, []])))));
  } finally {
    Object.assign(console, { error: real.error, log: real.log });
    globalThis.fetch = real.fetch;
    if (real.key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = real.key;
  }
  const replies = Object.values(JSON.parse(readFileSync(file, "utf8")).runs[0]);
  assert.equal(calls, 13);
  assert.equal(replies.length, 12);
  assert.equal(replies.filter((r) => r.error).length, 2);
  assert.ok(said.some((l) => /INCOMPLETE/.test(l)));
});
