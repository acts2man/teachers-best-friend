# Student data flow

Internal record. Not a published policy page, but the published pages must stay
consistent with it. Update this file whenever a hop, a vendor, or a retention window
changes.

Last verified against the running system: 2026-10-12 (sections 4, 7 and 8 against the code on the PR 1 and PR 2 branches, since merged as #124 and #125). Section 7 re-checked 2026-10-13 against the code on the #128 branch; what #128 changes there is marked "built, not yet live". Section 4 re-checked 2026-10-21 for lesson plans and the DOK grid's cell panel (D2), against the code on its branch -- built, not yet live. Section 4 re-checked 2026-10-27 for the new Math error list and its typed "Other" label, against the code on its branch -- built, not yet live. Section 4 re-checked 2026-10-28 for pre-teach lessons from the class super grid, against the code on its branch -- built, not yet live. Section 4 re-checked 2026-11-03 for three lesson versions per generate and "Add question", against the code on its branch -- built, not yet live. Section 4 re-checked 2026-11-04 for the class-set grading response's `nameSeen` and 3-page grading requests, against the code on its branch -- built, not yet live. Section 4 corrected 2026-11-10 for AI-provider retention: background requests are sent store:false (provider deletes the response ~10 min after finishing), abuse logs up to 30 days, no zero data retention -- built, not yet live. Section 8 re-checked 2026-11-11 for the review follow-ups: the auto-delete is described as "within about 10 minutes" (OpenAI does not state from when), a gone poll (404/410) fails the scan only if it is still analyzing, and the backfill skips in-flight jobs and gives up on a row after 5 failed deletes -- built, not yet live. Section 8 corrected 2026-11-17 for the second review round: every request goes background under ANALYZE_ASYNC=1 ("Requests are sent as background jobs", not "Longer requests"); a note added that requests sent before store:false went live (PR #215, November 2026) were stored at least 30 days; the backfill now cleans up 'analyzing' orphans older than an hour (skipping only recent in-flight jobs) -- built, not yet live. Section 4 re-checked 2026-11-26 for scanning a WRITING test as a class set (PR #218): the `name_strip` pass now runs on writing pages too (to match pages to students, exactly as for a math/reading class set), and each student's essay is scored by the same per-student `writing` request as the one-student path -- no new field reaches the provider; the single-student writing path still reads no name -- built, not yet live. Section 4 re-checked 2026-11-30 for "Reteach this trait" from the writing trait grid (PR #217): the lesson request's note carries only the trait name, the tapped level (and its meaning) and the rubric's description of the trait -- no per-level score counts, no student data -- so content/legal needs no change -- live 2026-11-30 (#217 merged as 1ad6611). Section 4 corrected 2026-11-30 (review round of #217): the sentence that said the published pages list "teacher-authored lesson context" was wrong (they list only the DOK-grid, pre-teach and add-question lesson inputs); the accurate claim is that what is sent is rubric text and a teacher-chosen level, neither student data nor a mastery record; the trait description is now capped at 400 characters (URL and request) against a stray name -- live 2026-11-30. Section 4 re-checked 2026-12-01 for the lesson-planning follow-ups (Ricky, 7 and 13 Nov 2026): (a) "Plan your Next Unit" adds `intent: "nextunit"` and sends only the chosen next-unit standard code(s), grade, framework, modality, duration and the class's common error-type COUNTS (`classCommonErrors`) -- no student name, id, answer or per-student score; and (b) the lesson free-text field becomes an optional "theme or backdrop" capped at 200 characters, no longer pre-filled from a student's misconceptions, still sent as the same `text` field so nothing new reaches the provider -- built, not yet live. Section 4 corrected 2026-12-01 in the review round of #219: the theme/backdrop now rides its OWN `theme` field (not `text`), capped at 200 chars in the browser AND the server, and the prompt calls it a theme/backdrop; the observed-misconception error signal is restored on the one-student "Plan a reteach lesson" and the mastery-level group lesson as the request's own `text` ("Focus: ..."), separate from the theme; the writing-trait note moved to `text` too, leaving the theme box empty; the Next Unit picker is capped at four standards and draws from the class's custom/shared standards; content/legal updated for Plan your Next Unit (Troy approved) -- built, not yet live. Section 4 corrected 2026-12-01 in the second review round of #219: the theme and the focus are two inputs -- the editable **Focus line** (prefilled from the observed misconception, a writing trait's rubric wording, or a reopened plan's saved focus) rides as `text` and is where a name could ride along (as on main), while the theme box is the capped flavour field; a saved plan's `notes` field stores the focus (no new Lesson field), so reopening a plan regenerates with its focus intact and never overflows the 200-char theme cap; the super-grid next-step sentence in all three published pages now says it sends the one standard code the teacher chooses in that cluster, not "up to three"; `content/legal` needs no change claim removed from the Next Unit entry (the pages describe that path now) -- built, not yet live. Section 3 retention re-checked 2026-12-14 against the code on the photo-retention branch (rebased #133): student work photos are deleted 14 days after upload by the nightly purge, and confirming a student's grading deletes nothing -- built, not yet live until that PR merges and its migration is applied. Sections 6 and 7 updated 2026-12-14 for the production monitor (counts only through `/api/monitor`; only failing check names reach GitHub) -- built, not yet live. Section 4 re-checked 2026-12-22 for PDFs in a class scan, which are now opened in the browser and sent as page pictures (each stored picture carries the PDF's hash and page number, no name), against the code on its branch -- built, not yet live. Section 4 corrected 2026-12-22 for roster import: a roster imported from a photo or PDF is sent to the provider to read the names, which this record and two published pages had denied; the Privacy Policy and the Student Data Privacy Commitments now say so (Troy approved). Section 4 re-checked 2026-12-22 for the question and story sent with writing, a lesson's questions solved a second time, and the kinds of mistake in a one-student or group lesson (GRADE-16, 17, 20), against the code on `claude/project-thread-1b2606` -- built, not yet live.

---

## The hops

```
Teacher's browser
  └─(1)─> Netlify (Next.js app)
            ├─(2)─> Supabase Postgres        (rosters, questions, scores, mastery)
            ├─(3)─> Supabase Storage         (uploaded images and PDFs)
            └─(4)─> OpenAI Responses API     (analysis of the uploaded work)
                      └─(5)─> back to the app, then to the teacher
```

Every uploaded page is deleted 14 days after upload by a daily job (6). Confirming a
student's grading does not delete anything sooner.

Metering records a SHA-256 of each uploaded file's bytes (`teacher_uploads.content_sha256`,
carried into `page_charges`) so the same page is never charged twice. It is a hash, not a
copy: it identifies the bytes and cannot be turned back into them, it stays inside Supabase
Postgres, and it is never sent to OpenAI. The charge row outlives the image on purpose --
deleting a photograph must not hand back a page that was already graded -- so a hash of a
page can remain after the page itself is gone.

---

## 1. Browser to application

| Question | Answer |
|---|---|
| What is transmitted | Teacher credentials, roster entries, uploaded files, teacher corrections |
| Encrypted | Yes, TLS |
| Stored here | No. Netlify functions are stateless; nothing persists on the node |
| Retained | Duration of the request |
| Used for training | No |
| Other use | No |
| Deletable | Not applicable, nothing is retained |

Cross-origin writes are rejected by an origin allow-list (`guardOrigin`), and every
request is authenticated against the teacher's Supabase session.

## 2. Application to Postgres

| Question | Answer |
|---|---|
| What is transmitted | Roster labels, question text, answer keys, scores, standards, misconceptions, teacher notes |
| Encrypted | Yes, TLS in transit and at rest on disk |
| Stored here | Yes, this is the system of record |
| Retained | While the account is active; teacher notes may carry an earlier expiry; grading results held for delivery are cleared 48 hours after the scan |
| Used for training | No |
| Other use | No |
| Deletable | Yes, per student, class, assessment, or whole account |
| Backups | Supabase automated backups, purged within the documented backup window |

Row-level security scopes every table to the owning teacher, so one teacher's data is
unreachable from another teacher's session even if the application layer had a bug.

Metering also records, on each scan row, the content hashes it was billed against
(`scans.charge_keys`, matching `teacher_uploads.content_sha256` / `page_charges`). These
are hashes, not copies: they identify the bytes, stay inside Supabase Postgres, and are
never sent to OpenAI. They are stored so "a billable scan has an attributable charge"
stays answerable by query after the upload row is purged.

Each AI request also leaves a SHA-256 of what was sent (`scan_requests.request_key`, 22 Dec
2026), so the same request sent twice at once runs once. It is a hash, not a copy, readable
only by the server, cleared within two hours and deleted with the account. Nothing about what
reaches the AI provider changed.

### Every deploy runs with the full production environment, and its permalink never expires

Netlify keeps a permanent, immutable URL for every deploy
(`https://<deploy-id>--teachersbestfriend.netlify.app`). That URL is a **complete copy of
that build's serverless functions running with the production environment**, which
includes `SUPABASE_SERVICE_ROLE_KEY` — the key that bypasses every row-level-security
policy above. A permalink is therefore a fully usable copy of the app with unrestricted
read/write access to the production database, reachable by anyone who has the link, for
as long as the deploy exists. A stale permalink was used against production for nine days
(see `docs/incident-response.md`).

What contains it: the host guard (`lib/canonical-host.ts`) refuses any production request
whose host is not `CANONICAL_HOST`, so a permalink of any build **from the guard onward**
is inert. For older builds, the database refuses their server key (`lib/app-release.ts`), so
they cannot read or write its tables. That does not cover file storage or account
administration, so deleting old deploys and limiting Netlify's deploy retention remain
necessary for those.

### A class scan in progress (`class_scan_sessions`, 8 Oct 2026)

So a scan started on the phone shows on the computer, the in-progress scan is
saved to the teacher's account: the upload ids of the pages in scan order, where
each student's pile ends, grading progress, the name read off each paper and the
student it was matched to, and which device is grading. No image bytes. Written
only through `/api/scans/session` for the signed-in teacher; RLS own-row policies
on top.

Cleared: by the app the moment the class is saved or the teacher starts over; on
its own after **7 days** (`expires_at`; ignored once expired, deleted by the
nightly `purge-expired-class-scan-sessions` job); and with the account (cascades
from `auth.users`). The phone's local draft remains as a backup and is cleared
the same way.

### Grading results held for delivery (`scans.params`, `scans.result`)

A background analysis stores the request it sent and the result it got back on the
`scans` row, because the job finishes after the request that started it has ended and
`GET /api/analyze/{scanId}` has to have something to hand the teacher when they come
back. For a `responses` scan that result is a transcription of what a child wrote.

Nothing else reads the work in either column -- not a view, not the admin
pages, which select the cost and token columns by name. (One database function,
`request_scan_collection`, reads two settings out of `params`: which kind of request it
was and which test it was for.) They are a delivery buffer, and
they were kept forever: a scan from 11 September still held a student's answers, and
deleting that student in the app left them behind.

**Cleared 48 hours after the scan**, along with `scans.error`, by
`purge-scan-payloads` (step 6). `catalog` scans are exempt: they carry a state's
published standards, not student work. Everything that makes the row a financial
record -- cost, tokens, models, timings, status -- is kept, which is the point: what
survives an account is a receipt, not a copy of a child's work.

**When no browser is open** (22 Dec 2026), the app collects a finished class-set job
itself, asked by the database every minute, so the grading is there when the teacher
comes back (`docs/system-map.md` section 1.6). The same data, in the same place, for the same
48 hours from when the scan started; the AI provider's copy is deleted sooner. It is done only for
a scan in progress the teacher has neither saved nor started over. The name read on each
pile is not stored here either: only which of the teacher's students it could be
(`scan_seen_fits`, student ids), deleted as soon as the teacher's own device has the answers,
or the class is saved or started over, and in any case with the scan in progress above after
7 days. The message between the
database and the app holds a one-use code and a status word, nothing about a student.

### Deleting the whole account

`POST /api/account/delete`, from Settings, confirmed by typing the account's email
address. It cancels any payment subscription first and stops if that fails, removes
every uploaded file through the Storage API, then deletes every row the teacher owns --
profile, classes, students, assessments, questions, evidence, responses, groups,
lessons, resources, custom standards, workspace, support threads, subscription, page
charges -- and finally the sign-in itself.

`scans` is the one exception, and it is deliberate: its `teacher_id` is set to NULL and
its params, result and error are cleared, so the cost of work we already paid for
survives as a row that names nobody. One line goes in the admin audit log recording that
an account on a given plan was deleted, carrying no email and no name.

An admin can run the identical function from the account page for a district's deletion
request (DPA Section 7). An admin "viewing as" a teacher cannot: writes are refused for
the whole of a view-as session, and this is the last place to make an exception.

## 3. Application to Storage

| Question | Answer |
|---|---|
| What is transmitted | Photographs and PDFs of assessments and completed student work |
| Encrypted | Yes, TLS in transit, encrypted at rest |
| Stored here | Bucket `teacher-documents`, private, no public URLs |
| Retained | **14 days from upload**, then deleted by the job in step 6, which runs daily. The job keeps taking batches until none is due, up to about 50 seconds a run (deployed 15 Dec 2026, read back 22 Dec 2026). The repo copy of 22 Dec 2026, once deployed, also removes files older than 14 days that no upload record names. Confirming a student's grading does not delete pages early (photo-retention PR #230, live since 14 Dec 2026, its migration applied the same day). |
| Used for training | No |
| Other use | No |
| Deletable | Yes: immediately by the teacher (deleting the account removes every file; deleting an assessment removes the pages recorded against it, except a page another test or resource still uses (one upload row serves identical files) -- and not the name-area copies a class scan uploads, which no assessment records; deleting a class is not promised here, because class removal does not yet delete exactly the pages of the students it removes), and automatically at 14 days |

Object paths are namespaced by owner (`<teacher id>/<upload id>`) and the bucket is not
public, so a file is reachable only through an authenticated, authorised request.

## 4. Application to OpenAI

This is the hop districts ask about, so it is the most specific.

| Question | Answer |
|---|---|
| What is transmitted | The uploaded work, grade level, subject, the relevant standards, question IDs, and -- where the teacher has uploaded one -- the transcribed text of the shared reading passage |
| Roster import | When a teacher imports a roster from a photo or PDF, that file is sent (`mode: "roster"`) so the names can be read, and is deleted from storage once they are. A spreadsheet, typed or pasted names are read in the browser and not sent |
| What is **not** transmitted | With student work or a lesson plan: the class roster or any student list, teacher name, school name, district name. No student name is sent as text |
| Name read from the image | Single-student mode: no. Whole-class stack scan: yes, by decision on the 28 Sep 2026 call -- a `name_strip` request reads the name off the top 45% of each page (no questions, no answer key, no roster), and the `class_scan` request grades the whole page, so its image may show the name the student wrote; since 4 Nov 2026 it says the name it reads on each student's group of pages in one field (`nameSeen`), used only to check the pages were read as grouped, and it is told to put a name nowhere else. A **writing** test scanned as a class set (PR #218, built, not yet live) uses the same `name_strip` pass to match pages to students; its per-student rubric grading request (`writing`) carries no name as text and no roster, exactly as the one-student writing path does |
| Encrypted | Yes, TLS |
| Stored there | Requests are sent as background jobs with `store: false` (app/api/analyze), so the provider keeps the response only long enough for us to collect the result. Production uses this path (every scan carries a `provider_response_id`) |
| Retained | The provider deletes the background response automatically within ~10 minutes (`store: false`); we also delete it on collect and stamp `scans.provider_deleted_at` (app/api/analyze/[scanId]). Requests sent before `store: false` went live (PR #215, November 2026) were stored by the provider for at least 30 days; the one-time admin backfill is deleting those older copies as well. Separately, abuse-monitoring logs of API traffic may be kept up to 30 days under the API data policy, then deleted. Not used to train models; zero data retention is not enabled |
| Used for training | No. API data is excluded from training by OpenAI's API terms |
| Other use | No |
| Deletable | We delete the provider copy on collect; with `store: false` the provider also deletes it automatically within ~10 min. We cannot recall what has already left, which is why identity is stripped before it does; the abuse-monitoring logs follow the provider's up-to-30-day cycle |

Endpoint: `https://api.openai.com/v1/responses`.

The grading prompts instruct the model not to reproduce student names -- with one
exception, the class-set grading request's `nameSeen` field (below) -- and the
application sends a question ID rather than a student identity. The honest limit,
stated in the published pages too: the image itself is a photograph of a child's work
and may carry a name the student wrote on the page. We minimise identifiers, we do not
claim uploads are anonymous.

### Whole-class stack scan (`class_scan`)

This mode grades a stack of pages from many students in one pass, so something in the
request has to say which page belongs to whom.

**What it used to do (16–17 Sep 2026).** It sent the entire class roster as a list of
names and asked the model to match each page against it. That contradicted the "not
transmitted" row above and three published pages. It shipped without this file being
re-checked, which is the failure this section exists to prevent repeating.

**What it does now.** No roster is sent. `rosterNames` was removed from the accepted
request parameters, so a stale client cannot reintroduce it, and it no longer reaches
`scans.params` either. The model transcribes only the name written on the page it is
already looking at, and matching to a student record happens locally in
`matchRosterStudent()` (`lib/teacher-class-scan.ts`).

**Split identification from grading (18 Sep – 7 Oct 2026, superseded below).** The page was cut in the browser
before anything is uploaded. The top band — `NAME_BAND`, 18% of page height, in
`lib/image-prep.ts` — goes to a `name_strip` request carrying no questions, no answer key
and no roster. Everything below it goes to the `class_scan` request, which is shown no
name and is told which pages belong together, worked out by the app from the strips
(`groupPagesByName`). The bands do not overlap by construction, so a name written on the
boundary cannot ride into the grading request; `bandGeometry` is tested for that.

Matching a transcribed name to a student happens only in the app, in
`matchRosterStudent()`. Neither request is ever sent the roster.

`tests/prompt-separation.test.mjs` asserts this against the prompts the app actually
builds, so an edit that quietly puts a name back into the grading call fails the suite.

**The honest limit that remained.** A name written outside the top band — in a margin, or
partway down the page — stayed in the image sent for grading. The band was a fixed
fraction, not a detector.

**The AI may read student names (28 Sep 2026 call, shipped 7 Oct 2026).** The founders
decided on the 28 Sep call that the AI may read the name a student wrote on their page.
The 18% split was costing more than it protected: on Michael's real class sets (6 and 7
Oct, phone photos) the name pass read **22 names off 172 pages**, because in a phone photo
the Name line sits below the top 18% and children write the name above the line, beside
it or in the margin. The same cut also removed the first question from some graded pages.

What each request carries now:

- **`name_strip`** — the top **45%** of each page (`NAME_AREA` in `lib/image-prep.ts`),
  reduced to 1,400 px on its long edge. Told to look for a handwritten name anywhere near
  the top, including above or beside the Name line and in the margins, and to return the
  name, a confidence and a box around where it is written (used only to show the teacher
  a crop). Still shown **no questions, no answer key and no roster.** Still not billed.
  *12 Oct 2026 (PR 2):* sent as **one request per student pile** the teacher declared
  (one per page when none were declared) instead of twelve strips at a time, with a line
  of text before each image saying its position ("Image at position 0:"). That text
  carries no identity; the change only means a name can no longer be read onto another
  child's pages. Same images, same prompt, more and smaller requests.
- **`class_scan`** — the **whole page**, nothing cut off (`splitForClassScan`). The image
  may show the student's name. The prompt tells the model not to use a name to decide who
  a page belongs to. Grouping is still settled by the app and sent as group numbers.
- *4 Nov 2026, `nameSeen` (Michael's "Story Organizer" set, scan 9df4a4a3):* one
  seven-page request returned the answers on page 6 for the student of page 5 and the
  other way round. The **response** now carries, per group, the name the model reads on
  that group's pages (`nameSeen`, at most 80 characters, empty when none is written); the
  prompt says it is used only to check the pages were read as grouped and that a name
  goes nowhere else. **The request gains nothing**: same images, no roster, no name as
  text. The app compares `nameSeen` with the student the teacher confirmed for the pile
  and the name the `name_strip` pass read, in `pagesMayBelongElsewhere()`
  (`lib/answer-mixups.ts`); when it fits neither, the answers are marked `checkPages` and
  Grade by question says "Answers may belong to another page — check". Nothing is moved
  for the teacher. **`nameSeen` is not stored** (review of #203): the job's stored
  result (`scans.result`, the delivery buffer, section 2) is written without it
  (`withoutNameSeen`, `lib/name-seen.ts`); the teacher's phone gets it once, in the
  reply that finishes the job, and turns it at once into which roster students it
  could be -- student ids, `seenFits` (`withSeenFits`, `lib/answer-mixups.ts`). Only
  those ids ride in the scan in progress (`class_scan_sessions`, deleted when the class
  set is saved; an unsaved one expires after 7 days), and only the yes/no mark reaches the workspace. A read that is not a
  name ("?", "unreadable", "Name:", no letters) counts as none (`usableNameSeen`).
  It is the same kind of value the `name_strip` pass already returns (a name as written,
  matched only in the app). Grading requests also hold at most 3 pages now
  (`GRADE_PAGES_PER_BATCH`, was up to 12): more, smaller requests, same content.
- *12 Oct 2026 (PR 2), multi-part questions:* the worksheet read now also says how many
  separate answers each question asks for (`Question.answerParts`, stored in
  `assessment_questions.answer_parts`). A question with more than one is sent to grading
  with `"parts": N`, and the model is asked to return that many parts. A student whose answer comes back short is asked about **once
  more**: the same student's pages, only the short questions, the same prompt with a
  "second look" line. Nothing new is sent -- no name, no roster, no other student's work.
  Still short goes to Unsure for the teacher.
- **Still never sent:** the class roster or any student list, any name as text, the
  teacher's or school's name. Matching a read name to a student — including the loose
  matching added on 7 Oct (nicknames, a first name alone, misspellings, a surname written
  first) — happens only in the app, in `matchRosterStudent()` / `resolveScannedGroups()`
  (`lib/teacher-class-scan.ts`). `tests/prompt-separation.test.mjs` asserts the roster
  and names stay out of both prompts.

What this changes, stated plainly: a request now holds a student's handwritten name
together with that student's answers (the graded page image). That is the trade the
28 Sep decision made. The exposure is the name the child wrote on their own paper — not
a roster, not a name as text, not linked to a student record by anything in the request.
The published pages were updated in the same change (Privacy Policy "On handwriting" and
section on the AI provider; Student Data Privacy Commitments "On student names" and "What
is sent"). `How We Use AI` and the DPA already state that the photograph may carry a name
the student wrote, and stay accurate.

The writing path (`writing` mode, single student) stopped cutting page 1 on 8 Oct 2026;
see its own section below.

**PDFs (22 Dec 2026).** A PDF added to a class scan is opened in the browser and each page
becomes a picture (`lib/pdf-pages.ts`), which then takes the same two requests as a
photograph: the whole page to grading, the reduced top part to the name read. Nothing new is
sent: the same page used to go to grading as a PDF. What is stored is the page pictures and
their name areas, under the same retention as photographed pages, and not the PDF itself.

**Fallback.** A browser that cannot do the cut, or a PDF it cannot open that was added to one
student's pile, sends the whole file to grading and reads no name from it; the teacher names
that group by hand. That path trades the split for a page with a name on it, so it behaves
exactly as the pre-split scan did. A PDF it cannot open in a whole-stack upload is refused.

### Shared reading passage (`passage`, 19 Sep 2026)

A new mode, checked against this section before it shipped.

**What it sends.** Photographed pages of a story or article from a book, and any
text the teacher typed. It is asked to transcribe, not to answer anything. No
student work, no roster, no names, no answer key. Nothing a student wrote is in
this request: the pages come from a published text, not from a child.

**Why it exists, and what it changes downstream.** The transcribed text is kept
on the assessment (`Assessment.passage`) and travels with every student's
grading from then on (`passageForGrading()` in `lib/prompt-payload.ts`). From
1 Oct 2026 it is also attached to the `assignment` question read for a reading-
comprehension assessment (the `passage` request field, included in the prompt by
`buildPrompt`), so each question is classified against the text it refers to.
That is new content in those requests, so it is named here: it is the story, not
the student -- the same published-text payload already described for grading, now
sent on the read as well. No identifier is added. A comprehension answer cannot be marked honestly without the text
it is about, and the alternative -- attaching the photographed pages to each
student -- would pay to read the same story once per child and send a stack of
images 150 times over instead of once.

**Effect on identity.** None. The passage adds no identifier to any request, and
the grading request carries the same student-free payload it did before. The
`class_scan` prompt now sends `questionsForGrading()` rather than whole question
objects, which is strictly less than it sent before.

**The limit worth stating.** If a teacher photographs a page that happens to
carry a student's handwriting or name, that goes in like any other uploaded
image. This is the same honest limit already recorded above, not a new one.

### ELA writing, scored against a rubric (`writing`, 30 Sep 2026)

A new AI mode, checked against this section before it shipped. It is the one
mode where the model exercises judgment: it scores one student's essay against
the teacher's rubric and suggests a level plus a one-line reason per trait. The
teacher confirms or changes every score before it counts.

**What it sends.** The pages of one student's writing (read together as one
piece), the rubric traits with their descriptors and maximums, the genre, the
grade, and any teacher notes. **What it does not send:** no roster, no student
list, no teacher/school/district name, and no student name as text.

**Name read from the image.** In the one-student path no name is read or asked
for: the app already knows whose work it is. Until 8 Oct 2026 the
app cut the top 18% off the **first** page before upload so the scored essay
carried no name. That cut also removed the first lines of writing on a phone
photo, so since 8 Oct every page is sent whole (per the 28 Sep decision that the
AI may see a name written on the page). The image may therefore show the
student's handwritten name. The prompt tells the model to ignore it and never to
report, guess or reproduce a name.

**Writing as a class set (PR #218, built, not yet live).** A writing test's
"Add student work" can now scan the whole class with the class-set camera —
the same component and flow as a math or reading class set (ScanCamera
mode="class", a pile per student). On that path the app reads the name off each
page with a `name_strip` request to match the pages to students, **exactly the
request the math/reading class set already sends**: the top 45% of each page,
no questions, no answer key, no roster, not billed (the `name_strip` section
above). So a writing class set now reads the handwritten name the same way
every other class set does; **the single-student writing path still reads no
name.** Each matched student's essay is then scored by the SAME per-student
`writing` request as the one-student path — one essay per call, holding only
that student's pages. **Nothing new reaches the provider:** the `writing`
request carries what it always did (the pages, grade, subject, framework,
assessmentId, teacher notes, and the opaque `studentId` the server uses only to
check the student is in this assessment's class — it is never put in the
prompt), and matching to a student record still happens only in the app
(`resolveScannedGroups`/`matchRosterStudent`). The roster and any name as text
are still never sent.

**The trade-off, stated plainly.** Rubric scoring is the one mode where the model
exercises judgment, and the original reason for the cut was that a name could
bias that judgment. The teacher confirms or changes every suggested score
before it counts, which is the safeguard that remains.

**Effect on retention.** None new. A `writing` scan is a `responses`-style
scan for retention: its `scans.params`/`scans.result` are the delivery buffer
cleared 48 hours after the scan (step 6), and the pages follow the same Storage
retention (14 days from upload) as every other student upload.

### Grading asks for three more things per answer (8 Oct 2026)

`responses` and `class_scan` now also return, per answer: the final answer in
normalized form (for grouping in Grade by question), an approximate box where
the answer sits on the page (for a cropped photo), and for a wrong answer a
suggested error type from the subject's list (for the teacher to approve). The
request carries nothing new: the same pages, questions and key as before, plus
the subject's list of error-type names. No identity is added. Credit is still
not asked for.

Since 22 Dec 2026 they also return how each answer looks on the page (`mark`: normal, light,
rubbed out, crossed out or none), so an answer the student took back goes to the teacher. The
request carries nothing new, and `mark` is used once and not stored in the workspace.

The verdicts are now match / blank / other / **unsure**, under stricter rules
written into both prompts (`VERDICT_RULES` in `lib/analyze-shared.ts`): "blank"
only when there is no writing or mark of any kind, "unsure" whenever the answer
cannot be read or the model is not confident, and a response for every
question. A question the model leaves out, or a "match" whose value provably
differs from the key, is treated as unsure, and unsure answers are never
scored; the teacher decides each one. This changes instructions only. The
request carries no new data and no identity.

**The question and story (22 Dec 2026, GRADE-20, Troy approved; built, not yet live).** A
writing test can hold the question students answered and the story it is about, in the test's
`passage` (`lib/writing-source.ts`). Both go with each `writing` request, at most 40,000
characters of story (`sourceForWriting`). They are the teacher's material, not student work.
A test with neither sends what it always did, except that response writing is now called
response, not informational, writing.

### Checking an answer key the app worked out (`key_check`, 8 Oct 2026)

A new AI mode, checked against this section before it shipped.

**What it sends.** The teacher's blank worksheet pages (`assignmentUploadIds` --
never `uploadIds`, which also collects scanned student pages) and the question
text as the worksheet read produced it. Not the answers the app worked out (the
point is an independent second solve), not student work, no roster, no student
name, no teacher or school name.

**Why it exists.** When no key is uploaded the worksheet read works the key
out, and on Ricky's Algebra 2 test it got 2-5 of 15 wrong on every read. The
second solve's disagreements are shown to the teacher to settle before the key
can be confirmed. Free to the teacher (`FREE_MODES` in `lib/page-ledger.ts`).

**Effect on identity.** None: no student data is in the request.

**A math lesson's questions, solved again (22 Dec 2026, GRADE-17, Troy approved; built, not
yet live).** The same mode with `problems`: the practice and exit questions of the lesson the AI
just wrote (or the one question "Add question" wrote), without its printed answers, plus the
grade and subject. No assessment, no page and no student work. The questions are the AI's own
words; a name could be in them only if the teacher typed one in the theme or Focus box and the
AI reused it. What came back is saved beside each question (`check`) in the teacher's lesson.

### Lesson plans (`lesson`), and lessons planned from the DOK grid (21 Oct 2026)

A lesson request carries no student work. It sends the standard (its catalog
entry), the grade, framework, duration, modality, the next step it is for
(`intent`), and the free-text `text` field as data.

*13 Nov 2026 (Ricky, review of #218 follow-ups; built, not yet live), as
corrected across the review rounds of #219:* there are now two separate
free-text inputs.

- An optional **theme or backdrop** ("Would you like to add a theme or backdrop
  to your lesson plan?", e.g. "space adventure"), in its **own `theme` field**
  -- never `text` -- capped at **200 characters in the browser AND on the
  server** (`analyzeInput.theme = z.string().max(200)`, and `lessonRequestBase`
  also cuts it to 200). The prompt labels it a theme/backdrop, never "teacher
  notes". The theme box is **never pre-filled**.
- An editable **Focus line**, shown above the theme box on the paths that carry
  a gap to target: the one-student "Plan a reteach lesson" (`?student=`), the
  mastery-level group lesson (`?students=&intent=`), the writing-trait reteach
  (`?trait=`), and any reopened saved plan (`?lesson=`). It is **prefilled** --
  from the students' observed misconception on that standard, the writing
  trait's rubric wording, or a reopened plan's saved focus -- and the teacher
  edits it, exactly as main let them edit the notes box before sending. It rides
  as the request's own **`text`**, separate from the theme.

Because the Focus line is teacher-typed and teacher-editable free text -- and
the observed misconception it is seeded with is the misconception recorded on a
student's wrong answer -- **`text` is the free-text path a name could ride along
in**, exactly as on main (where that same misconception sat in the notes box and
was sent as `text`). It is not bounded to 200 characters (a trait's rubric
wording alone can run to ~450); the theme box, not the focus, is the capped one.
A teacher could type a name into either box, as into any free-text field.

A **saved plan's single `notes` field stores the focus** (the gap), as it always
has -- not the theme, which is ephemeral. Reopening a plan (`?lesson=`) loads
those notes into the Focus line and leaves the theme empty; if a plan saved no
focus, the Focus line is rebuilt from its `studentIds` + `assessmentId` so it
still regenerates aimed at the gap. **No new persisted Lesson field.**

*5 Nov 2026 (review of #199):* each of a Generate's three requests also carries
`lessonRun`, a random id that ties them together for billing (one credit per
Generate; a failed one is refunded, `lib/lesson-billing.ts`). It is stored with
the scan's params on our side and is **not** part of the prompt: nothing new
reaches the AI provider.

**A lesson for one student or a group (22 Dec 2026, GRADE-16, Troy approved; built, not yet
live)** also sends `mistakes`: the error types the teacher confirmed on those students' answers
for that one standard on that one test, as names from the fixed lists, at most five
(`studentMistakes`). No count, name, id, score or answer, and nothing that says the lesson is
for one student. "Other" is left out altogether, and `buildPrompt` drops any name not on a list.
DOK-grid, cluster and next-unit lessons send the class counts below instead, never both.

**Added by the DOK grid's cell panel (D2):** a lesson planned from a cell of a
test's DOK grid also sends

- `dok`: the Webb DOK level(s) to pitch it at, numbers 1–4; and
- `errorTypes`: the error types the teacher tagged on that standard's answers
  at those levels, as **names from the fixed lists in `lib/error-types.ts` and
  counts** ("Sign Error", 5) -- worked out by `lessonFocus` in
  `lib/teacher-class-analysis.ts`.

`buildPrompt` drops any name that is not on a list, so no free text can ride
along. No student name, id, answer or wrong-answer text is sent: the panel
shows the class's most common wrong answers to the teacher, but they are never
part of the request. The counts are a class-level aggregate on one standard;
they carry no identity. The published pages say so (how-we-use-ai, privacy §8,
student-data-privacy "What is sent").

The grading prompt's error-type suggestion now also covers ELA (Michael's
reading and writing lists, 20 Oct 2026): the request carries the list for the
test's ELA area -- names only, as it already did for math.

**Ricky's new Math list (24 Oct 2026, built, not yet live):** the Math list
ends with "Other", where the teacher types their own label (stored on the
answer as "Other: <label>"). That label is the teacher's free text, so it
never reaches OpenAI: the grading prompt's suggestion list leaves "Other" out
(`suggestableErrorTypes`), and `lessonFocus` counts every typed label as plain
"Other" (`errorTypeForAi`) -- the request carries `{ name: "Other", count }`,
a fixed-list name like the rest. `buildPrompt` still drops any name not on a
list, so a typed label that slipped through would be dropped there too. The
label is shown only to the teacher, in the grading screen and the panels.

**Next-step lessons from the class super grid (PR #219, 1 Dec 2026, built, not
yet live) -- REPLACES the pre-teach button below:** tapping a super-grid box
shows the level's next step (Reteach / Offer targeted practice / Offer optional
reinforcement / Offer extension activity) and plans a `lesson` request with that
step's intent (not "preteach") for ONE standard: the cluster's weakest graded
standard at that DOK by default, or the one the teacher picks. It carries the
`cluster` key, `dok`, that one standard code and the class's `errorTypes`
counts -- no `alsoStandards`, never a student name, id, answer or score. The
published pages describe it that way. The old `?intent=preteach` path below
still works if an old link is opened (it can send up to three codes); no button
in the app links to it any more.

**(Replaced by the next-step lesson above.) Pre-teach lessons from the class super grid (28 Oct 2026, built, not yet
live; design step 5 of docs/design/super-grids.md):** "Plan a pre-teach
lesson" in a super-grid cell's panel opens the lesson builder for the cell's
weakest standard. The request is a `lesson` request with `intent: "preteach"`
and carries, besides what every lesson request carries (the standard's
catalog entry, grade, framework, duration, modality, the teacher's notes):

- `cluster`: the cluster's key ("7.RP"). The server turns it back into a
  label from its own catalog (`clusterOf`/`clusterLabel` on the standard) and
  drops it if it does not match -- so no text from the request reaches the
  prompt through it;
- `alsoStandards`: the cell's next weakest standard codes -- two at most, so
  three in all with the lesson's own standard (the schema caps it at three), each
  dropped unless the catalog has it for that grade and framework (the prompt
  gets the catalog's code and title);
- `dok`: the cell's DOK level, a number 1–4;
- `errorTypes`: the error types tagged on the cell's answers across the class's
  tests this school year, as fixed-list names and counts -- a typed "Other: x"
  only as "Other" (`preteachFocus` in `lib/super-grid.ts`); `buildPrompt`
  still drops any name not on a list.

It never carries a student name, id, answer, wrong-answer text, score or
roster: the counts are a class-level aggregate over one cluster at one DOK.
The published pages say so (how-we-use-ai "What is sent", privacy §8,
student-data-privacy "What is sent").

**Plan your Next Unit (Ricky, 13 Nov 2026, built, not yet live):** "Plan your
Next Unit" on Lesson Planning builds a lesson for one or more standards the
class has **not been tested on yet** (chosen from the catalog), aimed at
heading off the mistakes it has made most often on the standards it HAS been
tested on. The request is an ordinary `lesson` request with `intent:
"nextunit"` and carries, besides what every lesson request carries (the
standard's catalog entry, grade, framework, duration, modality, the optional
`theme` field):

- `alsoStandards`: the other next-unit standard codes the teacher picked -- the
  picker caps the whole selection at **four standards** (the UI disables further
  ticks and says so), so **three at most** here, four in all with the lesson's
  own standard (the schema caps `alsoStandards` at three), each dropped unless
  the catalog has it for that grade and framework (the prompt gets the catalog's
  code and title). The picker's source is the class's catalog -- built-in plus
  the class's **custom and shared** standards for its grade and framework
  (`catalogFor`), so a grade 9-12 class with only custom/shared standards still
  has a next unit to plan; and
- `errorTypes`: the class's most common error types across EVERY standard on
  its super grid, as fixed-list names and counts (`classCommonErrors` in
  `lib/super-grid.ts`) -- a typed "Other: x" only as "Other". `buildPrompt`
  drops any name not on a list, so no free text rides along.

It never carries a student name, id, answer, wrong-answer text, score or
roster: the counts are a class-level aggregate, the same kind the DOK-grid and
pre-teach lessons already send. When the class has no tagged error types yet,
`errorTypes` is empty and the lesson is generated without that aim (the UI says
so). It is the same credit as any lesson (full + flow versions, one `lessonRun`,
the billing path of every Generate). The three published pages now describe
this path explicitly (a "When you plan your next unit, …" line in how-we-use-ai
"What is sent", privacy §8 and student-data-privacy "What is sent"), added in the
review of #219 with Troy's approval.

**Reteach a writing trait, from the writing trait grid (Michael, 11 Nov 2026;
review of #217, built, not yet live):** "Reteach this trait" in a writing
trait-grid cell opens the lesson builder for that trait's standard with
`intent: "reteach"`. The request is an ordinary `lesson` request and carries,
besides what every lesson request carries (the standard's catalog entry, grade,
framework, duration, modality), a teacher-note built from the trait only
(`writingTraitReteachNote` in `lib/teacher-lessons.ts`):

- the trait NAME (rubric text);
- the LEVEL the teacher tapped, its max, and that level's plain-language band
  label (Beginning/Approaching/Proficient/Exceeding, from the 0–4 cuts); and
- the rubric's own DESCRIPTION of that trait (`RubricDimension.descriptor`,
  rubric text the teacher wrote or the default rubric supplies).

It carries **no per-level score counts** (an earlier build put "2 at level 1,
0 at level 2 …" in the note; removed in the review of #217 because
`content/legal/how-we-use-ai.md` promises no mastery records are sent, only
counts of common error types), and no student name, id, answer, writing or
roster. Everything in the note is rubric text plus the teacher-chosen level;
neither is student data nor a mastery record. The grid computes the per-level
counts only to colour the boxes and list the students in the tapped cell
locally; none of that leaves the browser in the request. So this request sits
within what the published pages already promise -- rubric text and a chosen
level, the same kind of teacher-authored input the DOK-grid, pre-teach and
add-question lesson flows already send -- and `content/legal/` needs no change.
(The published pages are not relied on to list "teacher-authored lesson
context" as a category; they do not. The claim here is narrower: what is sent
is rubric text and a level, which are not student data.)

One low risk is worth naming: the rubric's trait DESCRIPTION is free text a
teacher typed or that was read off a photographed rubric, so it could in a rare
case contain a name. It is capped at 400 characters both on the way into the
URL (the grid) and on the way into the request (the planner's
`parseTraitReteach`), which bounds how much of a stray name could ride along;
every built-in rubric descriptor is well under that.

**Three versions per generate, and "Add question" (Ricky, 27 Oct 2026, built,
not yet live):** one generate now sends three `lesson` requests side by side
-- the full lesson (`lessonPart: "full"`) in the chosen teaching approach, and
the lesson flow alone (`lessonPart: "flow"`) in the other two. Each carries
exactly what a lesson request already carried (the standard's catalog entry,
grade, framework, duration, the approach, the focus, the teacher's notes);
nothing new about students. "Add question" sends one more `lesson` request
(`lessonPart: "question"`, `section`) with the same, plus `existing`: the
text of that section's questions in the lesson on screen -- lesson text the
AI wrote and the teacher may have edited, so a new question does not repeat
them (at most 20, each at most 600 characters). That is teacher-reviewed
lesson content, like the notes, not student work; it never holds a student's
answer or name unless the teacher typed one into a question. The
how-we-use-ai page says so.

## 5. Results back to the teacher

Returned scores, standards, and misconceptions are written to Postgres against the
internal student record, which is where the teacher's chosen label is reattached. The
teacher reviews and confirms before anything counts as final.

## 6. The deletion jobs

| Item | Detail |
|---|---|
| What | `purge-expired-uploads` Supabase edge function |
| Schedule | Daily at 09:00 UTC, via `pg_cron` calling the function over `pg_net` |
| Who may start it | Only the job, with a secret of its own kept in Supabase Vault (`20261222160000`); any other call is refused before anything is read |
| Scope | `teacher_uploads` and the legacy `uploads` table |
| Method | Supabase Storage API, so the stored file is removed, not just its database row |
| Failure behaviour | A row is only marked purged after its file is confirmed deleted, so a failed run retries on the next night rather than reporting work as gone while it is still there |

| Item | Detail |
|---|---|
| What | `public.purge_scan_payloads()` |
| Schedule | Daily at 09:45 UTC, via `pg_cron` |
| Scope | `scans.params`, `scans.result` and `scans.error`, on rows older than 48 hours, every stage except `catalog` |
| Method | Plain SQL `UPDATE ... SET NULL`; no storage involved |
| Failure behaviour | Nothing to mark and nothing to half-do -- a failed run clears the same rows on the next night |

**Watched (built 22 Dec 2026, not yet live).** From 14 Dec the monitor watched only the site:
its database checks waited for a secret that was never set. Without needing one, it now
(`docs/production-monitor.md`) checks several times a day that these jobs actually did their work:
no photo more than 26 hours past its deletion date, no scan payload past 74 hours, no
`app_events` row past 32 days. It reads counts through `GET /api/monitor` with the service
role (without a token the route answers only which checks pass); nothing it reads or sends is student data, and only the name of a failing check is
published (to a GitHub issue on this public repository).

**Why an edge function rather than SQL.** Postgres blocks direct `DELETE` against
`storage.objects`. The documented escape hatch removes the metadata row but leaves the
file orphaned in the bucket, which would satisfy the audit trail while failing the
actual promise. The edge function goes through the Storage API instead.

---

## 7. Error and AI-failure log (`app_events`, #124, merged and live)

What goes wrong in a teacher's browser or in an AI call is written to `public.app_events`:
event type, route template (`/assessments`, ids replaced by `:id`, no query string),
viewport, device class, browser family, build commit, and an error message and stack with
quoted text, emails and long numbers stripped (`scrubEventText` / `scrubStack` in
`lib/app-events.ts`). AI failures carry the mode, model, effort, failure kind and token
counts -- never the prompt, the pages or the output.

Tightened in #128 (built, not yet live): a message keeps only error vocabulary and
code-shaped words; a stack keeps only lines that parse as real code-location frames, with
any page URL in them reduced to its route template (build output under `/_next/`,
`/.next/`, `/.netlify/` and `node_modules` keeps its hashed file name -- a deliberate
choice, since that is where the useful part of a stack is); and an event's `detail` takes
`mode`, `kind` and `effort` only from the app's own fixed lists. One channel remains by
nature: a function name in a stack frame is kept as written, so code that named a function
after data (a computed property name) would show it. The app's code does not do that. **No student name or answer is part
of any event**, by construction: the fields are fixed and free text is scrubbed in the
browser and again on the server.

| Item | Detail |
|---|---|
| Who can write | The signed-in teacher, for themselves only (RLS); the server, for AI failures |
| Who can read | The service role only. A teacher reads none. |
| Retained | 30 days, deleted by the `purge-app-events` cron job |
| Rate limit | 25 events per page load in the browser; 40 per session and 200 per teacher per 10 minutes in the database |
| Watched | Built 22 Dec 2026, not yet live: the production monitor counts events per type in the last 24 hours and raises an alert at 10. Only the count and the event types reach `/api/monitor`, and only the check's name reaches GitHub. |

## 8. Regression fixtures (`regression-fixtures` bucket, PR 1, 12 Oct 2026; NOT YET LIVE)

**This is an exception to the 14-day image window, and it must not be used until the
four published pages say so.** Copies of an assessment's photos (whole pages and the
name-area strips) can be kept in a private bucket, with the teacher-confirmed results in
`regression_cases`, to replay real cases after every AI change. Copying refuses any
assessment that is not on `regression_fixture_allowlist`, whose row records the teacher's
agreement for that assessment.

| Item | Detail |
|---|---|
| Who can read | The service role only (no storage policy for anyone else). Results are readable by accounts on `regression_admins`. |
| Retained | Until the set is revoked (the replay page's revoke action deletes the files, then the allow-list row, which cascades to fixtures and cases), the teacher presses "delete my workspace data" (`deleteAllDocuments` removes every fixture file in the teacher's folder of the bucket and withdraws every allow-list row, which cascades to fixtures and cases), or the teacher's account is deleted (`purgeTeacherDocuments` removes the files; the rows go with the account) |
| Purge | Not touched by `purge-expired-uploads`: the copies are not `teacher_uploads` rows, and the function skips the bucket by name |
| Sent to OpenAI | The same pages and prompts a teacher's scan sends, when an admin runs the replay |
| Also held | `regression_cases.expected` (roster names for matching, the confirmed answers and credits, the questions and key), `regression_run_cases.state` (what each replay read: names and answers), and `regression_run_cases.metrics`, which since 14 Oct 2026 holds the read and expected text of the answers the scorer lists for a human check or as missing parts. The replay page shows that text to `regression_admins`. Same lifetime as the copies; readable by the service role and, for run results, by `regression_admins`. |

Before the first assessment is allow-listed, one of these has to be true:
1. the four published pages (Privacy Policy, Student Data Privacy Commitments, How We Use
   AI, DPA) describe this opt-in retention and who agrees to it -- a teacher's agreement
   may not be enough for a school's students; or
2. only synthetic sets are allow-listed (papers written by a founder for testing, with
   invented names), which hold no student data.

---

## Payment

Billing is handled by the payment processor named in the Privacy Policy. Card details
do not reach our systems; we store a customer reference, plan, and status. No student
data is involved in this path.

---

## Things to re-check when the system changes

- Adding a new vendor that touches student data means updating the subprocessor table
  in the Data Processing Addendum and giving districts notice.
- Changing the retention window means updating four published pages: Privacy Policy,
  Student Data Privacy Commitments, How We Use AI, and the Data Processing Addendum.
  They currently all say deleted automatically 14 days after upload, all at once on
  deleting the account, and the recorded pages on deleting an assessment. Confirming grading deletes
  nothing early, and none of the pages may say it does (`tests/photo-retention.test.mjs`).
- Changing the AI provider or model means re-checking the training and retention terms
  before the change ships, not after.
- **Adding or changing an AI mode means re-reading section 4 before it ships.** A new
  mode decides for itself what goes in the prompt. `class_scan` added a roster to the
  payload and silently falsified four pages for a day. If a prompt gains a new field,
  ask what identity it carries.
- Any change to what reaches the provider means updating the same four published pages
  listed above, and the "last verified" date at the top of this file.
- **A deploy permalink carries the production service key and never expires on its own.**
  Keep Netlify's deploy retention limited, delete deploys that no longer need to exist,
  and keep `CANONICAL_HOST` set so the host guard makes new permalinks inert. The guard
  protects builds from itself onward only; the database refuses older ones its tables, but
  only deleting them also shuts them out of file storage and accounts.
- **Adding a column that holds what a teacher or a student produced means deciding
  when it is cleared, in the same change.** `scans.result` was added so a background
  job could be collected and then kept a child's answers indefinitely, because nothing
  in the change that added it was responsible for the other end of its life.
