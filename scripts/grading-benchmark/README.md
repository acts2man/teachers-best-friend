# Grading accuracy benchmark

A made-up class with a known truth for every answer, so "how accurate is the grading?" has a
number. No real student, paper or name is in it.

**Status, 22 Dec 2026: run three times against the real model, through the live site** (`34b5da2`,
gpt-5.6-luna, a made-up teacher account, deleted afterwards). It did **not** pass its own bar,
because wrong answers marked correct must be 0.

| Of 96 answers | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Settled rightly, or left to the teacher where it should be | 93 | 92 | 92 |
| Marked correct when it is not | 1 | 1 | 2 |
| Right, but not read as a match (the teacher decides) | 1 | 2 | 2 |
| No response, or scored blank when written | 0 | 0 | 0 |

- Marked correct in every run: an erased "0.5" whose faint trace is still readable. It is the right
  value, so whether it counts is a judgement.
- Marked correct once: "4x + 7" for 2x + 7. The AI copied it rightly, then gave "2x+7" as the final
  answer. The app now sends that to the teacher (`misreadFinal`).
- Not read as a match: "1.25" and "1 1/4" for 5/4 (4 of the 5), and a messy "100" read as "10".
- 90 of 96 answers got the same decision in all three runs. All three cost $0.056 together.

## Near misses: 84 more answers

`SLIPS` in `cases.mjs` is a second made-up paper (14 questions, 6 students) for the kinds that were
wrongly marked correct: one symbol off the key, rubbed out, crossed out with nothing new, rewritten
over a rubbed-out answer, and light pencil. It is scored apart from the 96, and `run.mjs` does not
send it: it was graded through the live site. An answer the student took back counts as not correct
here, even when its trace is the right value, so the teacher decides.

Live site, 22 Dec 2026, three runs of each. **Neither set passes its bar of 0 wrongly marked correct.**

| | Before: `77c3dba` (the 96: `34b5da2`) | Told to answer Unsure: `a0af33e` | Asked how the answer looks: `75a3a99` |
|---|---|---|---|
| The 84: settled rightly | 70, 71, 73 | 74, 74, 74 | 78, 77, 82 |
| The 84: marked correct when it is not | 13, 12, 11 | 10, 10, 9 | 6, 6, 1 |
| The 84: right, not read as a match | 1, 1, 0 | 0, 0, 1 | 0, 1, 1 |
| The 96: settled rightly | 93, 92, 92 | 94, 95, 95 | 94, 93, 94 |
| The 96: marked correct when it is not | 1, 1, 2 | 1, 1, 1 | 1, 1, 1 |

- Crossed out with nothing new (3 answers): credited 8 of 9 times before, never since.
- Rubbed out with a trace left (9 answers): credited 27 of 27 times, then 27 of 27, now 13 of 27. The
  rubbed-out "0.5" in the 96 is still credited every time. All of these are the right value, taken back.
- A "5" written over a rubbed-out "-5" was read as "-5" and credited once, then twice, then never.
- One symbol off the key: none wrongly credited. Light pencil: no right answer held back; a
  light wrong "6" went to the teacher once.
- Right but not matched: "2/6" for 1/3 and "1 1/4" for 5/4. The grading screen says these have the
  key's value (`sameValueAsKey`); the teacher gives the credit.

The AI does not reliably see that an answer was rubbed out, and the app cannot see the page.

## Run it

| Command (from the repo root) | Needs | Tells you |
|---|---|---|
| `node scripts/grading-benchmark/run.mjs --guards` | nothing | What the app itself catches when the AI is careless |
| `node scripts/grading-benchmark/run.mjs --dry-run` | nothing | That every request builds |
| `node scripts/grading-benchmark/run.mjs --render out` | Chromium | The 18 drawn pages, to look at |
| `OPENAI_API_KEY=... node scripts/grading-benchmark/run.mjs --runs 3 --save results.json` | a key and access to `api.openai.com` | The real accuracy, and whether three runs agree |
| `node scripts/grading-benchmark/run.mjs --replay results.json` | nothing | The same scores again after a scoring or guard change |

A live run is 12 requests, one per student and test. At the average production cost of a class
scan ($0.0078, 87 scans to 22 Dec 2026) that is about $0.10 a run. Never put a key in GitHub: the
repository's logs are public. Replies are saved as they arrive; a request that keeps failing
is reported, and a run marked INCOMPLETE has no quotable score. Check `pipeline_config` for the current `class_scan` model first and
pass `BENCH_MODEL` / `BENCH_EFFORT` if it has moved from `gpt-5.6-luna` at `medium`.

## What is in it

16 questions, 6 students, 96 answers: 40 right, 41 wrong, 12 blank (one of them erased), 3 no person
could read. `cases.mjs` holds the key, what is on the page, what it says, and what a careful teacher
would decide. Kinds: correct and incorrect, equivalent forms, fractions, decimals, negatives and
signs, expressions, exponents, units, word problems, several right answers, multi-part, working with
no answer, crossed out, erased, faint, messy, unreadable, reading comprehension, multiple choice.

## What it measures

| Measure | Meaning | Bar |
|---|---|---|
| Settled rightly | The app's decision matches the truth. A wrong answer counts whether it is shown as different or as Unsure: both go to the teacher | 95% |
| Marked correct when wrong | The worst mistake | 0 |
| Scored blank when written | The second worst | 0 |
| Unreadable but settled | A guess presented as certain | report |
| Right but not marked right | Costs the teacher time only | report |
| No response | The AI skipped a question or a whole request failed. A run with any cannot pass | 0 |
| Read differently | The text read is not what is on the page. Not scored on its own: a misread wrong answer still reaches the teacher | report |
| Another student's answer | The text belongs to someone else's paper | report |
| Same decision in every run | Repeatability | report |

The bars are those of the in-app replay (`lib/regression/score.ts`). What is scored is what the app
would **store**, so its own checks are part of the result.

## What the app catches by itself (`--guards`, 22 Dec 2026)

If the AI read everything rightly but called every answer a match, 9 of the 41 wrong answers
would still be marked correct: words, letter choices, "any number between", and an equation left
unsolved. For those kinds the AI's judgement is the only check before the teacher.

## Limits

- The handwriting is a slanted font with a wobble. It separates crossed-out from erased from faint,
  but it is **much easier to read than a child's**. A pass here is a floor, not a promise: real
  handwriting needs teacher-confirmed papers through `/regression`.
- 96 answers cannot prove a rare error is absent. Zero wrongly-correct in 41 wrong answers still
  allows a true rate of about 7% (95% confidence, rule of three).
- Pages are clean and straight: no photos, shadows, folds or skew beyond half a degree.
- The live run went one student per request, with names already matched.
- Not covered: writing rubrics, graphic organizers with no key, diagrams, name matching, the
  assignment read, standards alignment, the app's second request for skipped answers and short multi-part answers, or several
  students in one request.
