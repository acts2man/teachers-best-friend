// Tells someone when production breaks.
//
// Until 14 Dec 2026 nothing did: no error tracker, no uptime check, no alert.
// "Deployed version" only runs after a push, so a site that fell over on a
// quiet Sunday, or a nightly cleanup job that quietly stopped deleting student
// photos, would stay broken until a teacher noticed.
//
// .github/workflows/production-monitor.yml runs this on a schedule from
// GitHub's network (the sessions that build this app cannot reach the site).
// It checks three things, and on failure opens ONE GitHub issue assigned to
// the owner, which GitHub emails them about:
//
//   1. The site answers, and serves what is on main (a merge that never
//      deployed is caught 30 minutes after the merge).
//   2. scripts/smoke-live.mjs passes -- the same assertions the deploy check
//      runs, now run around the clock rather than once per push.
//   3. GET /api/monitor (needs MONITOR_TOKEN) reports the database outcomes:
//      cleanup jobs actually removing what they promise to, failed or stuck AI
//      runs, and errors the app logged to app_events. lib/production-health.ts.
//
// A failure is only reported if it is still failing on a second look a minute
// or so later, so one dropped request does not email anyone. When everything
// passes again the issue is closed with a note. While the same things stay
// broken the issue is refreshed silently; a comment (and so an email) is added
// only when what is broken changes.
//
// Env: SITE_URL, MAIN_SHA, MAIN_COMMIT_EPOCH, MONITOR_TOKEN, GITHUB_TOKEN,
//      GITHUB_REPOSITORY, ALERT_ASSIGNEE, RECHECK_DELAY_S (default 75),
//      DRY_RUN=1 (decide and print, write nothing to GitHub).

import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const ISSUE_TITLE = "Production alert: the live site needs attention";
export const ISSUE_MARKER = "<!-- production-monitor -->";
/** How long main may be ahead of the live site before it is an alert. A deploy
 * normally takes a few minutes; "Deployed version" watches the first ten. */
export const STALE_AFTER_MINUTES = 30;

/** Never throws: a network failure is a failed check. */
async function fetchText(url, init = {}) {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000), ...init });
    return { status: res.status, body: await res.text() };
  } catch (e) {
    return { status: 0, body: "", error: e instanceof Error ? e.message : String(e) };
  }
}

/** 1. Is the site up, and is it running main? */
export async function checkSite({ base, mainSha, mainCommitEpoch, now = Date.now(), fetcher = fetchText }) {
  const out = [];
  const r = await fetcher(`${base}/api/version`);
  if (r.status !== 200) {
    out.push({
      key: "site_down",
      label: "Site is not answering",
      detail: r.status === 0 ? `no response from ${base} (${r.error ?? "network error"})` : `${base}/api/version answered ${r.status}`,
    });
    return out;
  }
  let live = "";
  try {
    live = JSON.parse(r.body)?.commit ?? "";
  } catch {
    /* handled below */
  }
  if (!live) {
    out.push({ key: "site_version_unknown", label: "Site does not say what it is running", detail: r.body.slice(0, 120) });
    return out;
  }
  if (mainSha && live !== mainSha) {
    const ageMin = mainCommitEpoch ? (now / 1000 - Number(mainCommitEpoch)) / 60 : Infinity;
    if (ageMin >= STALE_AFTER_MINUTES) {
      out.push({
        key: "site_stale",
        label: "Live site is not running the latest main",
        detail: `live ${live.slice(0, 7)}, main ${mainSha.slice(0, 7)} (main is ${Math.round(ageMin)} min old). Check the Netlify deploy.`,
      });
    }
  }
  return out;
}

/** 2. The deploy-time smoke checks, run on a schedule. */
export function checkSmoke({ base, run = defaultSmokeRun }) {
  const { status, stdout } = run(base);
  if (status === 0) return [];
  const fails = String(stdout)
    .split("\n")
    .filter((l) => l.startsWith("FAIL"))
    .map((l) => l.replace(/^FAIL\s+/, ""));
  return [
    {
      key: "smoke",
      label: "Live-site smoke checks failed",
      detail: fails.length ? fails.join("; ").slice(0, 600) : `smoke script exited ${status}`,
    },
  ];
}

function defaultSmokeRun(base) {
  const r = spawnSync(process.execPath, ["scripts/smoke-live.mjs", base], { encoding: "utf8", timeout: 120000 });
  process.stdout.write(r.stdout ?? "");
  return { status: r.status ?? 1, stdout: r.stdout ?? "" };
}

/** 3. The database outcomes, through /api/monitor. */
export async function checkDatabase({ base, token, fetcher = fetchText }) {
  if (!token) {
    return [
      {
        key: "db_not_set_up",
        label: "Database checks are not set up",
        detail:
          "The MONITOR_TOKEN repository secret is missing, so photo cleanup, failed grading and app errors are NOT being watched. See docs/production-monitor.md.",
      },
    ];
  }
  const r = await fetcher(`${base}/api/monitor`, { headers: { authorization: `Bearer ${token}` } });
  if (r.status === 503 && /not configured/i.test(r.body)) {
    return [
      {
        key: "db_not_set_up",
        label: "Database checks are not set up",
        detail: "MONITOR_TOKEN is set on GitHub but not on Netlify (or the deploy predates it). See docs/production-monitor.md.",
      },
    ];
  }
  if (r.status === 401) {
    return [{ key: "db_token_mismatch", label: "Monitor token rejected", detail: "MONITOR_TOKEN on GitHub and on Netlify are different values." }];
  }
  if (r.status !== 200) {
    return [{ key: "db_unreachable", label: "Database health check failed", detail: `/api/monitor answered ${r.status || "nothing"}` }];
  }
  let report;
  try {
    report = JSON.parse(r.body);
  } catch {
    return [{ key: "db_unreachable", label: "Database health check failed", detail: "unreadable reply from /api/monitor" }];
  }
  return (report.checks ?? []).filter((c) => !c.ok).map((c) => ({ key: `db_${c.key}`, label: c.label, detail: c.detail }));
}

/** Only what failed on both looks is reported; details come from the second. */
export function confirmed(first, second) {
  const firstKeys = new Set(first.map((f) => f.key));
  return second.filter((f) => firstKeys.has(f.key));
}

export function fingerprint(failures) {
  return [...new Set(failures.map((f) => f.key))].sort().join(",");
}

export function issueBody(failures, { runUrl, checkedAt }) {
  const rows = failures.map((f) => `| ${f.label} | ${String(f.detail).replace(/\|/g, "/").replace(/\n/g, " ")} |`).join("\n");
  return [
    ISSUE_MARKER,
    `<!-- fingerprint: ${fingerprint(failures)} -->`,
    "",
    "The scheduled production monitor found something wrong on the live site, and it was still wrong when checked again a minute later.",
    "",
    "| What | Detail |",
    "| --- | --- |",
    rows,
    "",
    `Last checked ${checkedAt}${runUrl ? ` ([run log](${runUrl}))` : ""}.`,
    "",
    "This issue closes itself once every check passes again. What each check means and what to do: `docs/production-monitor.md`.",
  ].join("\n");
}

/** What to do with GitHub, given what failed and the issue already open. */
export function decide(failures, openIssue) {
  const fp = fingerprint(failures);
  if (!failures.length) return openIssue ? { action: "close" } : { action: "none" };
  if (!openIssue) return { action: "open" };
  const prev = /<!-- fingerprint: ([^>]*?) -->/.exec(openIssue.body ?? "")?.[1]?.trim() ?? "";
  return prev === fp ? { action: "refresh" } : { action: "update" };
}

async function gh(method, path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

async function findOpenIssue(repo) {
  for (let page = 1; page <= 5; page++) {
    const list = await gh("GET", `/repos/${repo}/issues?state=open&per_page=100&page=${page}`);
    const hit = list.find((i) => !i.pull_request && i.title === ISSUE_TITLE && (i.body ?? "").includes(ISSUE_MARKER));
    if (hit) return hit;
    if (list.length < 100) return null;
  }
  return null;
}

async function main() {
  const base = (process.env.SITE_URL || "https://teachersbestfriend.netlify.app").replace(/\/+$/, "");
  const repo = process.env.GITHUB_REPOSITORY;
  const dryRun = /^(1|true)$/i.test(process.env.DRY_RUN ?? "");
  const delay = Number(process.env.RECHECK_DELAY_S ?? 75);
  const runUrl = process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : "";

  const look = async () => [
    ...(await checkSite({ base, mainSha: process.env.MAIN_SHA, mainCommitEpoch: process.env.MAIN_COMMIT_EPOCH })),
    ...checkSmoke({ base }),
    ...(await checkDatabase({ base, token: process.env.MONITOR_TOKEN })),
  ];

  console.log(`Production monitor: ${base}`);
  let failures = await look();
  if (failures.length) {
    console.log(`\nFirst look: ${failures.map((f) => f.key).join(", ")}. Looking again in ${delay}s.`);
    await new Promise((r) => setTimeout(r, delay * 1000));
    failures = confirmed(failures, await look());
  }

  console.log("");
  if (!failures.length) console.log("All checks pass.");
  for (const f of failures) console.log(`FAILING  ${f.label}: ${f.detail}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      failures.length ? issueBody(failures, { runUrl, checkedAt: new Date().toISOString() }) + "\n" : "All production checks pass.\n",
    );
  }

  if (!repo || !process.env.GITHUB_TOKEN) {
    console.log("(No GitHub repository/token: not touching issues.)");
  } else {
    const open = await findOpenIssue(repo);
    const { action } = decide(failures, open);
    console.log(`Issue action: ${action}${open ? ` (#${open.number})` : ""}${dryRun ? " [dry run, nothing written]" : ""}`);
    const body = () => issueBody(failures, { runUrl, checkedAt: new Date().toISOString() });
    if (!dryRun) {
      if (action === "open") {
        const assignee = process.env.ALERT_ASSIGNEE;
        const created = await gh("POST", `/repos/${repo}/issues`, { title: ISSUE_TITLE, body: body() });
        console.log(`Opened #${created.number}`);
        if (assignee) {
          // A separate call, so a refused assignee never stops the issue itself.
          await gh("POST", `/repos/${repo}/issues/${created.number}/assignees`, { assignees: [assignee] }).catch((e) =>
            console.log(`Could not assign ${assignee}: ${e.message}`),
          );
        }
      } else if (action === "update") {
        await gh("PATCH", `/repos/${repo}/issues/${open.number}`, { body: body() });
        await gh("POST", `/repos/${repo}/issues/${open.number}/comments`, {
          body: `What is failing has changed:\n\n${failures.map((f) => `- **${f.label}**: ${f.detail}`).join("\n")}${runUrl ? `\n\n[Run log](${runUrl})` : ""}`,
        });
      } else if (action === "refresh") {
        await gh("PATCH", `/repos/${repo}/issues/${open.number}`, { body: body() });
      } else if (action === "close") {
        await gh("POST", `/repos/${repo}/issues/${open.number}/comments`, {
          body: `Every check passes again as of ${new Date().toISOString()}. Closing.${runUrl ? ` [Run log](${runUrl})` : ""}`,
        });
        await gh("PATCH", `/repos/${repo}/issues/${open.number}`, { state: "closed", state_reason: "completed" });
      }
    }
  }

  process.exit(failures.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
