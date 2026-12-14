# Production monitor

Every 30 minutes, GitHub checks the live site (https://teachersbestfriend.netlify.app) and the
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

## One-time setup (Troy)

The site checks work as soon as this is merged. The database checks need one shared password,
set in two places. Until both are set, the monitor raises a "Database checks are not set up"
alert, on purpose, so the gap cannot be forgotten.

1. Make a random token. In any terminal: `openssl rand -hex 32` (or use a password manager to
   generate 64 random letters and digits). It must be at least 32 characters.
2. **Netlify:** Site configuration → Environment variables → Add a variable. Key
   `MONITOR_TOKEN`, value the token, scopes: all (at least Functions). Then Deploys → Trigger
   deploy → Deploy site, because Netlify only hands a new variable to the next build.
3. **GitHub:** the repository → Settings → Secrets and variables → Actions → New repository
   secret. Name `MONITOR_TOKEN`, same value.
4. Actions → Production monitor → Run workflow. The run should end green with "All checks
   pass." If an alert issue was open for "not set up", it closes on this run.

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
| AI runs stuck in progress | A grading run started 1h to 7 days ago is still "analyzing". Stuck **lesson** runs are listed in the detail but never alert: a phone that drops its connection leaves one behind, and some can only be cleared by hand. | Look at the scan. For lessons, run the admin lesson-orphan sweep. |
| Errors logged by the app (last 24h) | 10 or more rows in `app_events` (browser errors, failed API calls, AI or sync failures). Any signed-in account can write these, and a save conflict from a second device counts, so one is not an outage. | Read the rows in `app_events` (Supabase) for the message and route. |
| Database checks are not set up | `MONITOR_TOKEN` is missing on GitHub, or on Netlify. | The setup above. |
| Monitor token rejected | The two `MONITOR_TOKEN` values differ. | Set the same value in both places, redeploy Netlify. |
| Database health check failed | `/api/monitor` answered with an error. | Supabase may be down or paused; check the project dashboard. |

This repository is public, so its issues and run logs are too. For the database checks the
alert names the check and nothing else: no counts, ids, names or error text. To see the numbers,
call the endpoint yourself:

```
curl -H "Authorization: Bearer $MONITOR_TOKEN" https://teachersbestfriend.netlify.app/api/monitor
```

The thresholds live at the top of `lib/production-health.ts`.

Once Stripe is connected, set the `SMOKE_BILLING_ENABLED` repository variable to `true`
(`docs/connecting-stripe.md`), or the smoke check raises an alert.

## Limits

- GitHub may start a scheduled run late, sometimes by 10-20 minutes, and skips runs when it is
  overloaded. Worst case, an outage is noticed within about an hour.
- GitHub turns off scheduled workflows in a public repository after **60 days with no commits**.
  It emails a warning first; re-enable from the Actions tab.
- The photo-cleanup check can only notice a broken cleanup once there is a photo due. On
  14 Dec 2026 production had no live uploads.
- This is not a full error tracker. It sees what the app already logs to `app_events`; a crash
  that happens before the logger runs is only caught if it breaks a smoke check. Sentry or
  similar would need an account; nothing here depends on one.
