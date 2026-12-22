#!/usr/bin/env node
/**
 * How accurately does the app grade a class of made-up papers whose right
 * answers are known? See README.md for the design and its limits.
 *
 *   node scripts/grading-benchmark/run.mjs --render out     draw the papers only
 *   node scripts/grading-benchmark/run.mjs --dry-run        check every request; no key, no cost
 *   node scripts/grading-benchmark/run.mjs --guards         what the app catches from a careless model; no key, no cost
 *   OPENAI_API_KEY=... node scripts/grading-benchmark/run.mjs --runs 3 --save results.json
 *                                                           the real thing: about $0.10 a run
 *   node scripts/grading-benchmark/run.mjs --replay results.json   re-score a saved run
 *
 * The request is the one production sends for a class scan (buildPrompt,
 * requestBody), and the answers go through the same finalizeAnalysis and
 * normalizeRecognizedResponses, so the app's guards are measured too.
 */
import { buildSync } from "esbuild";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { TESTS, build } from "./cases.mjs";
import { consistency, scoreBenchmark } from "./score.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
export function load(entry) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, logLevel: "error", absWorkingDir: ROOT,
    tsconfig: path.join(ROOT, "tsconfig.json"), external: ["next/*", "@supabase/*"], alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, require);
  return m.exports;
}

const shared = load("lib/analyze-shared.ts");
const workflow = load("lib/teacher-workflow.ts");
const { judgeAnswer } = load("lib/regression/compare-answers.ts");
export const sameAnswer = (a, b) => workflow.answerKey(a) === workflow.answerKey(b) || judgeAnswer(a, b) === "same";

const papers = TESTS.map(build);
export const truth = papers.flatMap((p) => p.truth);

/** The class-scan request for one student: their pages are the only group. */
function request(paper, student, pageCount) {
  const uploadIds = Array.from({ length: pageCount }, (_, i) => `${student.id}-p${i + 1}`);
  const a = paper.assessment;
  const params = shared.analyzeInput.parse({
    mode: "class_scan", assessmentId: a.id, subject: a.subject, grade: a.grade, framework: a.framework, uploadIds, pageGroups: [uploadIds.map((_, i) => i)],
  });
  const w = { assessments: [a], students: paper.students, classes: [], lessons: [] };
  return { params, w, prompt: shared.buildPrompt(params, w, [], true) };
}

/** What the app would store for a model output on one student. */
function store(paper, student, output, pageCount) {
  const { params, w } = request(paper, student, pageCount);
  const copy = structuredClone(output);
  shared.finalizeAnalysis(params, copy, w, []);
  return workflow.normalizeRecognizedResponses(paper.assessment, student.id, copy.groups[0]?.responses ?? []);
}

/** Grades the whole class with `model(paper, student)` standing in for the AI. */
export function gradeWith(model) {
  const saved = [];
  const raw = [];
  for (const paper of papers)
    for (const student of paper.students) {
      const output = model(paper, student);
      saved.push(...store(paper, student, output, 2));
      raw.push(...(output.groups[0]?.responses ?? []).map((r) => ({ studentId: student.id, questionId: r.questionId })));
    }
  return { saved, raw };
}

const region = { page: 0, x: 0, y: 0, width: 0, height: 0 };
/** A model output built from the truth, each answer passed through `verdictOf`. */
export const simulated = (verdictOf) => (paper, student) => ({
  groups: [
    {
      group: 0, nameSeen: "",
      responses: paper.truth
        .filter((t) => t.studentId === student.id)
        .map((t) => ({ questionId: t.questionId, answer: t.final, finalAnswer: t.final, region, errorType: "", ...verdictOf(t) })),
    },
  ],
});
export const careful = simulated((t) => ({ verdict: { correct: "match", wrong: "other", blank: "blank", unreadable: "unsure" }[t.truth] }));
/** Reads every answer rightly but calls everything a match: only the app's own checks stand in the way. */
export const saysMatch = simulated(() => ({ verdict: "match" }));
/** Reads every answer rightly but calls everything blank. */
export const saysBlank = simulated(() => ({ verdict: "blank" }));

export const scoreRun = ({ saved, raw }) => scoreBenchmark(truth, saved, { sameAnswer, raw });

const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 + "%" : "-");
function report(label, s) {
  console.log(`\n${label}: ${s.right}/${s.answers} settled rightly (${pct(s.right, s.answers)}) -- ${s.passed ? "PASS" : "FAIL"}`);
  console.log(`  marked correct when wrong ${s.falseCorrect} | scored blank when written ${s.falseBlank} | unreadable but settled ${s.unreadableSettled}`);
  console.log(`  right but not marked right ${s.missedCorrect} | no response ${s.omitted} | another student's answer ${s.misattributed} | left to the teacher ${s.sentToTeacher}`);
  for (const [kind, k] of Object.entries(s.byKind)) if (k.right < k.answers) console.log(`    ${kind}: ${k.right}/${k.answers}${k.falseConfident ? ` (${k.falseConfident} settled wrongly)` : ""}`);
}

async function live(runs, save) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    console.error("OPENAI_API_KEY is not set. --dry-run and --guards need no key.");
    process.exit(64);
  }
  const { render } = await import("./render.mjs");
  const files = await render(mkdtempSync(path.join(tmpdir(), "grading-benchmark-")));
  const server = load("lib/analyze-server.ts");
  // Production's class_scan row in pipeline_config on 22 Dec 2026. Check it before comparing runs.
  const settings = { model: process.env.BENCH_MODEL || "gpt-5.6-luna", effort: process.env.BENCH_EFFORT || "medium", maxOutput: 32000 };
  const jobs = papers.flatMap((paper) => paper.students.map((student) => ({ paper, student })));
  const outputs = [];
  let tokensIn = 0;
  let tokensOut = 0;
  for (let run = 0; run < runs; run++) {
    const byStudent = {};
    const queue = [...jobs];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          const pages = files[job.student.id];
          const { prompt } = request(job.paper, job.student, pages.length);
          const images = pages.map((f) => ({ type: "input_image", image_url: "data:image/jpeg;base64," + readFileSync(f).toString("base64"), detail: "high" }));
          const body = server.requestBody(settings, [...images, { type: "input_text", text: prompt.task }], "class_scan", prompt.schema, { store: false });
          const r = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify(body) });
          const d = await r.json();
          if (!r.ok) throw new Error(d?.error?.message || "HTTP " + r.status);
          tokensIn += d.usage?.input_tokens ?? 0;
          tokensOut += d.usage?.output_tokens ?? 0;
          byStudent[job.student.id] = JSON.parse(d.output?.flatMap((o) => o.content ?? []).find((c) => c.type === "output_text")?.text ?? '{"groups":[]}');
        }
      }),
    );
    outputs.push(byStudent);
  }
  console.log(`${settings.model}:${settings.effort}, ${runs} run(s), ${tokensIn} tokens in, ${tokensOut} out`);
  if (save) writeFileSync(save, JSON.stringify({ about: "Made-up papers only (scripts/grading-benchmark/cases.mjs).", settings, runs: outputs }));
  return outputs;
}

function scoreOutputs(outputs) {
  const graded = outputs.map((byStudent) => gradeWith((_, student) => byStudent[student.id] ?? { groups: [] }));
  graded.forEach((g, i) => {
    const s = scoreRun(g);
    report(`Run ${i + 1}`, s);
    for (const m of s.misses) console.log(`      ${m.studentId} Q${m.number} [${m.kind}] key ${m.key} | wrote ${m.wrote} | read ${m.read || "(nothing)"} -> ${m.settled}`);
  });
  const c = consistency(graded.map((g) => g.saved));
  if (c !== null) console.log(`\nSame decision in every run: ${pct(c, 1)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => (args.includes("--" + name) ? args[args.indexOf("--" + name) + 1] : fallback);
  if (args.includes("--render")) {
    const { render } = await import("./render.mjs");
    const files = await render(path.resolve(flag("render", "out")));
    console.log(Object.values(files).flat().length + " pages drawn");
  } else if (args.includes("--dry-run")) {
    for (const paper of papers) {
      const { prompt } = request(paper, paper.students[0], 2);
      console.log(`${paper.assessment.title}: ${paper.students.length} students x ${paper.assessment.questions.length} questions, prompt ${prompt.task.length} characters`);
    }
    console.log(`${truth.length} answers with a known truth`);
  } else if (args.includes("--guards")) {
    report("A careful model", scoreRun(gradeWith(careful)));
    report("A model that calls everything a match", scoreRun(gradeWith(saysMatch)));
    report("A model that calls everything blank", scoreRun(gradeWith(saysBlank)));
  } else if (args.includes("--replay")) scoreOutputs(JSON.parse(readFileSync(flag("replay"), "utf8")).runs);
  else scoreOutputs(await live(Number(flag("runs", "1")), flag("save", null)));
}
