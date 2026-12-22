# Incident response plan

One page, on purpose. If student information may have been exposed, this is what
happens and who does it.

Last reviewed: 2026-12-22 (outage and restore section added; the owners below are still blank).

> Fill in the names and phone numbers below before launch. A plan with blank owners is
> not a plan.

---

## Roles

| Role | Who | Reachable at |
|---|---|---|
| Incident lead — decides, coordinates, owns the timeline | [NAME] | [PHONE / EMAIL] |
| Technical responder — investigates and contains | [NAME] | [PHONE / EMAIL] |
| Communications — talks to schools and users | [NAME] | [PHONE / EMAIL] |
| Legal counsel — notification obligations | [FIRM / ATTORNEY] | [PHONE / EMAIL] |

Anyone who notices a problem can start this. You do not need permission to raise an
incident, and raising one that turns out to be nothing carries no penalty.

---

## What counts as an incident

- Student work or student information visible to the wrong account
- Credentials, API keys, or the service role key exposed or suspected exposed
- Unauthorised access to the database, storage bucket, or admin dashboard
- A vendor tells us they had a breach affecting our data
- Uploaded work that should have been deleted is found to still exist
- Any report from a teacher that they can see another teacher's students

---

## The first hour

1. **Write down the time** and what was observed. Start a running log; every later
   step appends to it.
2. **Tell the incident lead.** If unreachable within 15 minutes, escalate to whoever
   is reachable and proceed.
3. **Contain before investigating.** Revoke the exposed credential, disable the
   affected account, or take the affected surface offline. A brief outage is cheaper
   than continued exposure.
4. **Preserve evidence.** Do not delete logs, rows, or storage objects while working.
   Snapshot first. Deleting the evidence makes the next steps guesswork.

---

## Then

5. **Establish scope.** Which students, which teachers, which districts, what data,
   over what window. Use the audit log (`admin_audit_log`), Supabase logs, and storage
   access logs. Write down what you checked, including the checks that came back clean.
6. **Fix the cause**, not just the symptom. Ship the fix, then confirm from the
   outside that the hole is closed.
7. **Decide on notification with counsel.** Student data triggers obligations that
   vary by state and by district contract. The Data Processing Addendum commits us to
   telling an affected district within its stated notice period of determining an
   incident occurred, so the clock starts at determination, not at resolution.
8. **Notify.** Districts first where a contract requires it, then affected teachers.
   Say what happened, what data was involved, what we did, and what they should do.
   Do not speculate and do not minimise.
9. **Write the postmortem** within a week: timeline, cause, what made it possible,
   what changed so it cannot recur. Blame the system, not the person.

---

## The app is down, or records are damaged

This is a different event from exposure: nobody saw anything they should not, but teachers
cannot work or their records are wrong. The incident lead owns it too.

| What you see | Look here first | What usually helps |
|---|---|---|
| The site does not load | Netlify: latest deploy and status page | Publish the previous deploy in Netlify, but only one whose code sends `x-app-release` (`lib/app-release.ts`): the database refuses older ones. Only a production deploy: a preview has no working database address |
| It loads, but classrooms do not open or save | Supabase: project health, then `/api/monitor` | If a query is stuck, restart the database. The app reconnects by itself |
| Grading fails for everyone | OpenAI: balance, limits and status page | Add credit or raise the limit. A failed run is not charged to the teacher |
| Grading says "We couldn't start this just now" for everyone | Admin dashboard: the spending check failed. Then Supabase: logs for `spend_gate` | Run `20260921222500` again, then the `spend_gate` block of `20261222004031`, then the `revoke` and `grant` lines for `spend_gate` in `20260921215639`. Without the second the ceilings are looser; without the third any signed-in account can call it (tried on a copy 2026-12-22: same function, same access) |
| Grading is paused for everyone | Admin dashboard: daily spend ceiling | Decide whether the day was real use before raising it |
| Records are missing or wrong | **Stop. Change nothing.** Write down the time it started | Restore, below |

**Tell teachers** when it has lasted 30 minutes, or at once if saved work may be lost.

### Restoring the database

Supabase takes one backup a day, at about 13:00 UTC, and keeps seven. Checked 2026-12-22: the
last seven completed. Three consequences:

- **Up to 24 hours of teachers' work can be lost.** Point-in-time recovery, which narrows that
  to minutes, is a paid add-on and is off.
- **Backups hold the database, not the files.** A restored database can name photos that have
  since been deleted. Photos deleted on schedule must stay deleted; do not bring them back.
- **A backup brings back what has been deleted since:** accounts, classes, students and photo
  records. We promised those deletions, so every restore ends by making them again (step 6).

**Rescue one teacher, or look before deciding. This is the usual route.**

1. Write down when the damage began. Start the copy straight away from the last backup before
   it: only seven are kept, and the good one can expire while you investigate.
2. Restore into a **new** project (Supabase: Database, Backups, Restore to a new project). As soon
   as it is ready, turn off its scheduled jobs (`pg_cron`) and outside calls (`pg_net`), before
   anything else. The copy holds every student record: only the incident lead and the technical
   responder get access, and nothing in it expires by itself.
3. Compare the copy with production: classes, students, tests, answers.
4. Copy back only that teacher's rows. Have them close the app on every device first. Copy in one
   transaction and raise `teacher_workspaces.revision` in it: an open tab holding the damaged
   classroom would otherwise save and delete the rows again. Leave out anything they had deleted
   on purpose. Then they reload.
5. **Delete the copy** when the teacher confirms, and within 7 days at the latest. Log it.

**Put all of production back. Last resort: everyone is affected, and the incident lead says go.**
It takes the app offline and loses everything saved since the backup.

6. **Before restoring,** save two lists somewhere outside the database, because the restore wipes
   both: every account, class, student and test deleted since the backup, and the storage path of
   every photo uploaded since it. **After restoring, and before teachers return:**
   - delete the first list again;
   - delete the photos on the second list. The restored database does not know they exist, so
     the nightly cleanup never will. Ask Supabase support to confirm the way to do this;
   - check that old copies of the app are still shut out:
     `select rolconfig from pg_roles where rolname = 'authenticator'` must name
     `require_current_app_release`. If not, run migration `20261222130000` again;
   - run every nightly cleanup on production once: photos, scan results, error log, expired
     notes, expired scan sessions.

**What has been tested.** On 2026-12-22 a copy of this schema with made-up records was dumped
and restored on a lab Postgres: no errors, and 60 classrooms read back identical. **Supabase's
own restore has never been tried.** Do it once into a new project before launch, then delete
that project.

---

## Standing commitments these steps exist to keep

- Notify an affected district without unreasonable delay, and in any event within the
  period stated in the Data Processing Addendum.
- Cooperate with the district's own investigation and notification duties.
- Do not push our share of notification cost onto a district for an incident that
  arose in our systems.

---

## Recorded incidents

### 2026-09-22 — a deploy permalink served production for nine days

**What happened.** A pilot teacher (Ricky) was using
`https://6aa86be8b9484a000816ae63--teachersbestfriend.netlify.app`, a Netlify deploy
permalink of a build from 2026-09-14. A deploy permalink is a complete, permanently
reachable copy of that build's serverless functions running with the production
environment, `SUPABASE_SERVICE_ROLE_KEY` included, so it read and wrote the production
database with the service role. The build predated the page ledger, so its scans charged
nothing. Proven side by side before the permalink was deleted: on the old copy
`GET /api/version` → 404 and `POST /api/scans/reserve` → 404 (both routes postdate that
build) while `GET /login` → 200 (fully usable); on the real site `/api/version` reported
the live commit and `/api/scans/reserve` → 401. The result was **25 scans on 2026-09-22
with no `spend_gate`, no `charge_pages` row, no `content_sha256`, and no build stamp**.
Production itself was always correct: one scan run on the real site the same day was
stamped, hashed, counted, and metered as expected.

**Cause.** A permalink is same-origin with itself, so `guardOrigin()` — which trusted the
request's own forwarded host — passed every check inside it. And the charge lived in the
route, so a build that did not call `charge_pages` (an old copy is exactly that) got free
scans.

**What changed so it cannot recur.**
- **Host guard** (`lib/canonical-host.ts`): in the production deploy context, any request
  whose host is not `CANONICAL_HOST` is refused server-side and redirected client-side.
  This makes a permalink of any build from the guard onward inert. It cannot reach into
  permalinks of older builds.
- **The charge moved into the database.** `create_scan` now performs the page charge as it
  opens the scan row, in one transaction, so a scan cannot exist uncharged regardless of
  which copy of the app calls it (`supabase/migrations/20260923230158_...`). Proven by
  `supabase/checks/pages-charged.sql`.
- **Uploads must carry their content hash** (`teacher_uploads_require_hash` trigger),
  proven by `supabase/checks/uploads-hashed.sql`.
- **Deploy retention limited** and the offending permalink deleted (it now 404s
  everywhere). The host guard contains new permalinks; deletion and retention are what
  contain the ones that predate it.

**The 25 uncounted scans — decision: leave them, do not backfill charges.** They are on
a comped beta plan (5,000-scan quota), so nothing reconciles against a bill either way;
they were caused by our leaked permalink, not by the teacher's own usage, so retroactively
charging his meter would bill him for our mistake; and their uploads carry null
`content_sha256`, so there is no real ledger key to charge against — a backfill would be
synthetic. The metering invariant is forward-looking (prevent recurrence), so
`pages-charged.sql` and `uploads-hashed.sql` start their window at 2026-09-23 and exclude
this date range by construction, with a comment saying why. The scans remain in the raw
cost log, correctly attributed for cost.

---

## Useful in a hurry

- Audit trail of admin actions: `admin_audit_log`
- Impersonation sessions, who viewed which account and when:
  `impersonation_sessions`
- Uploads and their deletion state: `teacher_uploads` (`expires_at`, `purged_at`)
- Deletion job history: `cron.job_run_details`
- Revoke an admin or app manager: `admin_set_admin`, `admin_set_app_manager`
- Stop a teacher's AI scans: set the account to Suspended (`admin_set_status`). To shut it out as
  well, set it to Deactivated: sign-in is refused and open sessions end. A page already open can
  last up to an hour. A paid plan keeps charging until it is cancelled in Stripe.
- An administrator lost the phone that shows their sign-in codes: make sure it really is them (call
  a number you already have), then in the Supabase SQL editor run
  `delete from auth.mfa_factors where user_id = (select id from auth.users where email = lower('...'));`
  It must say one row was deleted. They sign in with their password and set it up again at `/two-step`.
- Everything fails at once with `OLD_APP_COPY` in the logs: the running app is older than the
  database accepts, because a deploy without `lib/app-release.ts` was published again. Publish a
  newer one. If that cannot be done, open the check until it can:
  `alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';`
  While it is open, every old copy of the app can use the server key again, so close it the
  same day (run migration `20261222130000` again).
- A copy of the app at the wrong address (a deploy permalink): confirm `CANONICAL_HOST`
  is set on production, delete the offending deploy in the Netlify dashboard (a deleted
  permalink 404s everywhere), and check `scans.build_ref_start` / `content_sha256` to
  scope what a stale build touched.

Security reports from outside should reach [SECURITY CONTACT EMAIL], which is
published in the Privacy Policy, Terms of Service, and Data Processing Addendum.
