# Grading accuracy benchmark

A made-up class with a known truth for every answer, so "how accurate is the grading?" has a
number. No real student, paper or name is in it.

**Status, 22 Dec 2026: built, and never run against the real model.** The place it was written
could not reach OpenAI. Until a live run is recorded here, the app's grading accuracy is
**not verified**.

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
| No response | The AI skipped a question or a whole request failed. Never counted as settled rightly | report |
| Read differently | The text read is not what is on the page. Not scored on its own: a misread wrong answer still reaches the teacher | report |
| Another student's answer | The text belongs to someone else's paper | report |
| Same decision in every run | Repeatability | report |

The bars are those of the in-app replay (`lib/regression/score.ts`). What is scored is what the app
would **store**, so its own checks are part of the result.

## What the app catches by itself (`--guards`, 22 Dec 2026)

If the AI read everything rightly but called every answer a match, 11 of the 41 wrong answers
would still be marked correct: words, letter choices, "any number between", an equation left
unsolved, swapped parts, and "12 m³" for 12 cm³ (the AI is asked to leave units out of the final
answer). For those kinds the AI's judgement is the only check before the teacher.

## Limits

- The handwriting is a slanted font with a wobble. It separates crossed-out from erased from faint,
  but it is **much easier to read than a child's**. A pass here is a floor, not a promise: real
  handwriting needs teacher-confirmed papers through `/regression`.
- 96 answers cannot prove a rare error is absent. Zero wrongly-correct in 41 wrong answers still
  allows a true rate of about 7% (95% confidence, rule of three).
- Pages are clean and straight: no photos, shadows, folds or skew beyond half a degree.
- Not covered: writing rubrics, graphic organizers with no key, diagrams, name matching, the
  assignment read, standards alignment, the app's second request for skipped answers and short multi-part answers, or several
  students in one request.
