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
