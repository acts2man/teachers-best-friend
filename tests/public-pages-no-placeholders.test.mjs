// The public home page went out with "[Placeholder quote ...]", "[FOUNDER NAME]"
// and "[COVERAGE STATUS]" on it (readiness audit, December 2026). The legal
// drafts in content/legal are filled in separately and are not covered here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

test("no marketing page shows a bracketed placeholder", () => {
  const root = "app/(marketing)";
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"));
  assert.ok(files.length > 1);
  for (const f of files) {
    const text = readFileSync(root + "/" + f, "utf8").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    assert.doesNotMatch(text, /\[(?:[A-Z][A-Z ,/’'—-]{4,}|Placeholder)[^\]]*\]/, f);
  }
});

// The home page showed the AI writing out why a student missed a question. The
// grading prompt tells it not to: it returns a verdict, groups matching answers
// and suggests an error type from a fixed list, which the teacher confirms.
test("the marketing pages do not say the AI explains a student's misconception", () => {
  const prompt = readFileSync("lib/analyze-shared.ts", "utf8");
  // Once for one student, once for a class scan.
  assert.equal(prompt.match(/Do not diagnose misconceptions/g)?.length, 2, "the prompts changed: re-check what these pages may claim");
  const root = "app/(marketing)";
  const pages = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx")).map((f) => root + "/" + f);
  const parts = readdirSync("components/marketing").map((f) => "components/marketing/" + f);
  for (const f of [...pages, ...parts]) {
    const text = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(text, /misconception|diagnos|why\s+(they|(a|the|each)\s+students?)\s+missed/i, f);
  }
  // An error type a page shows has to be one the app can suggest.
  const types = readFileSync("lib/error-types.ts", "utf8").match(/MATH_ERROR_TYPES[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? "";
  assert.match(types, /"/, "lib/error-types.ts changed: this check no longer finds the list");
  let seen = 0;
  for (const f of [...pages, ...parts]) {
    for (const [, shown] of readFileSync(f, "utf8").matchAll(/(?:Suggested )?error type: ([^.<"]+)/gi)) {
      assert.ok(types.includes(`"${shown.trim()}"`), `${f} shows an error type the math list does not have: ${shown}`);
      seen++;
    }
  }
  assert.ok(seen, "no page names an error type any more: this check has nothing to look at");
});
