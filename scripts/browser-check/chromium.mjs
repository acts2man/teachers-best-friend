// Where the Playwright Chromium lives. Prefer $CHROMIUM when set; otherwise use
// whatever version is installed under /opt/pw-browsers/chromium-*/ rather than
// a pinned number that drifts between sessions (review of #216).
//
// Returning undefined is meaningful: Playwright then resolves its OWN installed
// browser. That is the case on a GitHub runner, where `playwright install`
// writes to ~/.cache/ms-playwright and /opt/pw-browsers does not exist. This
// used to throw ENOENT on the missing directory, so every check died on
// `executablePath` before it opened a page (review of #226).
import { readdirSync } from "node:fs";

export function chromiumPath() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const base = "/opt/pw-browsers";
  let dirs;
  try {
    dirs = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d));
  } catch {
    return undefined; // no sandbox install: let Playwright find its own
  }
  dirs.sort((a, b) => Number(a.slice(9)) - Number(b.slice(9)));
  const dir = dirs[dirs.length - 1];
  if (!dir) return undefined;
  return `${base}/${dir}/chrome-linux64/chrome`;
}
