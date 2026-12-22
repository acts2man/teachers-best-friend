# Production monitor

GitHub is asked to run this every 30 minutes and in practice runs it every 3 to 11 hours (see Limits). It checks the live site (https://gradelume.com) and the
database behind it. If something is wrong, and still wrong a minute later, it opens **one** GitHub
issue called **"Production alert: the live site needs attention"**, assigned to the repository
owner. GitHub emails the assignee. When everything passes on two runs in a row the issue closes
itself with a note. While the same things stay broken you get no more email; you get a comment
(and an email) only when what is broken changes. The workflow run itself stays green while the
issue carries the alert; a red run means the monitor itself could not do its job (GitHub emails
that by default).

Files: `.github/workflows/production-monitor.yml` (the schedule),
`scripts/production-monitor.mjs` (the checks and the issue), `app/api/monitor/route.ts` and
`lib/production-health.ts` (the database checks). Run it by hand from the Actions tab
("Production monitor" → Run workflow). Set `dry_run` to `true` to see the result without
opening, updating or closing the alert issue.

No new paid account. It uses GitHub Actions (free on a public repository), the site's existing
`/api/version` and smoke checks, and the `app_events` error log the app already writes.

## Setup

None. The database checks need no secret (changed 22 Dec 2026): `/api/monitor` tells anyone which
checks pass, by name, and nothing else. Before that they needed `MONITOR_TOKEN` in two places,
it was never set, and for the monitor's first week nothing watched the photo cleanup or failed
grading.

**Recommended: an outside uptime check.** GitHub's schedule is too irregular to be the only
alarm for an outage. A free uptime service, checking every 5 minutes, closes that gap. Add two
checks in its dashboard, alerting your email or phone:

- `https://gradelume.com/api/version`: is the site up.
- `https://gradelume.com/api/monitor?strict=1`: answers 503 when any database
  check fails. The answer is up to a minute old. A classroom-size warning alone does not turn it red.

**Optional: `MONITOR_TOKEN`,** only to read the counts behind a failing check yourself. A random
value of at least 32 characters (`openssl rand -hex 32`), set in Netlify under Site configuration
→ Environment variables, then a new deploy. Without it, read the numbers in Supabase.

Make sure GitHub emails you about issues assigned to you: github.com → Settings →
Notifications → "Participating, @mentions and custom" → Email ticked.

## What each alert means

| Alert | What it means | First thing to do |
| --- | --- | --- |
| Site is not answering | `/api/version` gave no answer or an error, twice. | Open the site. Check Netlify's status and the latest deploy log. |
| Site does not say what it is running | `/api/version` answered without a commit. | Probably a build without `COMMIT_REF`; check the deploy. |
| Live site is not running the latest main | `main` has been ahead of the live site for 30+ minutes. | Netlify deploy failed or is stuck. Check Deploys. Do not tell a teacher it shipped. |
| Live-site smoke checks failed | One of the `scripts/smoke-live.mjs` assertions failed. The detail names which. | Same as a red "Deployed version" run: read the failing line. |
| Nightly photo cleanup | Student photos are more than a day past their deletion date and still stored. The privacy pages promise they are gone. | Supabase → Edge Functions → `purge-expired-uploads` logs. The cron job can say "succeeded" while the function fails. More than 200 due in one day also backs up (it does 200 per run). |
| Nightly scan-result cleanup | AI inputs/outputs are kept past 48 hours. | Check the `purge-scan-payloads` cron job. |
| Nightly error-log cleanup | Error-log rows older than 30 days. | Check the `purge-app-events` cron job. |
| Failed AI runs (last 24h) | 3 or more grading, name-pass, lesson or key-check runs failed in a day. One is often a bad photo the teacher was already told about. | Admin page / `scans` table. Clears on its own once the 24h window holds fewer than 3. |
| Collecting grading when no browser is open | 3 or more times in a day the database asked the site to collect a finished class set and the site never took the request. Until it is put right, a teacher who closes the browser mid-grade has those papers graded again when they return. | The site address inside the `collect-finished-grading` cron job (it must be the current address of the app), then whether the site is up. |
| AI runs stuck in progress | A grading run started 1h to 7 days ago is still "analyzing". Stuck **lesson** runs are listed in the detail but never alert: a phone that drops its connection leaves one behind, and some can only be cleared by hand. | Look at the scan. For lessons, run the admin lesson-orphan sweep. |
| Errors logged by the app (last 24h) | 10 or more rows in `app_events` (browser errors, failed API calls, AI or sync failures). Any signed-in account can write these, and a save conflict from a second device counts, so one is not an outage. | Read the rows in `app_events` (Supabase) for the message and route. |
| AI account out of credit | Every AI run fails until it is topped up. | Add credit at OpenAI, then acknowledge the alert on the admin dashboard. |
| Daily AI spend ceiling reached | All scans are paused until midnight Pacific. | Decide whether the day was real use. The ceiling is on the admin dashboard. Acknowledge the alert. |
| AI runs refused because the spending check failed | The app could not read today's spending, so it refused to start a run rather than spend unchecked. Nothing was charged. | Check Supabase is healthy and that `spend_gate` exists. If teachers can grade again, acknowledge the alert. |
| A classroom close to its size limit | One teacher's classroom is over 12 MB; past 18 MB their saves are refused. | See "Size warning" in `docs/system-map.md` §1.8. Acknowledge the alert once someone owns it. |
| Database checks are not set up | `MONITOR_TOKEN` is set on GitHub but not on Netlify. | Set both or neither. |
| Monitor token rejected | The two `MONITOR_TOKEN` values differ. | Set the same value in both places, redeploy Netlify. |
| Database health check failed | `/api/monitor` answered with an error. | Supabase may be down or paused; check the project dashboard. |

This repository is public, so its issues and run logs are too. For the database checks the
alert names the check and nothing else: no counts, ids, names or error text. To see the numbers,
call the endpoint yourself:

```
curl -H "Authorization: Bearer $MONITOR_TOKEN" https://gradelume.com/api/monitor
```

The thresholds live at the top of `lib/production-health.ts`.

Once Stripe is connected, set the `SMOKE_BILLING_ENABLED` repository variable to `true`
(`docs/connecting-stripe.md`), or the smoke check raises an alert.

## Limits

- GitHub starts scheduled runs late and drops many of them. The schedule asks for 48 runs a day;
  from 14 to 22 Dec 2026 it ran 29 times in all, usually 3 to 11 hours apart and once 19 hours
  apart. **An outage can go unnoticed here for most of a day.** Use the outside uptime check.
- GitHub turns off scheduled workflows in a public repository after **60 days with no commits**.
  It emails a warning first; re-enable from the Actions tab.
- The photo-cleanup check can only notice a broken cleanup once there is a photo due. On
  14 Dec 2026 production had no live uploads.
- This is not a full error tracker. It sees what the app already logs to `app_events`; a crash
  that happens before the logger runs is only caught if it breaks a smoke check. Sentry or
  similar would need an account; nothing here depends on one.
