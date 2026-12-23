# System map

**Read this before changing anything. Update it in the same PR when behaviour changes.**

Last verified against the code: **2026-10-14, `main` at `831aa25`** (#134 merged); "Sign-in, email links and password reset" (reset-link routing) and "Account emails" written 2026-12-22 against `claude/project-thread-bmgupy`; the send-auth-email function, the hook and the Auth settings in it are live on production since 22 Dec 16:13 UTC, the app-side reset routing is built, not yet live; §1.8 steps 4-5 and §1.16 checked 2026-12-22 on `claude/project-thread-oru5ba`; §1.10's prompt version re-checked 2026-10-15. Removing a class (§1.2, `removeClass`) re-checked 2026-12-14 against `claude/project-thread-bp2ghs` -- live since 14 Dec (merged as `7b4ecd0`). "Remove from this class" (§1.2, `removeFromClass`) re-checked 2026-12-14 against `claude/project-thread-szefvp` -- live since 14 Dec (merged as `f47a7b1`). The "Keep the matching" note (§2) re-checked 2026-12-14 against `fix/keep-matching` -- merged to `main`. The "Add student work" note (§2, the 3-second camera hold) re-checked 2026-12-15 against `claude/project-thread-eevmna` (PR #242, live as `72b7941`), and again the same day for the no-scroll / one-button follow-up. §1.12 uploads row re-checked 2026-12-14 for 14-day photo retention and no delete on confirm, against the code on `claude/project-thread-y4mu7d` -- live since 14 Dec (merged as `0d7195d`; its migration applied the same day). §1.12 re-checked 2026-11-10 for store:false background retention and the one-time backfill, against the code on its branch -- merged to `main`, and its migration `20261117023655` is applied on production. §1.15 (second pass), R10 and the purge of files with no row written 2026-12-22 against `claude/project-thread-1yj567`. §1.14 (production monitoring) written 2026-12-14 against `claude/project-thread-4nisaq` -- built, not yet live. §1.6 (collecting a finished job: the result write) and §1.7 (Rename) written 2026-12-15 against `claude/project-thread-xv2x4j` -- live since 15 Dec (merged as `328dc0c`; the Deployed version run for `6fb116f`, which contains it, passed the same day). §1.7's Rename box clearing on a change of student written 2026-12-15 against `claude/project-thread-vkl25k` -- built, not yet live. §1.15 (tenant isolation and the AI burst cap) written 2026-12-15 against `claude/project-thread-rouku8` -- built, migration not applied. §1.2's failed-page reason, §1.7's "Nothing usable came back" and G19 written 2026-12-15 (G19 marked as Troy's decision 2026-12-16, docs only) against `claude/project-thread-4gfkzs` (failure injection) -- live since 15 Dec (merged as `4ce79c2`; the Deployed version run 49639211561 read `/api/version` = `4ce79c2e54b6`). The writing class set's `?student=` note, R9's third exception and the `migrations` CI job written 2026-12-15 against `claude/project-thread-4gfkzs` -- built, not yet live. §1.12/G9's purge-function lines describe a production deploy made 2026-12-15 on Troy's go, checked read-only the same day (the deployed function reads version 2 with the 50-second budget and the `regression-fixtures` skip; `cron.job` 4 passes `timeout_milliseconds := 60000`). §1.2 (lost pages, PDFs opened in the browser), §1.5 (24 pages a student), §1.7 (`mixed`, `long`, `unread`) and G2 written 2026-12-22 against `claude/project-thread-h4pmf3` -- built, not yet live. Every
claim cites `file:line` as of that commit. Line numbers drift; the function names do not, so
search by name when a line has moved. Anything not checked against the running system says
so. `lib/teacher-server.ts` line numbers, §1.8 step 6, R7 and G4 re-checked 2026-10-14 for the
G4 fix (atomic revision check). R4 and G14 re-checked 2026-10-14 on `main` at `6ab8606` for the
G14 fix (#143). R6 and G18 re-checked 2026-10-14 on `main` at `ed58f7a` for the G18 fix;
§1.8 step 6, R7 and G4 re-checked on `ed58f7a` for the G4 fallback removal.
Migrations listed here are the repo's copies; production is applied **by hand**
(`supabase/migrations/README.md`), so "in the repo" is not proof it is live.
Every "applied on production" note below was re-checked read-only on 2026-12-14 against the
live schema (columns, indexes and the bodies of `sync_workspace` / `get_workspace_json`); the
same day `main` at `0d7195d` was confirmed serving by the Deployed version workflow
(run 49391309841, 15/15 smoke checks). The poll route's stored-row answer (§1.6 Resume) the scan-session save notice (§1.11) and the camera's lost-photo notices (§1.1) re-checked 2026-12-14 against `claude/project-thread-rsy4it`, not yet merged. Section 3 item 9 re-checked 2026-12-22 on Next 16.5.3 with its browser checks (PR #252).

R4, G13, the writing rubric editor, points and the reteach Focus line re-checked 2026-12-22 against
the readiness audit (merged as `bc1c313`, live the same day). R4's part order and written units,
the pasted answer key and the gradebook's "Graded" column written the same day on
`claude/project-thread-1b2606` (merged as `c1d7fab`). The lesson answer check (Lesson Planning)
and the two contradictions in R4 written the same day (merged as `77c3dba`); R4's wider version of the
first the same day (merged as `a0af33e`). R4's `mark` for rubbed-out answers the same day
(merged as `75a3a99`). Its same-value note written the same day on the same branch, live since 22 Dec
(merged as `d610987`). The full-marks rule for 100% (evidence, below) written the same day
(merged as `cc08952`). The second check of math lessons, one-student kinds of mistake and the
story for writing ("Lesson Planning: data-driven follow-ups") written 2026-12-22 on the same branch, not yet merged.

The How to use page's six videos are static files in `public/tutorials/`, filmed by `scripts/tutorials/` on the sample
class with every `/api` call faked (see its README). A screen change makes its video out of date.

Contents:

1. [The class scan, hop by hop](#1-the-class-scan-hop-by-hop)
2. [Rules that must never break](#2-rules-that-must-never-break)
3. [Known risky areas](#3-known-risky-areas)
4. [Open gaps: traps the code has today that no incident has hit yet](#4-open-gaps)

The automated guards for section 2 live in `tests/invariants/` and run in `npm test`
(`package.json:14`) and on every pull request (`.github/workflows/tests.yml`).

---

## 1. The class scan, hop by hop

### 1.1 Capture (browser)

| Step | Code |
|---|---|
| Four ways in: in-app camera, Import from Photos, file pickers, desktop whole-stack upload | `components/teacher-class-scan.tsx:1272` (camera), `:1288` (photos), `:497` (`addPages`), `:971` (`startStackScan`) |
| Camera shot → JPEG → **IndexedDB** `tbf-scan-camera/shots`, keyed by assessment, pile and sequence number | `components/scan-camera.tsx:373-396`, `lib/scan-store.ts:22-23`, `:62` |
| "Next student" starts a new pile. **The piles are the teacher's own student boundaries.** Since 26 Oct 2026 it also **hands that student's pages to the panel, which uploads them in the background** while the teacher scans on (`onStudent` → `queueCameraStudent`, one student after another, each into its own pile; a page that still fails waits with Retry). The handed-over shots are marked `sent` (no longer deletable in the camera), and the mark is saved in IndexedDB so a reopened camera never offers them again (`restorableShots`). Each page leaves IndexedDB once it has landed in its pile. A page that fails after its retries keeps its saved copy, flagged `failed` with its pile and place (`markShotFailed`, 27 Oct review of #188): the scan screen's Retry holds it, and after a reload the scan screen reads the flagged copies back (`failedShots`) and lists them with Retry in their student's place, so Grade still refuses to start. The camera never offers a page the scan screen holds (`heldByPanel` → `restorableShots`), so the two never both add it. A page still uploading when the tab reloads (sent, not failed) is picked up too (`pagesToPickUp`, review of #188): the scan screen saves where each page is going as its upload starts (`placeAt`), retries it at once with `recoverFirst`, and drops it rather than place a file a pile already holds; a page whose student had not started uploading gets a new pile, shared by that student's pages. Each tab's failed-page count is saved with the synced scan session (`failed`, keyed by device and tab, so two tabs never overwrite each other's), so a failed page on the phone also blocks grading on the computer -- until the phone settles it, the teacher leaves it out from the computer after a confirm (`dismissed`: it blocks again only if that device reports more), or Start over. A save that changes only the counts keeps the scan's expiry (`onlyFailedChanged`), so a count alone never keeps a scan alive. Retry landing, "Leave it out", or starting a fresh batch deletes the copy. A page the panel refused (setup checks, page limit) is un-marked and comes back from Finished. If the queue itself fails, only the pages that had not landed go back (`settleHandoff`). Until Next student a photo can be deleted. Since 14 Dec 2026 two silent losses are said out loud: a capture the browser could not encode (`canvas.toBlob` null, after the flash had fired) shows "That photo didn't save. Please take it again.", and a spare copy IndexedDB did not keep (`saveShot` now resolves `false`: storage full, a private window, no IndexedDB; it still never throws) shows once per camera session that the phone couldn't keep a spare copy and the page should stay open until the photos upload; both are logged to `app_events` as `client_error` (`flashShotLost`, `backupFailed`; `tests/camera-silent-loss.test.mjs`: `saveShot` driven against a fake IndexedDB, the camera wiring by source). | `nextStudent` in `components/scan-camera.tsx`; `queueCameraStudent`/`landCameraStudent` in `components/teacher-class-scan.tsx`; `lib/camera.ts:222-230` |
| Done ("Finished"): the shots **not yet handed over** are partitioned by pile and queued for upload **per page, as at Next student** (`onFinish`): nothing is wiped up front, and a page the panel refuses stays in IndexedDB, with the teacher told how many were kept. The panel stays busy (Grade waits) until the queue is empty, and the account-copy sync does not apply the other device's copy while the camera is open or a student is uploading. | `done` in `components/scan-camera.tsx`; `busyScanning` and `paused` in `components/teacher-class-scan.tsx` |
| Photo import: EXIF order; default split is **2 pages per student** until the teacher fixes it | `lib/photo-import.ts:14`, `:169-188`; `components/photo-import.tsx:55`, `:90-91` |
| Page prep: upright, long edge ≤ 2000px, plus a separate **name-area copy (top 45%)** | `lib/image-prep.ts:128-140`, `:155-181`, `NAME_AREA` `:35` |

### 1.2 Upload and storage

- Each page is **two uploads**: the whole page (body) and the name strip. See `preparePage`
  (`components/teacher-class-scan.tsx:458-476`, uploads at `:470` and `:474`).
- `uploadFile` (`lib/upload-client.ts:35-52`) POSTs to `/api/uploads`
  (`app/api/uploads/route.ts:32-87`). The route checks the size, the MIME type and the
  magic bytes, then calls `saveDocument`. One file can be 4 MB (`lib/upload-limit.ts`), checked on
  the device before sending: the host refuses a request over about 4.5 MB with an empty 413, which
  used to show as "Upload failed. Please try again." (the app promised 8 MB until 22 Dec 2026).
  Photos are reduced on the device first, so only a scanned PDF meets this.
- `saveDocument` (`lib/teacher-server.ts:548-614`):
  - uses the server's own key, because the database refuses an upload from a teacher's login (§1.17);
  - counts the pages (`lib/page-count.ts`). **On 22 Dec 2026 the live site was found refusing every
    PDF** as unreadable (the last one it had stored was from 8 Sep, before pages were counted): pdf.js looks up its parsing half (`pdf.worker.mjs`) by path at run time, and
    that file was not in the deployed bundle. It is now imported so the bundler includes it. The
    counter also hands pdf.js a copy, because pdf.js empties the buffer it is given and the file is
    stored after it is counted. `tests/pdf-count-deployed.test.mjs` runs the bundle from an empty
    folder, as the server does; a test run beside `node_modules` cannot see this fault;
  - stores the file in bucket **`teacher-documents`** at `<ownerId>/<id>`;
  - inserts a **`teacher_uploads`** row with `page_count` and `content_sha256`.
- An insert trigger refuses a row with no hash
  (`supabase/migrations/20260923230158_a_scan_cannot_exist_uncharged.sql:158-178`).
- Recovery after a lost reply: `findUploadByHash` (`lib/teacher-server.ts:680-703`). It skips
  purged rows (26 Oct 2026; was gap G9).
- **Retries** (20 Oct 2026: a 72-page class scan stopped twice on one storage 520):
  - `uploadFile` tries 3 times, waiting 0.6 s then 1.8 s, on a 5xx, a dropped connection or an
    unreadable reply only. A 4xx is never retried. Before each retry it looks the file up by
    hash (`GET /api/uploads?sha256=`), so a retry never makes a second row or a second charge.
  - `saveDocument` retries the storage write itself (`lib/storage-retry.ts`, 3 tries) on a 5xx
    or no answer. A retry's "already exists" is success: the path is this upload's own.
  - **One live row per teacher per content hash** (`20261027214638`; its trigger was found
    on production 2026-12-14, read-only check): a unique index over rows not purged and not superseded, and a
    BEFORE INSERT trigger that reuses the existing row (renewing its retention: 14 days since `20261214205924`, applied 2026-12-14) (the trigger function is not callable through `/rest/v1/rpc` since `20261215071209`, applied 2026-12-15: `anon` and `authenticated` lack EXECUTE, checked read-only the same day) instead of
    adding a second; `saveDocument` answers with the id kept. The 2 duplicate pairs already in
    production are marked `superseded_by`, not deleted. Deleting a test, clearing or removing
    a class keeps any upload another test still uses (`uploadsNoLongerUsed`). So do the passage read (test page and setup, the setup counting its unsaved pages), and the roster read, and the setup screen's remove-file X: since one row serves every identical file, no delete of raw ids is left. The server enforces it too: `DELETE /api/uploads/<id>` answers 409 while the saved workspace (an assessment's pages, answer key, students' work or an answer's crop; a resource) or an unexpired class scan in progress still names the file (`uploadStillReferenced`). Since the #187 review, `deleteUploads` sends one `POST /api/uploads/delete` per call, which checks the whole list with one workspace read and one read of the unexpired scans (`uploadsStillReferenced`) and says why each kept file was kept. A file kept only by scans whose tests the database holds as archived makes the app clear those scans and ask once more -- never a scan whose test is merely missing from the saved workspace (an unsaved new test, another device's): since `sync_workspace` deletes a removed test's row rather than archiving it, today that never happens. Deleting a test clears that test's own scan first (`clearClassScanSession`). "Remove from this class" on a shared test (`removeFromClass` in `lib/teacher-classes.ts`) deletes that class's students' pages and unlinks them from both `studentUploadIds` and `uploadIds` (a class scan, the one-student scan and the writing upload list a student's pages in both); before 14 Dec 2026 it unlinked only `studentUploadIds`, so `uploadsNoLongerUsed` kept every page and nothing was deleted (live since 14 Dec, `f47a7b1`; `tests/remove-from-class-photos.test.mjs`). A page that is also a staying student's page, the blank test, a key page or a remaining answer's crop (identical bytes are one upload) stays linked and is never deleted. A test made before assignment pages were recorded has no `assignmentUploadIds` (the database returns it as `[]`: `get_workspace_json` coalesces it, checked on production 14 Dec), so its blank pages cannot be told from its students' pages in `uploadIds`: there nothing is unlinked or deleted (the old behaviour; the retention purge takes those pages). Which tests count as old is now one rule for all three removals, `blankMayHideInUploadIds`: no assignment pages AND made before 15 Oct 2026 (`ASSIGNMENT_PAGES_RECORDED_SINCE`; every blank read in the code since it was imported to this repo, #154 on 14 Oct, is recorded in `assignmentUploadIds`; a day of margin), or no `createdAt`. Before the reviews of #235, `removeFromClass` tested `=== undefined` (never true on real data) and `removeClass` tested `!length` (true for every writing test, so a shared writing test's removed essays were never deleted). Checked read-only on production 14 Dec: of 18 tests, every one made since 15 Oct has assignment pages or is a writing test, and no test's `uploadIds` holds a page outside its assignment, key and student lists. The test's scan in progress is not cleared, since the other classes still use it. Removing a class (`removeClass` in `lib/teacher-classes.ts`, issue #146, 14 Dec 2026) deletes every page of a test used only by that class (blank test, assignment pages, answer key, students' work) and clears that test's scan too; on a test it shares with another class it deletes and unlinks only the removed class's students' pages (from `studentUploadIds` and `uploadIds`), answers and pile place, and the test moves to the next class that still exists. A page another student still lists is kept, and on an old test (`blankMayHideInUploadIds`: no assignment pages and made before 15 Oct 2026, whose blank test may live in `uploadIds`) a removed student's pages stay in `uploadIds` and wait for the retention purge, since the same bytes would be the same id as the blank test (independent review of #228; narrowed from "any test with no assignment pages" in #235, which had kept every shared writing test's essays). Before, it collected only the `uploadIds` of tests whose primary class it was, so a shared test's removed students' pages, and any page of an unshared test listed only in its answer-key, assignment or student-work fields, were left for the retention purge (a shared test's other pages were already kept, by `uploadsNoLongerUsed`, since 26 Oct). Deleting one student (`removeStudentAndPages` in `lib/teacher-classes.ts`, the student page's Remove student) unlinks their pages from `studentUploadIds`, `uploadIds` and `studentOrder` on every test and then deletes the pages nothing else uses, with the same keep rules as "Remove from this class" (another student's identical page, the blank test, a key page, a remaining crop; nothing unlinked on an old test, `blankMayHideInUploadIds`). Before this it unlinked only `studentUploadIds` and called no delete, although the dialog says the pages go with them (`tests/remove-student-photos.test.mjs`). A file still kept by a scan is counted and the teacher is told (`keptInScanMessage`). A file the workspace still uses is the other item's page and is kept silently.
  - On the class scan a page that still fails no longer ends the batch: it waits in
    `failedPages` with Retry / Leave it out (`placeRetriedPage`, `lib/scan-session.ts`), and
    grading waits until none is left. Each listed page shows why it failed (`reason`, the
    server's own words for a refusal such as a file over 4 MB, or "didn't upload after 3
    tries"); the notice no longer says every page was tried three times, since a 4xx is
    refused once and never retried (15 Dec 2026, failure injection:
    `scripts/browser-check/failure-injection.mjs`). Before, the reason was stored and never
    shown, so a teacher kept pressing Retry on a file that could never upload.

  - The file itself does not outlive a reload (only camera pages keep a saved copy). Since
    22 Dec 2026 the names of file-picker pages on their way or waiting after a failure are kept
    in `sessionStorage` (`tbf.scan-lost.<test>.<tab>`, `lostPages`, `onTheWay`), so after a
    reload the panel says which pages never uploaded, and grading (here and on their other
    device) and Save wait for the teacher. Before,
    the page vanished without a word and its student was graded short.
- **PDFs** (22 Dec 2026): `openPdfs` turns every PDF into one picture per page
  (`pdfPageImages`, `lib/pdf-pages.ts`; pdf.js with its own image decoders served from
  `public/pdfjs/`, pinned to the installed version by `tests/pdf-decoders.test.mjs`), so each
  page has a name area and is sorted like a photograph. A picture the decoder
  gives up on, or a page that draws nearly all black, is an error; a damaged picture that
  decodes to plain white cannot be told from a blank back and is kept. Each page picture
  carries its PDF's hash and page number in a JPEG comment (`keepPdfMark`), because uploads are
  one per identical content and two children's exports can share a page to the pixel; the same
  PDF added again in the same browser is still the same bytes. A PDF that cannot be opened is refused in a
  whole-stack upload and goes up whole in one student's pile, unless it is locked with a password or
  over the 4 MB upload limit: then it is refused there too, with what to do instead (SCAN-12). Before, a class set in one PDF
  was graded as one invented student.

### 1.3 Charging

- The stack is reserved up front with `reserveStack` (`components/teacher-class-scan.tsx:629`,
  `:880-893`), which calls `/api/scans/reserve`, which calls `chargePages`
  (`lib/page-ledger.ts:105-129`).
- A page is charged **once per byte-identical content**: `unique (teacher_id, content_sha256)`
  (`supabase/migrations/20260921200253_page_ledger_schema.sql:55-68`).
- `name_strip`, `catalog` and `key_check` are free (`lib/page-ledger.ts:31`), within limits (§1.17).
- A failed run releases only the pages it never graded: `ungradedReservations`
  (`lib/teacher-class-scan.ts:1251-1268`), applied at `components/teacher-class-scan.tsx:830`.
- **What the teacher sees** (22 Dec 2026, live since 22 Dec). `components/credits-meter.tsx` shows the
  balance at the top of the sidebar and, under 768px, in the top bar. It is the server's number:
  `/api/quota` calls `scan_quota_status()`, which counts with `current_period_scan_count()`, the same
  function `charge_pages` refuses on, so pages held for a running scan are already off it. It asks for
  the account being viewed, not `my_scan_quota()`, which answered for the app manager during "view as".
  It is read again on `announceScanComplete()` (held, released, finished or failed), on coming back to the
  tab, and once more after a failed read; a failed read keeps the last number. Both elements carry
  `data-tour="credits"`, and the plan card `data-tour="plan"`, for the guided walkthrough.
- `/billing` ("Plan and credits") adds held credits, the renewal date and a breakdown from
  `credit_summary()` (`20261222090000`, server only). It picks rows with the same conditions as
  `current_period_scan_count()`. **Change one and change the other**; `tests/credit-summary-sql.test.mjs`
  fails if they add up differently. Beta accounts have a real allowance (5,000) and see it like anyone else.

### 1.4 Name pass (`name_strip`, AI)

- **Planning.** `planNameBatches` (`lib/teacher-class-scan.ts:69-85`) sends **one request per
  declared pile**, or **one per page** when there are no piles (#125). Calls are made at
  `components/teacher-class-scan.tsx:644-647`.
- **Running.** Four requests at a time (`NAME_CONCURRENCY`, `:90`; `mapLimit`, `:142-168`).
  Each is retried with backoff (`withRetry`, `:93-139`) when `isRetryableAnalyzeError`
  (`lib/analyze-client.ts:37-46`) allows it.
- **Server side.**
  - The prompt is at `lib/analyze-shared.ts:574-579`.
  - Validation is at `:910-956`: out-of-range pages are dropped, the first duplicate wins, and
    a page the model left out is marked `skipped`.
- **Mapping answers back to pages** happens in `mergeNameReads` (`lib/teacher-class-scan.ts:178-208`):
  - it is **by position within the request** (`slice[r.page]`, `:191`);
  - a failed or skipped read stays `failed` (unknown), which is different from "no name".
- The provider is the OpenAI Responses API (`lib/analyze-server.ts:29`). The roster is
  **never** sent with a scan: the name is matched to a student on our side (rule R12).

### 1.5 Grouping pages into students

- **Declared piles (preferred).** `groupPagesByCapture` (`lib/teacher-class-scan.ts:365-375`).
  A boundary the teacher drew is a fact.
- **No piles.** `groupPagesByName` (`:236-277`):
  - a named page starts a student;
  - **a page with no name continues the student before it** (gap G2);
  - a failed read starts its own group;
  - a name shared by two rostered students always starts a new group;
  - a name that `repeatedOffRoster` (`:303-320`) flags as a motto or an unrostered student
    gets a group of its own.
- Chosen at `components/teacher-class-scan.tsx:692-694`.

- **More than 24 pages for one student** (`MAX_PAGES_PER_STUDENT`, what one grading request
  takes) is refused before anything is reserved for a declared pile, and after the names for a
  stack, with what to do instead (22 Dec 2026). It used to be a bare refusal from the server.

### 1.6 Grading (`class_scan`, AI)

- **Batching.** `planScanBatches` (`lib/teacher-class-scan.ts:1168-1213`) never splits a
  student across requests. Each batch renumbers groups from 0 and records `groupIndexes` back
  to whole-scan group numbers.
- **Server side** (`lib/analyze-shared.ts:849-909`):
  - group numbers that are invented or repeated are dropped (`:879-886`);
  - question ids not in the assessment are dropped (`:891`);
  - an answer region that points at another group's page is dropped (`:896`);
  - the verdict passes through raw.
- **Client side.**
  - `gradeInBatches` (`lib/teacher-class-scan.ts:1429+`) maps results back with
    `absorbGraded` (`:1305-1317`, using `groupIndexes[g.group]`).
  - It re-asks short groups, and re-asks multi-part answers that came back with too few
    parts (`partsShortfall` `:1341`, `settleShortParts` `:1417`, which sends the leftovers to
    Unsure).
- **Three at a time** (`GRADE_CONCURRENCY`, 26 Oct 2026). `gradeInBatches` keeps at most three
  batches in flight, started in order. Each batch's answers go in their own slot, so what is
  banked and returned is in batch order however the requests finish. A failed batch starts
  nothing new; the batches already running finish and are banked, then the error is thrown.
  `concurrency` defaults to 1 (one after another) for every other caller.
- **Grading beside the name pass.** When the groups are known before any name is read
  (declared piles with no whole-stack pile, or a resume's saved grouping), `gradePages` starts
  grading at once and reads the names alongside. A whole-stack upload is split *by* the
  names, so it still waits for them. If every name read fails while grading from declared
  piles, the grades are kept and every pile is left for the teacher to pick the student.
- **Grading speed.** The browser console logs each run's total time. The same numbers are in
  `scans` (one row per request, `created_at`/`completed_at`, `stage` `name_strip` or
  `class_scan`): a read-only query grouping a teacher's rows within ten minutes of each other
  gives each run's wall time. The 21 Oct 2026 class set (36 piles, 10 grading requests) took
  447 s one after another. Replayed with its recorded durations
  (`tests/grading-concurrency.test.mjs`), the old order takes 454 s and the new one 141 s,
  with identical names and grades.
- **Waiting on a background job** (`pollScan`, `lib/analyze-client.ts`, 14 Dec 2026). Every
  background request (grading, names, lessons, reads) is collected by polling
  `/api/analyze/{id}`. A poll that fails in passing -- no connection, the host's own gateway
  page instead of our JSON, a 5xx other than 503 -- is not the job failing, so the wait carries
  on, up to `POLL_FAILURES_TOLERATED` (8) polls in a row; a good poll resets the count. Only
  then is the last failure thrown, still retryable. A 4xx (even as an HTML page: it keeps its
  status), a 503 (the AI account out of credit or not set up), a job the server reports failed,
  and the 13-minute deadline end the wait at once, as before. Before this, one bad poll out of the
  hundred or so a class set makes stopped grading mid-run. A gateway page on the POST itself
  is now an `AnalyzeError` carrying its status (it was a plain `Error`, which no caller
  retries). Guarded by `tests/analyze-poll-resilience.test.mjs`.
- **Banked progress.** Progress is saved after each batch as `{graded, nextBatch, scanId,
  layout, inFlight, jobs}` (`record()` in `gradePages`, `components/teacher-class-scan.tsx`), keyed by
  **whole-scan group index**. Batches run three at a time; `jobs` is **every** job sent and not
  yet banked (`jobsStillOut`), each with the groups it was sent for, so a resume waits on all of them. (Until
  22 Dec 2026 only the first batch not yet back was kept, in `scanId`/`inFlight`, which are still
  written for a tab running the older build; the other two were sent to the AI again.) `layout`
  is the body upload ids of every group those indexes refer to (`groupLayout`, `lib/scan-session.ts`).
- **Resume.** `gradeCaptured` asks `planResume(progress, pageIds)` (`lib/scan-session.ts`):
  - `resume` only when the pages on screen are exactly the layout's pages in the same
    order; the run then uses the **saved** grouping, never one re-derived from the piles,
    keeps each saved job's students together and waits on it, and plans afresh only the
    students no usable job covers (`planResumedBatches`, whole-scan numbering). A job naming a
    student who is already graded, unknown, or in another job is ignored. Progress also carries
    a fingerprint of the questions, answers and reading passage it was marked against (`keyStamp`).
    A resume loads the saved test again before comparing, so a device holding an older copy does
    not decide; if the teacher has changed the test since, the saved marks and jobs are dropped, the teacher is told, and those
    papers are graded again, pages already graded at no charge (`withCurrentKey`). Marks already on
    the matching screen when the key changes are not covered; A waited-on job that fails is sent again at once. Since 14 Dec 2026
    (`storedScanReply`, `lib/scan-poll.ts`) that includes a job whose result the 48-hour
    `purge_scan_payloads` cleared: the poll route answers a `complete` row with no result as
    `failed` at once, where it used to answer `analyzing` until the browser's 13-minute
    deadline, so a class set scanned on Friday and resumed on Monday sat on a spinner for 13
    minutes before the batch was sent again. Now it is sent again straight away; the teacher
    sees no message, since the resume swallows the failure by design. Any other caller that
    polls such a row gets a plain sentence instead (`tests/scan-poll.test.mjs`);
  - `changed` (pages added, removed, reordered, merged in, or progress saved before layouts
    existed) stops and asks the teacher to grade again (`askToRegrade`). Nothing is
    guessed; already-paid pages cost nothing the second time.
  - A whole-stack upload marks its pages `stack: true`; its pile is split by names, never
    graded as one declared student, and declared piles beside it stay one student each
    (`groupMixedPiles`, `namePilesFor`; G3, G17).
- **Collecting a finished job** (`collectScan`, `lib/collect-scan.ts`, behind `GET /api/analyze/[scanId]`). The result is written to
  `scans.result` **before** usage is recorded (which flips the row to `complete`), the pages are
  settled and the provider's copy is deleted. The write is tried up to 3 times
  (`storeScanResult`, `lib/scan-result-store.ts`). If it still fails, the poll stops there with
  a 500 and an `app_events` row (`result not stored`): nothing is charged, the row stays
  `analyzing` and the provider copy is kept, so the browser's next poll (5xx retried since
  PR #233) collects the same job again and retries the write. A poll after the provider copy
  expires (about 10 minutes) takes the 404 branch, which hands the pages back. If the browser
  gives up and nobody resumes, the row stays `analyzing`: the reservation stops counting after
  2 hours and the stuck-scan check flags it; the job's token usage is not recorded. A write
  Postgres refuses outright (SQLSTATE class 22 or 54, `wontFixItself`) is not retried: the
  tab that asked gets its result as before, the row goes `complete` with no result, a later
  poll is told it was not kept, and `app_events` gets `result refused by database`. Before this (found 14 Dec 2026), a failed write was
  only logged: the pages were charged, the row went `complete` with no result, and the
  provider copy was deleted, so a resume or another device found nothing to collect.
- **Collecting with no browser open** (22 Dec 2026, SCAN-7; `20261222060000_collect_finished_grading_without_a_browser.sql`,
  `app/api/scans/collect`). The provider keeps a finished job about 10 minutes, so a teacher who
  closed every tab mid-grade lost it and the papers went to the AI again.
  - **Who asks.** `collect-finished-grading` (pg_cron, every minute) calls
    `request_scan_collection(<site address>)`, which POSTs a token per job through `pg_net`. A job
    is asked for only when it is `class_scan`, still `analyzing`, 2 to 20 minutes old, and a live
    `class_scan_sessions` row of the **same teacher and test** names it in `progress`
    (`scan_still_wanted`). Saved, started over or expired: nobody is waiting, so it is never
    collected and never charged. At most 25 jobs a minute, one ask per job every 2 minutes, 8 in all.
  - **Who may.** No shared secret. The token is a row in `scan_collections`, made by the database
    for one scan, good once and for 2 minutes; `redeem_scan_collection` says which scan and teacher
    it is for and checks again that the scan in progress still wants it. The reply carries a status
    word only, because `pg_net` keeps replies for hours.
  - **Charging.** The same `collectScan` as the poll: it never charges, only confirms or releases
    the reservation made at send, both safe to repeat. Running beside an open browser is the
    same as two tabs polling.
  - **Retention.** The result goes in `scans.result` with the same 48-hour clear, counted from when
    the scan started. The provider's copy is deleted sooner than before.
  - **The page-mixup check** (`pagesMayBelongElsewhere`) needs the name read on each pile, which is
    never stored. `collectScan`, whoever called it, keeps which student ids it could be
    (`scan_seen_fits`, `keep_seen_fits`) and puts them back on a stored result read later, so a
    lost reply no longer skips the check either. Kept only for a job the scan in progress waits
    on, and gone the moment its answers are banked, or the class is saved, started over or expires
    (trigger `class_scan_sessions_forget_seen_fits`). `keep_seen_fits` answering "not wanted" also
    stops a background collect that a save or start-over overtook, before it stores or charges
    anything. (One landing in the moment between that check and the charge is still charged, as
    it already was with a browser collecting.)
  - **What it does not do.** It does not send the batches that had not been sent yet: the browser
    still does that when the teacher returns. A job sent in the last second before the tab closed
    may not have reached the saved scan (800 ms debounce) and is then sent again, free to the teacher.
  - **If it stops.** `/api/monitor`'s `collector` check fails at 3 requests in a day the site never
    took up. The site address lives only in the cron job: **change it there when the domain changes**.
  - Tests: `tests/poll-route.test.mjs`, `scripts/db/collector-checks.sql` (run by the `migrations`
    CI job), `failure-injection.mjs` ("Browser closed with three jobs out").

### 1.7 Matching screen (teacher review)

- `resolveScannedGroups` (`lib/teacher-class-scan.ts:751-883`) joins the names, the groups and
  the grading by group index (`gradedByGroup.get(i)`, `:760`, `:835`). It matches names to the
  roster with `matchRosterStudent` (`:689-751`).
- **Nothing usable came back.** When grading finishes but no group resolves (the model answered
  for no student it was sent), `showGraded` keeps the scan screen with its pages (`groups`
  stays `null`) and says so, so Grade can be pressed again. Before 15 Dec 2026 it set
  `groups` to `[]`, which hid the scan screen and showed no matching screen: the panel went
  blank until a reload while the toast said the pages were saved. Those pages stay charged
  (the server confirms a batch that returned valid output, even with no groups in it), and
  grading them again is free; see gap G19 in §4.
- **Pre-fill.** A student is chosen for the teacher **only** when there is exactly one match
  with fit ≥ 0.9, the name was read at ≥ 70%, **and** the written given name is the roster's
  or a known short form of it (`givenNameMayPrefill`, G12; `PREFILL_SCORE`, `PREFILL_READ`
  and `strongMatch` in `resolveScannedGroups`). Anything weaker becomes a suggestion or a list of candidates
  for the teacher to pick from.
- Repeated off-roster names are marked `unassigned: "repeated"` (`:870-881`).
- **Two people's names in one pile** (22 Dec 2026) are marked `unassigned: "mixed"`
  (`pileNameConflict`): nobody is pre-filled or suggested, `mixedNames` are shown, and the row
  can be split at `mixedAt`. Names count when read at ≥ 70%; at any confidence
  when they could be a rostered student; or, for a whole name (two words), at ≥ 40%. Every name
  is held against every other. Two clearly read names are one person only when the given name
  is the same, a known short form or an initial (Alexander / Alejandra are two) and the family
  names agree, bar one letter (`familyNamesAgree`: Juan Li / Juan Reiz are two), so a misread
  letter in a child's own given name also asks. A line printed beside different names in three
  or more piles (`printed`, counted across the whole scan) is nobody's name, unless it is a
  rostered student's own. Undoing a page re-reads the question only while it is open: once the
  teacher has answered, the answer stands. Before, the most confident name won and the other child's pages were filed
  under it with no notice (a forgotten "Next student"). A split of such a row matches each half
  by its own name, and asks again if a half still holds two. That first version had three limits: a second
  child who is off the roster and whose name was read shakily as one word only; whose clearly read
  family name is one letter from, or the start of, the first child's ("Martin" / "Martinez"); or
  who wrote an initial that fits either of the first child's family names. All three now ask
  (SCAN-9, 22 Dec 2026): a single word of three letters or more read at ≥ 40% counts as a name,
  unless it is a letter from a word of the other name; and a name spelled two ways
  (`spelledApart`) is "mixed" too, with the student it fits kept as the one-tap suggestion.
  One wrong letter is still taken for a misreading when either name was read under 70%.
  `tests/invariants/two-names-one-pile.test.mjs`,
  `scripts/browser-check/unsure-papers.mjs`.
- **A paper longer than the rest of a stack** (22 Dec 2026) whose extra pages start with one
  that has no name is marked `unassigned: "long"` and splits after the usual length
  (`usualPages`: shared by at least three papers and 60% of them). Only for groups the names
  made, never for a pile the teacher declared. This is most of gap G2.
- **A paper whose name was not read** (no name, or read under 70% and fitting nobody) is marked
  `unassigned: "unread"` when the class has a roster. It used to default to "Add as a new
  student" and save as an invented "Student 3". With no roster yet, everyone is still new.
- Every `unassigned` value must be listed in `OPEN_QUESTIONS` (`lib/scan-session.ts`), or a
  reload turns the question into "a new student".
- Teacher edits: `updateGroup`, `toggleDiscard`, `chooseStudent`, and the split "These are 2
  different students" (`components/teacher-class-scan.tsx:1006`, `:1010`, `:1185`, `:1092`).
- **Roster names are what pages are matched against.** A teacher fixes a typo with Rename on
  the student page (`renameStudent`, `lib/teacher-classes.ts`; added 15 Dec 2026). It changes only
  `name`, so grades, pages, evidence and groups (all keyed by id) follow; it refuses a blank name
  and a name another student in the same class has (`nameKey`), since two students under one
  name leave a page with no way to pick between them. The name persists through `students.display_label`
  (`sync_workspace` updates it on conflict; `get_workspace_json` reads it back as `name`).
  The duplicate check is `nameKey` (case, spacing, `.` and `'` ignored) on purpose, not the
  scanner's looser key (accents, digits and middle names also ignored): `nameKey` is what adding
  students uses, and adding students numbers a repeated name ("Maria G. 2"), which the scanner
  already reads as the same name. Two names only the scanner cannot tell apart fail safe: a page
  written with that name comes back with both students as candidates and the teacher picks.
  A half-typed rename is dropped when the page moves to another student (Back/Forward while the
  box is open), so Rename always opens on the saved name (`scripts/browser-check/rename-student.mjs`,
  which runs in the CI browser job).
- **Save is blocked** while any row still has candidates or is unassigned (`:1029`, button at
  `:1645`).

### 1.8 Confirm and save

`saveAll` (`components/teacher-class-scan.tsx:1019-1081`):

1. Rows kept: `!discarded && g.name.trim()` (`:1021`). An empty name is dropped silently;
   see gap G6.
2. If any scanned student already has grades the teacher confirmed, `saveAll` first asks
   (`confirmedGradesAtRisk`, `ConfirmRescan`): keep them / replace them / cancel (G5).
   Then `applyScannedGroups(a, students, classroom.id, rows, { replaceConfirmed })`
   (`lib/teacher-class-scan.ts`, `applyScannedGroups`):
   - creates a student for each row with no `studentId`, or whose student has been removed
     since;
   - maps verdicts through `normalizeRecognizedResponses` (`lib/teacher-workflow.ts`);
   - the first row for a student is merged with **previously saved** responses through
     `mergeStudentResponses`, which keeps confirmed grades unless `replaceConfirmed`; two rows
     of one scan are merged with `mergeSplitGroups`, which keeps them too;
   - `studentOrder` is appended (`:1074-1075`).
3. The payload is the **whole workspace**:
   `{...w, students: reconcileEvidence(keepOtherClassStudents(w.students, students, result.students), result.assessment), assessments: w.assessments.map(...)}`
   (`components/teacher-class-scan.tsx:1051-1061`). Rule R1.
   Evidence is dated by the test's **date given** (`dateGivenOf`), never the day of the save:
   `reconcileEvidence` runs on almost every save of a test, and mastery averages a student's
   latest three records by date, so stamping today moved an old test to the front when a
   teacher only changed a question's points or one answer (found 22 Dec 2026). The first work on a test sets its date given
   (`withFirstWorkDated`; later work never does), and changing it moves its evidence. A test with no
   date recorded keeps the date each record already has; a student's FIRST record on it takes the
   date their own class's records carry when they all agree, else the day the test was created. A test
   shared by several classes can have a day for each (`classDates`, by class id; `dateGivenOf(a, classId)`);
   a class without its own uses the test's.
   Evidence is always stored as a whole percentage, to the nearest, except that **100 is only for full
   marks** (Troy, 22 Dec 2026, GRADE-13): 299 of 300 is 99 (`masteryPercent`, used by the review screen,
   gradebook CSV, report, class view and evidence; `applyGroupScore` never stores part credit as 100, so
   299 of 300 on ONE question reads back as 297 points; `rubricPercent` gives 99 for a 0–4 average that
   shows as 4.0 but is not a full 4). An answer already stored as 100 stays 100 until it is regraded. **A writing or Standards-Based test's record is
   READ BACK at its 0–4 score** (writing: Troy, 22 Dec 2026, "Match the rubric everywhere";
   Standards-Based: Troy, 22 Dec 2026, #284; `lib/rubric-evidence.ts`), so
   2 of 4 is Approaching in the history, heatmap, groups, Overall, Overall progress and the printed report, as on the
   class card. 0–4 scores average as 0–4. Averaged with percentages, each counts at the same
   place in its level (2 = 60%, 3 = 80%, 3.5 = 90%, 4 = 100%). Every reader must be passed the
   assessments: without them such a record is its bare percentage. Three places want exactly that:
   the "skills at or above 70% standard score" count, the student-mastery CSV and the account export.
   The super grid is separate: it reads answers, all in the CLASS's grading mode, so in a Percentage
   class an older Standards-Based test's 2 reads 50% there.
4. `save()` (`components/teacher-app.tsx:313-362`) PUTs `{workspace, revision}`:
   - a save already in flight makes the next one **return `false` with no message**
     (`lock`, `:330`), gap G7;
   - any error, including 409, is shown as a toast. There is no retry and no merge.
5. `PUT /api/workspace` (`app/api/workspace/route.ts:117-180`):
   - reads the body with `readWorkspaceSave` (`lib/workspace-body.ts`): a save over 500,000
     characters arrives gzipped (`packWorkspaceSave`, header `x-workspace-packed`), because the
     host refuses a request over about 4.5 MB. A classroom over 18 MB **unpacked** is a 413; the
     limit was 3.5M characters until 22 Dec 2026, which 150 students reached on their fifth
     10-question test, after which every save failed;
   - removes NUL characters and half emoji (`parseWorkspaceSave`): Postgres refuses either, and
     one in any answer failed the whole save;
   - drops `sharedStandards` (the browser no longer sends it);
   - validates against a schema that is **loose for assessments** (`z.any()` questions and
     responses, `:66-77`);
   - clamps titles to 200 characters, student names to 60 and class names to 120, the
     database's own limits (`clampNames`);
   - calls `updateWorkspace(id, workspace, revision)` and returns **409 when it returns null**
     (`:170-175`).
6. `updateWorkspace` (`lib/teacher-server.ts:472-482`). On Supabase it makes **one** call,
   `sync_workspace_if_revision(p_teacher, p_data, p_expected_revision)` (`:481`, helper
   `syncWorkspaceIfRevision` at `:342-354`;
   `supabase/migrations/20261014051245_atomic_workspace_revision.sql`). In one transaction
   that function:
   - locks the `teacher_workspaces` row (`select ... for update`), so a second save for the
     same teacher waits;
   - returns null when there is no row or the revision differs, which the route turns into the
     409. It does not raise, so a stale save is never a 500;
   - otherwise calls `sync_workspace(p_teacher, p_data)` and returns the new revision.
   - Any error from it, the function missing (PGRST202) included, is a 500. There is no
     non-atomic fallback: it was removed on 14 Oct 2026 once the migration was applied and
     every production save that day (4 of 4) went through the function.
   - The reset (`replaceWorkspace`, `:493-525`) goes through the same function, carrying the
     revision it has just read, and reads again once if a save lands in between. If it loses
     twice it throws a 409 ("Your classroom changed while it was being reset. Try again.");
     it never falls back to an unlocked sync. It calls `sync_workspace` directly only when
     there is no row yet. Reason: a direct `sync_workspace` writes the child tables first and
     the workspace row last, the opposite lock order, so the two together can deadlock.
7. `sync_workspace(p_teacher, p_data)` is the current body as rebuilt by
   `tests/invariants/lib/workspace-sql.mjs`: the whole definition in
   `supabase/migrations/20261008193825_points_final_answers_stable_order.sql:37-317`, plus the
   patches in `20261012200000` (answerParts), `20261013120000` (gradedAlone),
   `20261013130000` (secondChoice), `20261014051729` (custom standards keyed per framework,
   their extras saved in `meta`) and
   `20261020050037` (assessment `gradingMode`, only `'sbg'` stored),
   `20261027233153` (class `gradingMode`, `'percentage'` or
   `'sbg'`, existing classes backfilled) and
   `20261027233158` (assessment `dateGiven`, a real `YYYY-MM-DD` day or nothing). (`20261222150000` adds assessment `classDates`, a day per class.) All of these
   are applied on production (checked 2026-12-14, read-only: the columns exist and the live
   `sync_workspace` writes each of them). The school year (`settings.schoolYear`) rides in
   the settings blob below, which needs no patch.
   For each table it **upserts the rows it is sent and deletes
   every row it is not sent**:

   | Table | Delete statement |
   |---|---|
   | classes | `20261008193825…:59` |
   | students | `:77` |
   | student_evidence | `:98` |
   | assessments | `:133` |
   | assessment_questions | `:165-171` |
   | student_responses | `:202` |
   | student_writing_scores | `:232` |
   | lessons | `:244` |
   | resources | `:253` |
   | student_groups and student_group_members | `:265-268` |
   | standards (custom) | `:288`, replaced by `20261014051729`: deletes a row only when no payload row has its framework, grade, subject **and** code |

   - Responses are inserted through **inner joins** on the question and the student
     (`:188-189`). A response whose question or student is missing from the payload is
     silently not saved.
   - Responses upsert `on conflict (question_id, student_id)` (`:191`). **Two payload rows
     hitting the same key fail the entire save** (rule R14). Custom standards upserted
     `on conflict (teacher_id, code)` (`:283`), which failed every save of a teacher with one
     code in two frameworks (gap G8); `20261014051729` upserts them on
     `(teacher_id, framework, grade, subject, code)` from a `distinct on` over the same four
     fields, so a repeated row keeps the last copy instead of failing.
   - Writing scores are read only from tests that have a rubric (`20261222010100`, 22 Dec 2026).
     Before, both writing-score statements expanded every response of every test, which was 0.46 s
     of a 1.5 s save at 20 graded class sets on a lab copy, writing nothing.
   - The function then bumps `teacher_workspaces.revision` (`:301-306`).

- **Size warning.** Over 12 MB unpacked (two thirds of the 18 MB limit in step 5), a saved
  classroom files a `classroom_size` alert, once a month per teacher; a refused save files one a
  day (`lib/workspace-size.ts`, `alertClassroomSize`). A graded class set (28 students, 10
  questions) is about 0.13 MB. **Known limit:** until saves send only what changed, a teacher
  with five classes and a weekly test meets 18 MB in about 27 weeks. (Live since 22 Dec 2026.)

### 1.9 Reload

- `GET /api/workspace` (`app/api/workspace/route.ts:90-115`) calls `readWorkspace`
  (`lib/teacher-server.ts:446-465`). It reads the **revision first, then the data**, so a save
  in between shows up as a 409 on the next PUT.
- `get_workspace_json` (`20261008193825…:320-468` plus the four patches) builds the JSON from
  a **fixed list of columns**. `jsonb_strip_nulls` removes null keys.
- The shared-standards lookup inside it (`m.meta`, a lateral subquery) must keep its `offset 0`
  (`20261222010000`, 22 Dec 2026). Without it Postgres folds the subquery into every place
  `m.meta` is used and runs it about ten times per shared standard: 93 of 117 ms per open on
  production with 264 shared standards, and past the 8 s statement limit at 8,000 on a lab copy,
  which would stop every classroom from opening. `standards_code_lookup_idx (code, framework,
  grade)` serves it and the save's "resolve standard links" updates.
- **The browser gets only the shared standards the classroom uses** (22 Dec 2026, LOAD-4;
  `lib/shared-standards.ts`): every framework and grade a class, test or lesson is in
  (`standardScopes` in the answer names them), plus any single standard whose code the classroom
  mentions, because reports look titles up by code alone. The server's own reads, grading
  included, still see the whole library. A screen that shows another grade must call
  `useSharedStandards(framework, grade)` (`components/shared-standards.tsx`), which fetches that
  set from `GET /api/standards` and keeps it for the tab; without the call the grade looks empty.
- `normalizeWorkspace` (`lib/teacher-server.ts:411-444`) and `withAssessmentDefaults`
  (`lib/workspace-safety.ts:24-32`) put back the defaults a stripped key loses.
- The client copy is refreshed when it is older than 2 minutes or the tab becomes visible
  again (`components/teacher-app.tsx:94`, `:198-245`).

### 1.10 The reuse cache

- Only for `assignment`, `passage`, `roster` and `answer_key` reads (`lib/analyze-server.ts:236-241`).
  **Never for grading or names**, so it cannot move a grade onto a student.
- **Key.** `reuseFingerprintKey` (`lib/analyze-server.ts:299-322`) uses: the prompt version
  (`READ_PROMPT_VERSION`, `lib/analyze-shared.ts`; 6 since 15 Oct 2026, when the read was told
  to write standard codes without their titles -- bumping it is what forces a fresh read);
  the mode, subject, grade and framework; the target standards; the **length** of the passage;
  the model settings; and the **sorted, de-duplicated** page hashes.
- **Lookup.** `reusablePriorResult` (`:342-385`) requires the same teacher, a complete and
  billable scan, and an exact key match. It is skipped on `freshRead`.
- Column and index: `supabase/migrations/20261001172331_scan_reuse_fingerprint.sql:83-91`.
- Two limits in practice:
  - The synchronous path never writes `scans.result` (`app/api/analyze/route.ts:372-400`), so
    only async scans are ever reused.
  - Results are purged after 48 hours.
- See gap G10.

### 1.11 `class_scan_sessions` and the local draft

These are the server copy and the local copy of a scan **in progress**, so a phone and a
computer can share one scan. They are separate from the workspace.

- **Table.** One row per (teacher, assessment), holding `state jsonb` and `revision`, expiring
  after 7 days (`supabase/migrations/20261008182503_class_scan_sessions.sql:29-40`). It is
  purged daily at 09:30 UTC (`:59-68`).
- **What it holds** (`lib/scan-session.ts:36-54`): piles, progress (**transcribed answers**),
  groups (**names read**), discarded rows, upload ids, and the grading lock.
- **API.** `app/api/scans/session/route.ts`:
  - PUT is revision-checked. A first write (base revision 0) is an insert, so of two at one
    moment the second gets a 409; a write from a later revision when the scan is gone gets a
    409 with no state, so a save on its way cannot bring a cleared scan back. A new scan's
    revision starts from the clock (`firstRevision`), never from 1, so an old scan's number
    cannot match it (22 Dec 2026, `tests/scan-session-route.test.mjs`).
  - Each scan has a name (`state.scan`, given at its first save, kept by the route, returned
    with every answer). DELETE `?scan=&pages=` takes only the scan it names and only the pages
    that were on that screen (`shortId`, 12 characters each): the clear can arrive long after the
    tap. Pages the device had not seen stay, as a new scan with a new name and no matching
    (`withoutSeen`). Without `pages` (deleting a test, an older tab) it deletes whatever is there.
- **Client.** `components/use-scan-session.ts`:
  - debounced 800 ms (`:12`) and polled (`:196-218`);
  - on 409 it merges and retries once, **even mid-grade** (gap G1); the merge
    keeps the progress with more students graded (`mergeSessions`);
  - merging is in `mergeSessions` (`lib/scan-session.ts`) and, for the matching, `mergeMatching`
    (`lib/scan-merge.ts`). Both compare each side with `base`, the last version the two agreed
    on (SCAN-10, 22 Dec 2026): what one device changed stands; a paper the two gave to different
    students becomes a question on both (`unassigned: "clash"`, both offered); a page or row one
    removed stays removed. There is no "later one wins". Rows are the same paper only when
    their key matches AND every page was already that row's (`samePapers`): every grading numbers
    its rows from `group-0`, and the same file scanned again keeps its id. One picture given to two
    students stays with both (`settleOverlaps`). After a reload `base` is only the
    page ids the account had (`tbf.scan-synced.<id>`), so two different answers then always ask.
    `tests/invariants/two-devices-one-scan.test.mjs` (random edits), `tests/scan-two-devices-hook.test.mjs`,
    `scripts/browser-check/two-devices.mjs`;
  - a page still uploading is placed by the student's own pages (`near`, `pileAt`), never by pile
    number: merging the other device's pages renumbers the piles, and the number was then
    another child's;
  - saves go one at a time, and a clear is owed until the account answers it (`settleClear`,
    LEAD-14): nothing is saved or read before it, and it is sent twice when a save was in
    flight. It stays owed across a reload (`tbf.scan-owed.<id>`). A save is given up after 60 s and
    sent again, since the next ones wait for it; one that lands after "Start over" all the same is
    known by its scan's name and cleared again (`settled`);
  - what a save sends (`latest`) changes at the same moment as the screen (`show`): a save waiting
    its turn used to send back a class the other device had just cleared;
  - grading first takes this browser's lock (`lib/scan-lock.ts`, one tab at a time, let go when the panel closes) and then the
    account (`claim`, one device at a time), so two that start together send the class once
    (SCAN-11). An account that cannot be reached does not stop the grading;
  - Confirm & save and Score take the same lock and ask the account the same way first
    (`whenSavable`, `claim`): a correction made on the other device since the last check is shown,
    also when it comes in with a save already on its way, and nothing is saved until the teacher
    taps again. Before 22 Dec 2026 it saved what was on screen over the correction. The device that
    is saving is noted like one that grades, so the other cannot score the same essays. Its rows
    cannot be changed meanwhile, and a page that comes in during the save outlives the clear
    (`sync.clear(taken)`). A match changed elsewhere in the seconds before that device is told is
    looked for before each essay is filed and before the scan is cleared (`changedPapers`): that
    paper is left on screen and the teacher is told, with whose scores to check if it was already
    saved. A device that wakes to find the class finished on the other one files nothing more
    (`sayFinished`). After every save, pages also saved to a student they are no longer matched to
    are named, with both students (`sayFiledTwice`): a match corrected after a part-way save leaves
    the work with both. A "new" row saved
    twice adds the child twice and is named the same way: it may be another child of that name. Its
    own late save does not put the class back (`closing`, also while a page is being added over a matching), and it leaves
    the note of a device that took over;
  - a poll asked before one of this device's own saves or clears, and answered after it, is
    dropped (`writes`, 22 Dec 2026). Taken at its word it wiped just-scanned pages off the
    screen until a later poll, and brought a cleared or already saved scan back
    (`scripts/browser-check/scan-stale-read.mjs`);
  - a save that does not land is said out loud (14 Dec 2026, `lib/scan-sync-notice.ts`):
    a refusal (413 too large, 401 signed out, 5xx) or a dropped connection puts a red line
    on the panel (`sync.saveProblem`) saying the other device cannot
    see the latest pages and that they are still on this device. Before, every one of these
    returned in silence, and the save was not tried again until something else changed, so
    after "Finished" the computer could keep showing an older scan. Now a passing fault
    (5xx, 408, 429, 401, network, or a second 409 in a row: retried quietly the first time,
    with the red line if the retry loses the race too) is sent again on the next poll even with nothing new; a 413 or other 4xx waits for the next change (the same scan gets the same answer).
    The line clears when a save lands, or on Start over (`clear`)
    (`tests/scan-sync-notice.test.mjs`, which drives the real hook).
- **Local draft.** `localStorage['tbf.scan-draft.<assessmentId>']` holds piles and progress
  (`components/teacher-class-scan.tsx:83`, `:410-421`). Its 7-day lifetime is checked only
  when it is read.
- **Cleared on save or Start over**: `reset()` (`:1042`) → `sync.clear()` (`:1017`, `:1051`). Both teacher-facing
  "Start over" buttons ask first (`confirmingReset`, an `AlertDialog`): it names how many pages
  go, says the other devices clear too, and offers "Keep my pages" as the focused default, so a
  stray Enter keeps the work. Cancelling writes nothing to the account. The three post-grading
  callers of `reset()` do NOT ask -- they run only after a successful save, where clearing is the
  point.

### 1.12 Retention and purge

| What | Kept | Mechanism |
|---|---|---|
| Uploaded files (`teacher-documents`) and `teacher_uploads` rows | **14 days from upload** (`20261214205924_photo_retention_14_days.sql`, applied 2026-12-14: both `expires_at` defaults read `now() + 14 days` and the re-upload trigger renews 14, checked read-only the same day); rows stay, marked `purged_at`. Confirming grading deletes nothing (`approveClear` no longer releases pages; no confirm path calls `deleteUploads`, pinned by `tests/teacher-class-scan.test.mjs`). Earlier deletes happen only where the teacher removes something: a test, a class, a class's students, one student, the account, a read passage or roster photo. | `20260915005258_teacher_uploads_30_day_retention.sql:10-21`, shortened by `20261214205924_photo_retention_14_days.sql` (default + backfill, only ever shortens); edge function `supabase/functions/purge-expired-uploads/index.ts` (started by its cron job with a secret from Vault, `photo_cleanup_key`; `verify_jwt` must stay OFF, `20261222160000`): takes batches until no row is due (50-second budget) and answers 500 when it could not delete everything due (G9). Since 22 Dec 2026 the repo copy also removes files in `teacher-documents` that are over 14 days old and have no live upload row (`expired_documents_without_row`), which it could not see before. Deployed as **version 2** from the repo copy on 2026-12-15 (before that, version 1 took 200 rows per table per run); the cron job's `net.http_post` passes `timeout_milliseconds := 60000` since the same day. Its cron schedule is in `20261222160000_photo_cleanup_has_its_own_key.sql`, and it uses the project's default secret key (`SUPABASE_SECRET_KEYS`), not the retired `service_role` key. The job recorded in `20260909175336_tbf_11_scheduled_purges.sql:2-7` calls a function since **dropped** (`20260915005628…:6-7`). Checked on production 2026-12-14 (read-only): `purge-expired-uploads` is scheduled `0 9 * * *` and active. Proof: `tests/photo-retention.test.mjs`; after applying, `supabase/checks/photo-retention-14d.sql`. |
| `scans.params/result/error` (AI payloads) | 48 hours | `purge_scan_payloads`, `20260921233844_clear_scan_payloads_after_48_hours.sql:99-137` (09:45 UTC) |
| AI provider's copy of a background response | Deleted automatically by the provider within ~10 min (`store: false`, `lib/analyze-server.ts`); we also delete it on collect/failure and stamp `scans.provider_deleted_at` (`app/api/analyze/[scanId]`). A poll that finds it gone (404/410) re-reads the scan and fails it (releasing its pages) only while it is still `analyzing` -- a parallel poll may have delivered it -- and skips the DELETE for the id it knows is gone. | `lib/provider-retention.ts`; migration `20261117023655_provider_deleted_at.sql`; one-time admin backfill `app/api/admin/provider-backfill` clears the pre-store:false backlog, skipping only a job that could still be in flight (`analyzing` **and** < 1h old) -- an `analyzing` orphan older than an hour (production has four, created Oct-Nov 2026) IS cleaned up -- ordering by `provider_delete_attempts` then age, and giving up on a row after 5 failed deletes (`gaveUp`). Completeness is two counts, not one: `remaining` (`provider_response_id is not null and provider_deleted_at is null and provider_delete_attempts < 5`, expect 0) and `given_up` (same but `>= 5`, expect 0; if >0, list the ids for a human). The regression runner fails a case whose poll 404/410s rather than polling forever. The provider's own abuse-monitoring logs follow its up-to-30-day API policy and are not ours to shorten. **No cron.** |
| Lesson scans the browser never collected | Failed after > 1h, and the credit each owes released | A background lesson request returns its scan id in the POST response; if the browser loses that response (`status 0` -- a dropped connection, a slept phone) it never polls, so the row sits `status='analyzing'` forever and a credit stays spent (Ricky, 16 Nov 2026: flow scan `7108d98b…`). Client side, `generateAI` (`components/teacher-planning.tsx`) retries the **full** lesson by its captured scan id on a retryable failure (`resumeScan`, never on `job-failed`). Server side, admin `POST /api/admin/lesson-orphan-sweep` (`lib/lesson-orphan.ts`) looks at every stale (`stage='lesson'`, `analyzing`, no result, > 1h old) lesson scan. A charged `full` orphan (told apart by `billable`, not params) is failed and its own `gen:<id>` charge released, at any age. A lost `flow` version is failed, and the run's `full` credit released by `gen:<full scan id>` when that full is `complete` and billable, **only when the link is certain**: the flow's `params.lessonRun` is still there and the run's full is found. `purge_scan_payloads` wipes `params` nightly after 48 h, so a flow orphan older than that cannot be linked: it is **never failed or refunded by the sweep**, stays `analyzing`, and is reported in `needsReview: [{id, teacherId, createdAt}]` (dry run and apply) for a person to resolve by hand (e.g. Ricky's `7108d98b…`, whose run's full credit `gen:8b461293…` needs a manual release). Held rows stay first by age, so 200+ of them would block the batch -- a known follow-up. The credit is released **before** the scan is marked failed, so a crash between the two retries cleanly rather than stranding the credit. **Dry run by default** (projects `wouldFail`/`wouldRefund`, changes nothing); `?apply=1` writes (`failed`/`refunded`). Guarded on `released_at`, counted only on a real row change, repeatable, **no cron**, no migration. Does not touch the provider copy (`provider` retention owns that). |
| `class_scan_sessions` | 7 days | 09:30 UTC job (above) |
| `scan_collections` (background collector: scan, teacher and test ids, times) | 3 days | `request_scan_collection` deletes old rows |
| `scan_seen_fits` (which student ids the name on a pile could be) | Until those answers are banked, or the class is saved, started over or expires (7 days) | trigger on `class_scan_sessions` |
| `app_events` | 30 days | `20261012190000_app_events_and_regression_replay.sql:91-95` (09:50 UTC) |
| Camera shots in IndexedDB | **No expiry** | `lib/scan-store.ts`; cleared on Done or Discard (`components/scan-camera.tsx:671`, `:688`, `:701`) |
| Local scan draft | 7 days, checked only on read | `components/teacher-class-scan.tsx:99`, `:121` |
| Files left with no row (12 Oct restore) | Removed by the daily purge once over 14 days old (repo copy, 22 Dec 2026; §1.15) | `expired_documents_without_row`; `scripts/admin/orphan-photos.mjs` still reports them on demand |
| Account deletion | Immediate | `lib/account-deletion.ts` (cancel billing first), `lib/account-deletion-server.ts:46-138`, `20260921235057_delete_teacher_account…sql` |

### 1.13 Where state lives

| State | Browser only | Server |
|---|---|---|
| Workspace (classes, students, assessments, responses…) | React state plus the module `workspaceSnapshot` (`components/teacher-app.tsx:89`, `:141`) | Relational tables via `sync_workspace`; `teacher_workspaces` keeps only settings, `activeClassId` and `revision` (`20261008193825…:301-306`) |
| Workspace revision | React state (`components/teacher-app.tsx:144`) | `teacher_workspaces.revision` |
| Camera shots not yet handed off | IndexedDB | — |
| Pages uploaded | — | Storage plus `teacher_uploads` |
| Scan in progress (piles, progress, names, matches) | localStorage draft | `class_scan_sessions` (7 days) |
| Matching-screen rows before Save | React state, mirrored to `class_scan_sessions` | Nothing in the workspace until Save |
| Split helper data (`shownRun`) | **React state only**: lost on reload, so the split button disappears (`components/teacher-class-scan.tsx:399`, `:1161`) | — |
| AI request/response payloads | — | `scans.params/result` (48 hours) |
| "Grade on their own" | — | `student_responses.graded_alone` (since `20261013120000`) |

### 1.14 Production monitoring (live since 2026-12-14; no-secret database checks live since 2026-12-22)

Nothing alerted anyone when production broke before this. `.github/workflows/production-monitor.yml`
asks for `scripts/production-monitor.mjs` at :07 and :37 past every hour from GitHub's network
(GitHub actually ran it every 3 to 11 hours from 14 to 22 Dec 2026) and checks:

- **Site up and current:** `GET /api/version` answers with a commit, and that commit is `main`
  once `main` is 30 minutes old (`checkSite`).
- **Smoke** (a check that cannot tell prints `UNPROVEN` and is not counted as passed): `scripts/smoke-live.mjs` with no expected commit (the same assertions "Deployed
  version" runs after a push).
- **Database outcomes**, through `GET /api/monitor` (`app/api/monitor/route.ts`). With no
  Authorization header it answers check names and pass/fail only (`publicHealth`), remembered for
  a minute per instance (less than the 75 s to the second look; `cached`) so polling is not database load; `?strict=1` answers 503 when
  one fails, the classroom-size warning aside. With `Bearer MONITOR_TOKEN` it adds counts (503 until that is set on Netlify, 401 on
  a wrong token). Both run `runHealthChecks` in `lib/production-health.ts`: photos more than 26h past `expires_at` and
  not purged (both upload tables), scan payloads left > 74h (catalog excluded, NULL stage
  counted), `app_events` > 32 days, 3+ `scans` failed in the last 24h, grading `scans` still
  `analyzing` 1h-7d after they started (lesson ones are listed but never alert; the three
  October name-pass orphans are older and ignored), and 10+ non-`forced_test` `app_events` in
  the last 24h, and unacknowledged `platform_alerts` that stop teachers working (`URGENT_ALERTS`:
  out of credit, daily spend ceiling, spending check failed, classroom size). These look at outcomes, not at `cron.job_run_details`, because the photo purge
  is a pg_net call and cron records it as succeeded whatever the edge function does. A count
  that comes back missing (supabase-js reports a HEAD on an unknown table as 204, no error) is
  a failed check, not a 0. The monitor publishes only the
  failing check's name, because the issue and run log of a public repository are public.

A failure must still fail on a second look ~75s later. Then one issue titled "Production alert:
the live site needs attention" is opened and assigned to the repository owner; it is refreshed
silently while the same checks fail, commented on when the set of failing checks changes, and
closed after two clean runs in a row. The run stays green while the issue carries the alert and
goes red only when the monitor itself breaks. The smoke
step reads the `SMOKE_BILLING_ENABLED` repository variable, as "Deployed version" now does. Setup
and what each alert means: `docs/production-monitor.md`. Tests: `tests/production-monitor.test.mjs`.

### 1.15 Tenant isolation and the AI burst cap (written 2026-12-15, applied 2026-12-16)

Migration `20261215200000_close_tenant_isolation_and_burst_gaps.sql`, applied on production
2026-12-16 (its grants, policies and triggers read back 2026-12-22). What it closes, each read from production's live catalog
(read-only, 15 Dec) and proven in a scratch Postgres with production's own grants, policies and
trigger functions (`tests/tenant-isolation-sql.test.mjs`: every attack works before it, fails after):

- **profiles is read-only to teachers.** `authenticated` held UPDATE on every column, and
  `guard_profile_self_update()` pins `is_admin` but not `is_app_manager`, which `can_impersonate()`
  accepts: a teacher could make themselves an app manager and "view as" any account. Nothing in
  the app writes profiles with a teacher's token (admin screens use the service role).
- **scans is read-only to teachers.** `scans_own_delete` let a teacher delete their own rows,
  which `spend_gate()` sums, so deleting them reset both their daily cap and the platform's.
  Scans are opened only by `create_scan()` (called by `open_scan()`, §1.17) and updated only with the service role.
- **An upload row can only name its owner's file.** The purge edge function and account deletion
  remove whatever `object_path` a `teacher_uploads`/`uploads` row names, with the service role.
  CHECK constraints now hold `teacher_uploads.object_path = owner_id || '/' || id` (as
  `saveDocument` writes it) and `uploads` to the owner's folder in `teacher-documents`; the legacy
  `uploads` table is closed to teacher writes; a teacher's own insert gets `expires_at` = 14 days
  and no `purged_at` whatever it sent (`teacher_uploads_guard_insert`).
- **At most 20 scans running per teacher** (`queued`/`analyzing`, created in the last 15
  minutes; trigger `scans_in_flight_cap` on every scan insert, behind a per-teacher advisory
  lock). `spend_gate()` counts only cost already recorded, which lands when a call finishes, so a
  parallel burst passed it whole. Production's busiest moment was 7 at once. Refused as a 429
  ("Too many analyses are running…", `startScan` in `lib/analyze-server.ts`), which the browser
  does not retry; the page charge rolls back with the refused `create_scan`. Each refusal files a
  `teacher_burst_cap` platform alert (admin banner, once per teacher per day). In a class scan a
  refused name read leaves that pile for the teacher to match by hand, as any failed name read does.
  The lock is proven with two overlapping connections in the same test file.

**A second pass, 2026-12-22** (readiness audit; migration
`20261222020000_close_direct_writes_and_fix_account_reset.sql`; look in production's
`schema_migrations` for whether it is applied):

- **The browser's roles may read their own rows and write almost nothing.** Row rules check that a
  row says it belongs to you, not that the test, student or ticket it hangs from does, so a teacher
  could add a question, evidence, an answer or a writing score to another teacher's classroom (with
  that row's random id), and it showed in their `get_workspace_json`. The app never writes those
  tables with a teacher's login: every save is `sync_workspace` through the service role. So
  `anon` and `authenticated` keep only: delete own `teacher_uploads` (insert too until §1.17), insert own
  `app_events`, and the support and quota functions. **A new table needs its writes revoked too**
  (Supabase grants them by default).
- **The re-upload trigger renews only the caller's own row.** It runs with the owner's rights before
  the row rule, so anyone with the same file hash could renew another teacher's 14 days.
- **Admin reset runs.** `reset_teacher_data` deleted from `storage.objects`, which Supabase forbids in
  SQL, so every reset failed whole. `resetTeacher` (`app/admin/actions.ts`) now removes the files
  first through the Storage API, then the rows; if a file cannot be removed the rows stay and the
  reset can be run again. It also clears `teacher_uploads` and `class_scan_sessions`.
- **Account deletion** also clears the page hashes on the cost rows it keeps.
- Proven on a database rebuilt from the migrations by `scripts/db/isolation-checks.sql` (CI job
  `migrations`): every table and view, signed out and as another teacher; fails without the
  migration.

App-side parts of the same pass (`tests/security-audit.test.mjs`):

- **Old deploy addresses serve no admin page.** `proxy.ts` covers `/admin` and `/regression` as well
  as `/api`: on a host that is not `CANONICAL_HOST` in production, a page load goes to the real
  address and a form is refused (421).
- **The address is `gradelume.com`** (22 Dec 2026, `CANONICAL_HOST` in `netlify.toml`, which wins over
  Netlify's dashboard). `www` and the old `teachersbestfriend.netlify.app` are allowed too. A page
  opened at the old address moves to the new one on load (`movedAddressTarget`,
  `components/canonical-redirect.tsx`), except `/reset-password` and except while that browser holds
  an unfinished scan (`lib/unfinished-here.ts`): storage and sign-in belong to one address and do not
  follow. Changing it again: the runbook in `README.md`.
- **A change to an account that does not exist is refused** (`NO_SUCH_ACCOUNT`) and leaves no audit line:
  status, plan, admin and app-manager role (`20261222100000_missing_accounts_and_long_support_messages.sql`).
  The same file caps a support message at 10,000 characters; the form stops there too
  (`MAX_MESSAGE`, `lib/support-client.ts`).
- **Every admin action that changes or reads out something writes its audit line first** and does
  not run if it cannot (`lib/admin-audit.ts`), unless the database function writes its own.
- **On Netlify every page carries** a frame rule (`frame-ancestors 'self'`), `nosniff`, a referrer
  rule and HSTS (`next.config.ts`).
- **Every `/api` answer goes out `private, no-store, no-transform`.** `proxy.ts` sets it, and what the
  proxy sets replaces the route's own header: a bare `no-transform` used to strip the
  `private, no-store` that classrooms and student photos ask for.
- **Access is stated, not assumed** (`20261222030100_state_the_access_the_app_needs.sql`). A Supabase
  project made now grants nothing by default, so the older files alone built a database the server
  could not read. CI rebuilds both ways (`DEFAULT_GRANTS=none`). A new table is now closed to the
  browser, reading included, until its migration grants something; a new function still needs its own
  `REVOKE`.
- **Only the current app may use the server key** (`20261222130000`, `lib/app-release.ts`). Every deploy
  stays reachable at its own Netlify address with the key in it. Both server clients, the photo cleanup
  function and the scripts send `x-app-release`; `require_current_app_release` runs before every data API
  request and refuses the server key without it (`OLD_APP_COPY`). Teachers' own requests are not asked. File
  storage and account administration are not covered. Order when raising the number: app and function live
  first, then the database. `tests/app-release.test.mjs`.
- **A test copy of the site cannot reach the live database** (`next.config.ts`): from 22 Dec 2026 any Netlify
  build that is not production gets a database address that leads nowhere, and says so in a bar at the top.
  `tests/test-copy.test.mjs`.
- **An administrator can add a code from their phone** (`/two-step`, `lib/second-step.ts`). Once on, every
  admin page and action, the "view as" tools and the test replay ask for a code entered within 12 hours.
  An administrator who has not turned it on sees a reminder on every admin page and gets in as before.
  Entering a code signs out that person's other sessions that used only a password. It stops a stolen
  password, not a stolen open browser. The replay's own results can still be read straight from the
  database by an allow-listed administrator without a code (read-only rule in `20261012190000`).
  Lost phone: `docs/incident-response.md`.
- **Deactivated shuts the account out** (`20261222140000`): it cannot sign in and its sessions end; an open
  page can last up to an hour. Suspended only stops AI scans.
- **Every admin page starts with `await requireAdmin()`**, before it reads anything (22 Dec 2026).
  `tests/admin-pages-gate.test.mjs` runs every page under `app/admin` with a gate that refuses, and
  fails if one reads first. A new admin page needs the same first line.
- **"Last seen" and "active this week"** on the admin pages are the latest of sign-in, session renewal
  and scan (`20261222030000_admin_last_active.sql`); sign-ins do not expire, so sign-in alone read
  months old for a teacher using the app that week.
- **A standards lookup takes no documents** (`/api/analyze`, `catalog`): its answer is saved to the
  library every teacher shares.

### 1.16 Uncollected jobs, aged-out reservations and large saves (written 2026-12-22)

Migration `20261222004031_spend_holds_expired_reservations_large_saves.sql`; check
`supabase_migrations.schema_migrations` for whether it is applied. Proven in a scratch Postgres
by `tests/spend-limits-sql.test.mjs` (each gap shown to work before it, and to fail after).

- **`spend_gate()` counts a started job before its cost is known** (`scan_spend()`): $0.0025 for
  its first 15 minutes, then $0.01, until collection records the real cost. Before, a job that
  was started and never collected stayed at $0, so neither daily cap could see it. A job the
  provider reported failed counts nothing; one that expired before collection counts $0.01,
  recognised by the poll route's own message ("This took too long to collect"). `scans.cost_usd`
  is never estimated: it stays a measured number.
- **No answer from `spend_gate()` means no run** (`checkSpendGate`, `lib/spend-gate.ts`; 22 Dec
  2026, built, not yet live). It is tried three times within about 1.2 s (no more tries once 4 s
  have passed), then the run is refused with a 503 before any page is charged, and one
  `spend_check_failed` alert an hour is filed, which also turns the monitor red. Before, an error
  let the run through, so with this one function broken no daily cap held for anyone. A full
  database outage already stopped runs, at `create_scan`.
- **`charge_pages()` treats an ungraded reservation older than 2 hours as unpaid**, the same rule
  `current_period_scan_count()` uses. Before, it read as paid while no longer counting, so 60 pages
  could be graded on a 36-credit plan. The row is reserved afresh inside the same quota check. A
  graded page stays paid for good.
- **`confirm_pages()` charges delivered work even if its reservation was released.** Before,
  starting a job, releasing its pages and then collecting it graded them for no credit. A
  refunded lesson has `confirmed_at` already, so its refund stands (unless the refund lands in the
  moment between a job finishing and its confirm). Delivery does not re-check the plan, so pages
  released and collected anyway can take usage past it; they count, and the next charge is refused.
- **`sync_workspace_if_revision` and `get_workspace_json` may run for 30 seconds** instead of the
  API login's 8 (PostgREST applies a function's own `statement_timeout`). A save writes the whole
  classroom: about 7 seconds at 14 MB on an isolated copy. A later migration that restates either
  function whole drops this setting; patch with `pg_get_functiondef`, which keeps it.
- **Still open:** the 18 MB limit is about 29 ten-question tests for 150 students, and nothing
  warns a teacher before it. Saving only what changed is the lasting answer (rule R1 changes).

### 1.17 Page counts, rebuilt settings and cache-write cost (written 2026-12-22)

Migration `20261222040000_server_records_uploads_and_settings_match_production.sql`; check
`supabase_migrations.schema_migrations` for whether it is applied. Proven on a rebuilt database by
`scripts/db/isolation-checks.sql` (CI job `migrations`), which fails without it.

- **Only the server adds or replaces an upload.** `saveDocument` counts the pages from the bytes and
  writes the file and its row with the service role. Before, it used the teacher's own login, so that
  login could also record a 200-page file as 1 page, or swap the file after the count. A teacher's
  login may still read and delete its own. Row rules no longer back up the owner check on this
  write, so `ownerId` must keep coming from `writingTeacherId()`.
  **Order matters:** the migration goes on after this code is live, and code from before it cannot
  upload once it is applied.
- **A rebuild carries production's plans and AI settings.** Both had been changed by hand on
  production. After changing a plan or a `pipeline_config` row there, add a migration that says so.
- **Cache writes are counted.** From GPT-5.6 on, OpenAI bills each prompt token it stores in its
  cache at 1.25 times the input rate. `billedInput()` (`lib/analyze-shared.ts`) counts such a token
  as 1.25 input tokens, so `scans.cost_usd` and the daily caps follow the invoice. The admin input
  token count is therefore billed tokens, up to a quarter above the raw number.
- **Free requests need something paid** (22 Dec 2026, `20261222080000`). Scans are opened by
  `open_scan()`, which checks this and then calls the unchanged `create_scan()`. The other two
  versions of a lesson (`lesson_flow`) need the live `gen:<full scan>` charge of the same
  `lessonRun`, and there are two. The rest are counted against every page the teacher ever paid
  for: name reads 40 + 10 a page, key checks 20 + 3 a page (none until something is paid), added questions 20 + 3 a page. The 40 is for
  essays added to a finished matching, read before they are paid for; the 20 on
  questions is for lessons from the library, which cost nothing; the 20 on key checks is for the key
  screen, which asks again each time it opens while an answer is unchecked. A job that failed before it cost anything does not count. A
  refusal is a 402 (`freeCallMessage`, `lib/page-ledger.ts`). Not limited here, only by the
  dollar caps: `catalog` (each list is made once, for everyone), and an assignment read that finds no
  questions, which gives its pages back.
- **The same request sent several times at once is one AI job.** `requestKey()`
  (`lib/analyze-server.ts`) is a SHA-256 of the prompt, pages, settings and parameters, kept in
  `public.scan_requests` (server only, cleared within two hours by the cron job `forget-request-fingerprints`,
  deleted with the account). `open_scan()`
  answers with the running scan (`joined`) if it has the same key and is under 5 minutes old, or
  under 30 seconds if it has not reached the AI; every sender then polls that scan. If the first
  one has not reached the AI after about 6 seconds, a joined request opens its own. Only on the background path
  (`ANALYZE_ASYNC`), which production uses.
  **Order matters:** the migration goes on before the code that calls `open_scan`.
- **A PDF that holds more pages than it states is refused** (`pagesInTree`, `lib/page-count.ts`,
  with `pdf-lib`). It follows the PDF's own page list and ignores the totals; old pages an ordinary
  PDF keeps but no longer lists are not counted. A file whose lists unpack to more
  than 16 MB is refused too. **Still open:** this stops the simple edit, not a determined forger. Some
  encrypted PDFs' lists cannot be followed, and a file can carry two copies of its page list; there
  the stated number stands.

---

## 2. Rules that must never break

Each rule lists: **why** (the incident that taught it), **enforced by** (the code that keeps
it true), and **guarded by** (the test that fails if it breaks). "NO TEST YET" means a gap
this file owns until a test exists.

**R1. A save always sends every class's students, assessments and responses.** `sync_workspace`
deletes anything the payload leaves out.
- **Why:** 12 Oct 2026, fixed in #123. A teacher with five classes saved a class scan; the
  panel sent only the active class's students, and the other four classes lost every student
  and every graded response.
- **Enforced by:**
  - the delete statements listed in §1.8;
  - `keepOtherClassStudents` (`lib/teacher-class-scan.ts:927`);
  - the panel payload (`components/teacher-class-scan.tsx:1051-1061`);
  - the context's `students` is one class only (`components/teacher-app.tsx:395`), which is
    what makes the mistake easy.
- **Guarded by:**
  - `tests/invariants/class-scan-save-keeps-other-classes.test.mjs`: a fuzz over multi-class
    workspaces through a model of the deletes; every `save({...w, students: …})` in
    `components/` is checked for the one-class list;
  - `tests/class-scan-keeps-other-classes.test.mjs`;
  - `scripts/browser-check/class-scan-other-classes.mjs`, in CI since 22 Dec 2026 (as every
    script in that folder now is, bar those the `browser` job's SKIP list names): the real
    screen, two classes, reading what the save sends;
  - `tests/invariants/workspace-field-round-trip.test.mjs`, which pins the list of tables
    `sync_workspace` deletes from.

**R2. Every field of a workspace type is named in BOTH `sync_workspace` and `get_workspace_json`.**
- **Why:** `response.errorType` (#84, 30 Sep 2026) and `assessment.pointsPossible` both
  vanished on reload; fixed by `20260930215855_persist_dropped_workspace_fields.sql`. See
  CLAUDE.md "Workspace persistence".
- **Enforced by:** migrations. Use the patch style of `20261013130000_question_second_choice.sql`
  for any new field.
- **Guarded by:**
  - `tests/invariants/workspace-field-round-trip.test.mjs`: it **rebuilds both functions from
    the migrations** (including the patch migrations, applying the same exactly-once rule they
    enforce) and checks every field of Classroom, Student, Evidence, Assessment, Question,
    StudentResponse, Group and Standard;
  - `tests/workspace-persistence-guard.test.mjs`: the hand-kept list.
- **Known exception:** none. `Standard`'s skills, prerequisites, next, vocabulary,
  misconception, example, dok, source and officialCode were not saved (gap G11); since
  `20261014051729` they ride the row's `meta` column and the allow-list in the test is empty.
  That migration is applied on production (checked 2026-12-14, read-only: `standards.meta`
  exists, `custom_standards_identity_key` is the live unique index and the live
  `sync_workspace` writes `meta`).

**R3. One student's pages and answers never land under another student.** Leaving a page
unassigned is always allowed.
- **Why:**
  - 10 Oct 2026 (#121): the motto "Hope Always" took over two students' names.
  - 12 Oct 2026 (#125): twelve name strips per request, with names one position late, put a
    classmate's name on another child's paper.
  - 13 Oct 2026 (#125 review): a motto-shaped name that was really an unrostered student had
    their pages folded under three other children.
  - 9 Oct 2026 (#115, Ricky): never pre-fill a roster name on a weak match.
  - 2 Nov 2026 (Michael, scan 9df4a4a3): a seven-page grading request returned two
    students' answers swapped, though the piles were right. The grading request now
    holds 2-3 pages (`gradePagesPerBatch`) and reports the name it reads per group
    (`nameSeen`); a mismatch marks the answers `checkPages` for the teacher, who can
    move or swap them (`lib/answer-mixups.ts`). Nothing is moved automatically.
    *Built 4 Nov 2026; merged to `main`, and migration 20261105180118 is applied on production (checked 2026-12-14).*
- **Enforced by:**
  - `planNameBatches` (`lib/teacher-class-scan.ts:69`);
  - `mergeNameReads` failed-stays-unknown (`:178`);
  - `groupPagesByName` (`:236`) and `repeatedOffRoster` (`:303`);
  - `matchRosterStudent` and its pre-fill thresholds (`:636-648`, `:689`);
  - `resolveScannedGroups` (`:751`);
  - the save refuses unresolved rows (`components/teacher-class-scan.tsx:1029`);
  - `applyScannedGroups` treats a removed student as unmatched (`:1013`).
- **Guarded by:**
  - `tests/invariants/no-wrong-student.test.mjs`: a fuzz of shuffled, duplicated, missing
    (failed), motto and accented names through an adversarial name pass that rotates or
    reverses names inside each request, for both declared piles and name-split stacks;
  - `tests/name-grouping-cases.test.mjs`, `tests/name-pass-per-student.test.mjs`,
    `tests/same-name-split.test.mjs`, `tests/teacher-class-scan.test.mjs`.
- **Open:** gap G2 is a way this rule breaks today. G1 (#144), G3 (#140) and
  G12 (#141) are fixed in code; the resume is guarded by
  `tests/invariants/scan-resume-layout.test.mjs` (`planResume`, `planRemainingBatches`,
  `inFlightMatches` in `lib/scan-session.ts` / `lib/teacher-class-scan.ts`) and near
  names by `tests/invariants/no-near-name-prefill.test.mjs`.

**R4. Never mark an answer correct when it is wrong; never mark it blank when the student wrote something; uncertain goes to Unsure.**
- **Why:**
  - 8 Oct 2026 (d2a02c5, Michael's class): questions the model skipped were scored blank for
    students who had written work.
  - 12 Oct 2026 (#125, Ricky): sign-flipped answers, mostly in LaTeX, were matched to the key.
- **Enforced by:**
  - Credit comes **only** from the model's `match`, mapped in `normalizeRecognizedResponses`
    (`lib/teacher-workflow.ts:496-556`).
  - A match is taken away when `provablyDifferent` says so (`lib/math-answer.ts:464`, used at
    `teacher-workflow.ts:508-509`). The direction is fixed: a match **stands unless the answer
    provably differs**. Requiring proof of equality instead was measured on 14 Oct against
    teacher-confirmed right answers and would have sent 130 of 216 in one class to Unsure.
    A key's label, a unit or noun the student left off, a thousands comma or prose around the
    answer is never a difference; a different value behind a unit/%/°/$, a different unit, a
    different number of values (± counts as two) or "x is 5" vs "x is 6" is.
    A mixed number is the whole plus the fraction ("1 1/2" and "1½" are 3/2, never 11/2),
    and a power is its value ("10" is not "10^2") -- since the 22 Dec 2026 audit.
    On a question whose wording asks for several things the order counts ("-3; 2" is not "2; -3"), except
    for solutions that share a letter ("x = 2; x = -3") or answer one question
    ("solve", "name two"; `partsInOrder`); the second solve of a key compares
    the same way. The unit is also read from everything the student wrote (`wrongUnit`),
    because the model is asked to leave units out of `finalAnswer`; an answer with a wrong
    unit gets its own group, so credit for "12 cm³" never reaches "12 m³".
    Pasted keys and typed student answers share one reader (`parseAnswerKey`). When a test
    uses a number twice and the text does not give one answer for each, none is placed and
    the screen says so (`unplacedNumbers`).
  - A `match` that read no answer ("", "?", "[unreadable]") and a `blank` that came with an
    answer both contradict themselves, so both are Unsure, with the text kept (`readText`).
  - Two more contradictions the real AI made in the live accuracy run (22 Dec 2026). A `match`
    whose written answer has the same shape as its final answer but other numbers or signs, and
    differs from the key ("4x + 7" given as "2x+7", or "24 cm²" given as "42", `misreadFinal`,
    `misreadForm`), is Unsure; so is
    a choice letter that is not the key's. Multi-part answers are not checked this way. An `other` that is a plain number
    equal to the key ("1.25" for 5/4) stays "other", uncredited, but
    no mistake is suggested for it and Grade by question says it has the key's value (`sameValueAsKey`).
  - An answer that was rubbed out or crossed out with no new one is the teacher's to decide, even
    when it can be read and is right. The AI says how each answer looks (`mark`, not stored) and
    `verdictAsSeen` turns a `match` on a rubbed-out or crossed-out one into Unsure. The app cannot
    see the page, so this is only as good as what the AI reports. Light pencil and a new answer
    beside an old one count as usual.
  - A question that is missing, reported twice, or short of parts becomes Unsure
    (`normalizeRecognizedResponses` in `lib/teacher-workflow.ts`).
  - The verdict rules are `VERDICT_RULES` and `gradingExtras` in `lib/analyze-shared.ts`.
  - The Unsure group is `groupAnswers` at `teacher-workflow.ts:1066`.
  - The green bar only confirms clean matches (`autoGradedToConfirm`, `:1224-1237`).
- **Guarded by:**
  - `tests/invariants/never-correct-when-wrong.test.mjs`: a fuzz over integers, decimals,
    fractions, LaTeX `\frac`/`\dfrac`/mixed numbers, Unicode minus and `x =` prefixes, plus a
    check that skipped answers go to Unsure;
  - `tests/grading-followups.test.mjs`: swapped parts and wrong units;
  - `tests/verdict-contradictions.test.mjs`: the two contradictions from the live run;
  - `tests/grading-lesson-audit.test.mjs`: empty matches, written "blanks", mixed numbers,
    powers, points, rubrics above 4 points;
  - `tests/sign-flip-latex.test.mjs`, `tests/grading-verdicts.test.mjs`,
    `tests/confirm-matches-confidence.test.mjs`;
  - `tests/invariants/sign-guard-units-parts.test.mjs` (G14): the hidden differences are
    caught, and 50 right-but-differently-worded answers keep their match.
- **NO TEST YET:**
  - "never blank when written": a model `blank` verdict on an answer that has text still wipes
    the text (gap G13).

**R5. Grading one student or group never changes another's grade.**
- **Why:** 12 Oct 2026 (#126 round 3, Ricky's question 8). "Grade on their own" lived only in
  the browser. A pulled-out student merged back into their old group, "Change" re-graded them,
  and the green bar confirmed them.
- **Enforced by:**
  - `applyGroupScore` touches exactly the ids it is given (`lib/teacher-workflow.ts:1169`);
  - a `gradedAlone` response is always a group of one (`:1040-1057`) and is never on the green
    bar (`:1230`);
  - the flag is persisted (`20261013120000_response_graded_alone.sql`).
- **Guarded by:** `tests/invariants/grading-isolation.test.mjs` (a fuzz of every Grade-by-question
  action) and `tests/graded-alone.test.mjs`.
- **Note:** a student graded one by one from the Unsure group is **not** marked `gradedAlone`.
  Once they share an answer and a credit with a group, they join it, and "Change" on that
  group moves them too. That is by design; it is the reason "Grade on their own" exists.

**R6. Re-reading a test never silently clears existing grades.**
- **Why:** #134 (13 Oct 2026). Re-reading the questions wiped every student's responses with
  no warning.
- **Enforced by:**
  - `gradesClearedByReread` and `rereadWarning` (`lib/teacher-workflow.ts:1465`, `:1482`);
  - `components/confirm-reread.tsx`, wired in `components/teacher-scan.tsx:116` and in
    `components/teacher-assessments.tsx` (dialog near `:709`).
- **Guarded by:** `tests/reread-confirm.test.mjs`, which also scans the source: every
  re-read button must go through the confirmation.
- **Re-scanning** students' work (G5, fixed in code by the G5 PR): `mergeStudentResponses` and
  `applyScannedGroups` keep confirmed (verified) grades unless told `replaceConfirmed`; the class
  scan's `saveAll`, the one-student "Check student work" and the review screen's "Upload
  pages" ask first with the exact count
  (`confirmedGradesAtRisk`, `rescanWarning`, `ConfirmRescan` in `components/confirm-reread.tsx`):
  keep my confirmed grades / replace with the new scan / cancel. Guarded by
  `tests/invariants/rescan-keeps-confirmed.test.mjs`.
- **Re-scoring writing** (G18, fixed in code): "Replace writing" / "Add writing" in
  `components/teacher-assessments.tsx` (`WritingReview`) asks first when the student has
  confirmed trait scores -- keep my confirmed scores / replace with new scores / cancel, with
  the count (`writingReplaceWarning`, through `ConfirmRescan`) -- before anything is uploaded
  or scored. `replaceWritingResponses` keeps verified trait scores unless told
  `replaceConfirmed`. Guarded by `tests/invariants/writing-replace-keeps-confirmed.test.mjs`.
- **"Add student work": act now, or just navigate — never remember** (Michael, 2 Dec 2026,
  Android/Brave: on a writing test he saw "2 camera options", and the top one "scrolls the page down
  to the bottom one" instead of doing anything). The page-header **"+ Add student work"** button
  (`components/teacher-assessments.tsx`, the `PageTitle` action) opens the **class-set camera** —
  the same camera `ClassScanPanel`'s "Scan student work" opens (`setCameraOpen(true)`) — on **every**
  test type, and the page **stays on `/assessments`** for every subject (it never routes to `/scan`).
  The design stores **nothing** about a tap beyond the bounded 3-second hold described below. Three earlier rounds all stored the camera intent and
  replayed it, and each replay was a bug: a stranded request inherited by the wrong test, a request
  honoured *after* the teacher closed the camera, a note that never cleared (#222, blockers across
  three reviews). The third review replaced the storage outright:
  - `ClassScanPanel` hands the parent a **live opener + readiness state** through `onCameraControl`:
    a `{ state, open }` object re-reported whenever readiness changes, and `null` on unmount (a prop
    callback in an effect — `teacher-class-scan.tsx`, `openCameraNow`/`cameraControlState`). `state`
    is `ready` (test set up, session resolved, scan step up), `blocked` (a saved matching
    screen is up), `unready` (`!preparationGaps(a).ready`), or `loading` (the scan session hasn't
    reported back — `!(sync.loaded || !sync.synced)`, so `groups` isn't yet trustworthy as "is a
    matching screen up?").
  - The header reads `cameraControl` (held in `teacher-assessments.tsx` state). **One tap opens the
    camera whenever the panel is mounted and the test is set up** — when `state === "ready"` **or**
    `state === "blocked"` the header calls `cameraControl.open()` **directly**, no state round-trip,
    no request object, counter or ack. `blocked` opens exactly like `ready`: since the keep-the-matching
    fix (below) adding pages onto a saved matching no longer throws it away, so there is no reason to
    withhold the camera over it. From every other step the header switches to the Student-work tab
    (`?tab=responses`, and for writing `setWritingUpload("class")`) and holds the tap (the 3-second
    hold below); only if the hold runs out unopened does it scroll the panel into view — the in-panel
    camera button (`.class-scan-panel .guided-primary`) on the scan step, otherwise the matching
    screen (via `.assessment-tabs`, `scroll-margin-top: 84px`) — for the teacher to tap from there. The default tab (no `tab` param) is `questions`
    (`teacher-assessments.tsx:190,233`), so a tap from the Rubric/Questions tab always navigates first;
    it is never "one tap" unqualified.
  - **One exception, bounded: the 3-second hold** (Michael, 14 Dec 2026: from a test's first tab the
    camera "still drops it down" -- the navigate path only scrolled to the in-panel button, so it took
    two taps; Troy chose the hold, 15 Dec). When the tap has to navigate (panel not mounted, or
    `loading`), the header also sets `pendingCameraTap` -- a **ref**, never state, storage or the URL --
    to `{ id: <this test>, until: now + CAMERA_TAP_HOLD_MS (3000) }`. When the panel next reports
    `ready`/`blocked` for that test within the window, the header calls `open()` and clears the ref;
    `unready`, a different test, an expired window, leaving the Student-work tab, or **any other touch,
    click or key press** (a capture-phase `pointerdown`/`keydown` listener added by the tap itself) clears
    it unopened -- so a teacher who taps the in-panel camera button herself and closes it inside the
    window is never followed by the held tap reopening it. The header tap also sets the tab directly
    (`setTab("responses")`), because the tab strip changes tabs in local state only and the URL can
    already say `tab=responses` while Rubric/Questions shows.
    So the camera opens on one tap from Questions/Rubric when the scan session answers within 3 s. The
    scroll to the in-panel button (`bringPanelIntoView`) runs **only if the hold runs out unspent**
    (a session slower than 3 s) -- never at the tap: Michael, 15 Dec, on the live first version, "it
    still scrolls down, but now opens it" (the scroll ran under the camera, so closing it left him at
    the bottom of the page). A hold dropped by her own touch scrolls nothing either.
  - **One camera button on screen** (Michael, 15 Dec: "why do we need both buttons? One is enough").
    On the Student-work tab, while the class-set panel shows its own "Scan student work" button (state
    `ready` or `loading`, or the panel still mounting), the header's "+ Add student work" is **not
    rendered** (`panelCameraShown`). It stays on every other tab (one tap opens the camera), on a saved
    matching screen (`blocked`: the panel shows no camera button then, so the header is how pages are
    added -- including a matching emptied to `[]` by undo, which the panel now reports as `blocked`
    because its scan-step button renders only while `groups` is null), when the test is `unready`
    (disabled, as before), and in writing's one-student view. It is the **last** header action, so
    when it hides under the finger nothing (Delete, Remove from this class) slides into its place. A session read that
    errors settles the panel at once (it can still scan), so the held tap opens the camera then too.
    Nothing outlives the window, the teacher's next touch, a reload, or the test. Proven by
    `scripts/browser-check/add-student-work-camera.mjs` scenarios 8/8b/8c/8d/8e (and 1-5, 7 updated:
    header taps are made from the first tab), `add-student-work.mjs` (one button on Student work, no
    scroll left under the camera) and `keep-matching.mjs` scenario 8 (same-URL taps from Rubric).
  - **Otherwise a tap that cannot be honoured is dropped in favour of navigating.** It is never
    queued, retried, or replayed beyond the hold above. If the panel isn't mounted, or
    the session is still loading (`loading`), the tap navigates to the Student-work tab (bringing
    that screen into view only once the hold runs out) — and only navigates when that actually changes the address, because `go`
    to the same path is a `pushState` (`lib/navigate.ts:25-27`), so repeated taps used to cost a Back
    press each, every one landing on the same screen; the hold (and its fallback scroll) still runs
    when the navigation is skipped. **No advice, nothing destructive to tap** (an earlier draft disabled the button with a
    "tap Start over" line; More options → "Scan a page" opens the same camera anyway, so that line
    was false, and at the time `reset()` also cleared with no confirmation, so it was dangerous —
    removed. "Start over" now asks first, but pointing a teacher at it to solve a problem she does
    not have would still be wrong). A saved matching screen (`blocked`) is no longer in this list:
    it opens the camera like `ready` (above). The **only** disabled state is `unready`
    (`!preparationGaps(a).ready`), main's pre-existing behaviour. Nothing survives to fire later on a
    different screen or the wrong test. This is the opposite of the old "a tap is never dropped": here
    an un-actionable tap IS dropped, on purpose, because navigating is always safe and replay never was.
  - Because nothing is stored and there is no camera URL flag, a reload or Back opens nothing, every
    tap on `?tab=responses` opens afresh (no latch), and no `camera=` param is ever left to strip.
  `useScanSession` settles its `loaded` flag and flags `error` on **every** failure to reach the
  account — a thrown fetch, a non-ok status (500/401), or a malformed body — so the panel never hangs
  in `loading` and the header always falls back to navigating; the old silent "check your internet"
  camera note is gone (a genuine sign-out is handled by the workspace fetch redirecting to `/login`).
  The writing panel shows **one** primary camera action; "One student at a time" (`onUseSingle`) is
  under the panel's **More options** disclosure (math/reading's secondary page-at-a-time actions were
  already there). A writing test's **header** shows a writing summary — the subtitle "Check the
  rubric, then add each student's writing." and the cells **Rubric traits**, **Students scored** (with
  "N confirmed by you") and **Pages added** — in place of the math wording (Standards alignment /
  Questions to review / Answer key: Confirmed); math/reading headers are unchanged. Guarded by
  `tests/add-student-work-camera.test.mjs` (the live-opener shape, nothing stored),
  `scripts/browser-check/add-student-work.mjs` (one-tap open from a ready panel, close, reload, layout,
  header), `scripts/browser-check/add-student-work-camera.mjs` (position-asserting, writing AND math:
  taps #1/#2/#3 each open; a not-ready panel navigates and the camera button lands in the viewport;
  the camera stays closed after close even once a delayed session resolves; a stranded intent never
  opens on another test; reload/Back never reopen; a not-ready test's button is disabled and a forced
  click is inert) and `scripts/browser-check/writing-one-student.mjs` (the one-student file picker
  names its types and does not force the phone camera; "Take a photo" opens the app camera).
- **Keep the matching: adding or removing a page never discards it** (Michael, Dec 2026). Once a
  teacher has matched a class, four page operations used to call `setGroups(null)` and throw her whole
  matching away, silently: `addPages` (file picker / this-student camera), `addCameraGroups` (Import
  from Photos), `landCameraStudent` (the in-app camera handoff), and `undoLast`. Now:
  - The three **add** paths capture the run before any `await` (`shownRunRef.current`) and, instead of
    nulling `groups`, call `appendMatching(landed, groupsOf)` once the pages land. It reads the names
    on **only** the new pages (`readNamesFor`, the subset-capable name pass extracted from `gradePages`
    — strips and grouping can be any subset of a scan), builds a row per added student with
    `resolveScannedGroups` offset past the run's existing pages (`base = run.ids.length`), gives each
    new row a unique `added-<uuid>` key (so it never collides with the existing `group-<i>` keys),
    and appends to `shownRun`, `pageUploadIds` and `groups`. Every already-matched student stays
    matched; only the new pages are unmatched and only they go through the name pass. A no-op when no
    matching is up, so the add paths call it unconditionally (a plain scan is unchanged). The
    `shownRunRef` is updated synchronously so a burst of camera students (one `onFinish` fans out
    serial `queueCameraStudent` calls) each append onto the previous one. The name read is awaited,
    so before writing anything `appendMatching` checks the run is still the one it started from; if
    Start over, a save or a fresh grade replaced it meanwhile, the added pages are **not** written
    into the new run's page list — they stay in the piles, outside any row, kept for the next grading.
    The best guess on an added row is redone with the students already matched on screen counted
    (`resolveScannedGroups` only sees the added rows), so it does not suggest a student the matching
    already holds while another candidate is free.
  - **Writing only.** On a questions set (math/reading) `appendMatching` is a no-op: a row there
    means graded answers, the name pass does not grade, and `applyScannedGroups` skips an answerless
    row on save — so an added row would make the teacher pick a student and then drop the pick. The
    added pages instead stay outside the matching, named by the "N scanned pages are not in a row
    that will be saved (… added after grading …)" notice, kept by `keepForNextGrading` after the save
    and graded on the next Grade. No name read is spent on them. Every matched student stays matched.
  - `undoLast` removes **only** the undone page from the matching via `removePageFromMatching(bodyId)`:
    it drops that page's slot from the run's positional `names`/`ids`/`nameIds` (shifting later indexes
    down). The row lists are each filtered by their own key — `pageIndexes` by run index, `pageUploadIds`
    by upload id — never one by a position found in the other. On a **writing** set the row that held
    the page loses just that page (and goes if it was the only one). On a **questions** set the row that
    held it leaves the matching **entirely**: its answers were read off all its pages at once, the undone
    page included, and a page is usually undone because it was the wrong one. Its other pages wait
    outside the matching for the next grading. Every other row keeps its match.
  - **Survives a reload.** `groups` is part of `ScanSession` and is already synced and restored
    (`applyRemote`), so the preserved matching comes back from the account — **no new workspace field
    and no migration** (`sync_workspace`/`get_workspace_json` are untouched). The per-page name reads
    behind the rows are **not** persisted, so `applyRemote` rebuilds a minimal `shownRun`
    (`ids = pageUploadIds`, empty `names`, null `nameIds`) when a matching is restored and there is no
    live run — enough to append a new student's row and to drop an undone page's slot after a reload or
    a handoff from the other device (a split still needs a fresh grade). It only rebuilds when there is
    no live run, so a sync poll never clobbers the richer run a local grade just set, and only when
    every restored row passes `rowLinesUpWith(row, pageUploadIds)` (`lib/scan-session.ts`: each
    `pageIndexes[i]` points at that row's `pageUploadIds[i]`; `belongsToRun` is the same test). A
    misaligned restored matching gets no run, so no index is shifted on it: an add leaves it as it is
    (the added pages wait outside any row), and an undo removes, **whole**, any row holding the undone
    page — matched by upload id — so the page is never left on a row and saved to that student. The
    same whole-row removal applies, with a run, to a row holding the page that does not line up with
    the run (rows the other device wrote).
  - **Added pages go in a pile of their own.** Over a matching the open pile is usually the last
    matched student's, so `addPages`, `addCameraGroups` and the first camera student in
    `landCameraStudent` open a new pile first when `addOpensNewPile(piles, groups)` says so: a
    matching is up and **every** page of the open pile is held by a row. If the open pile has a page
    outside the matching (the rest of a student whose row a questions-set undo removed), the added
    page may be a retake of that student and joins the pile as before. Left in that pile, a later re-grade (after a failed
    score, out of credits) would read them as one more page of that student's work, and the writing
    12-page cap counted that student's pages against the new one.
  - **Nothing is added during a save, and nothing is saved during an add.** The save works out what to
    keep from the piles as it starts and replaces them when it ends, so a page landing in between was
    wiped with no message. "Score"/"Confirm & save" is disabled and `saveAll` returns while
    `busyScanning` (an add, a photo import, a camera student uploading in the background); and
    `ready()` refuses an add while a save runs — a file pick is not taken, camera pages stay in the
    camera's saved copy with the "kept in the camera" message. Every page control in the panel
    (Scan a page, choose files, Retry, Leave it out, Undo last, Next student, Start over, One student
    at a time) is disabled while `saving`, and `retryPage`/`undoLast` return during a save: the save
    has already taken the rows it is scoring, so a page undone mid-save left the screen and was still
    scored to its student, and a page retried mid-save landed and was wiped. `saveAll` also refuses
    while a page of this device's is waiting to be retried: the save ends by starting the next scan
    fresh, which cleared that page and its camera copy with no message.
  - Known gaps (not fixed here): over a matching each separate file pick is its own student, so a
    two-page student added one photo at a time becomes two rows (on writing, the save then asks for
    one paper per student); and a retried page that lands is not added to the matching.
  - Two devices with the matching up at once: merged paper by paper since 22 Dec 2026 (§1.11).
  - The clears that remain are deliberate and correct: `reset()` (Start over), `startStackScan` (a new
    whole-stack upload replaces everything), and `keepForNextGrading` (runs *after* the matched
    students were saved). The pages `keepForNextGrading` keeps are the ones no **saved** row covers —
    pages with no row, and also a row the save skipped (a questions-set row with no answers or no
    name, a writing row whose score did not save). A student picked on such a row is **not** carried
    over: the next grade builds its own rows and reads the names again.
  - **Start over now asks first.** The two "Start over" buttons route through an `AlertDialog`
    (`confirmingReset`) that names what is lost in plain English — how many pages, that it also clears
    on the teacher's other devices, and that saved grades are untouched — with "Keep my pages" as the
    safe default; only "Start over" calls `reset()`. (This is a confirmation on a deliberately
    destructive action, not a substitute for the four fixes above.)
  - Hardening: `parseSession` coerces every matching-row field through `cleanGroup`, so a half-written
    or older-app `groups` row no longer crashes the panel into its error boundary (it dropped a row
    with no `detectedName` straight onto `firstNameRead`'s `.trim()`); a row with no key or no pages is
    dropped rather than rendered empty.
  - Guarded by `scripts/browser-check/keep-matching.mjs` (file-picker / photo-roll / camera-handoff
    add each preserve every matched student and add one new row; undo removes only its page; the
    preserved matching survives a reload and undo still works on it; a questions-set add leaves the
    matching untouched with the page named by the notice and no name read; a questions-set undo takes
    its whole row; Start over asks first, cancel keeps, confirm clears; the header opens the camera in
    one tap over a saved matching; a stuck session's repeated taps don't grow history —
    added pages sit in a pile of their own; Score is disabled while an added page is still uploading;
    undo on a misaligned restored matching takes the page off every row; a questions-set retake joins
    the undone student's pile; Score is refused while a failed page waits — position-asserting,
    412×915 Brave/Android and 1366×768). Every "still matched" assertion pins
    each page **by upload id** to its student, on screen (`data-upload-ids` / `data-student-id` on
    each `.name-match-row`) and in the account copy — never a search of the screen for names, which
    passed with three students' pages swapped. Also `tests/parse-session-groups-hardening.test.mjs`
    and `tests/row-lines-up.test.mjs`. It runs in CI's `browser` job.
- **Writing class set** (Michael Zotzman, grade 4 ELA, Android — 5 and 16 Nov 2026; rebuilt
  per the review of PR #218): a writing test's "Add student work" opens the **class-set camera**
  by default, like a math or reading test, with the one-student panel (`WritingReview`) kept as
  the secondary option ("One student at a time", now under the panel's More options / "Scan the whole class instead"). A link that
  names a student (`?student=`: "Back to student work" from a lesson, the one-student scan's "ready to
  review") opens the one-student panel on **that** student, and any other address is back on the camera;
  from 17 Nov 2026 until this fix (PR #248) it opened the
  camera step, and the one-student panel then showed the class's first student (found by
  `scripts/browser-check/rubric-levels.mjs`; pinned by `tests/writing-class-set.test.mjs`). "Add
  student work" still opens the camera whatever the link says. It is the
  **same component** as the math/reading class set — `ClassScanPanel`
  (`components/teacher-class-scan.tsx`), rendered for a writing assessment with an `onUseSingle`
  prop — so it reuses that machinery unchanged: the `ScanCamera mode="class"` camera with
  `onStudent`/`onFinish` (a photo of each page never leaves the camera's saved copy until it has
  uploaded), the scan session (`/api/scans/session`) and `resumeScan`, the up-front page
  reservation (`/api/scans/reserve`, the "doesn't fit your credits" 402 check), the matching-screen
  edits (reassign a pile to a student `chooseStudent`, rename `updateGroup`, discard a pile
  `toggleDiscard`, split a row `splitGroup`, and undo the last page), and the "no two piles to one
  student without resolving" rule — for writing made a
  **hard block** (a rubric score would overwrite the other pile's), where math only warns.
  (Single-page **Move/Swap/Undo across students** — `MixupPanel`, `lib/answer-mixups.ts` — is NOT
  part of any class-set flow, math or writing; it lives only in the one-student
  `StudentResponseReview` on the question-grading screen. The class set reassigns and discards
  whole piles, it does not move a single page between students.)
  Only the **grading step branches** (`writing = isWritingAssessment(a)`): a writing scan does the
  name pass + matching but grades nothing up front (an essay match is made from the name and the
  page, not from answers); the teacher checks the matches, then each student's pages go to the
  existing per-student `mode: "writing"` rubric call — **one call per student, all of that
  student's pages together** (one essay; cost is one credit per page, and the pages were already
  reserved so the call charges nothing again). Scores persist through `replaceWritingResponses`
  (keyed by the trait id, their own table — never `student_responses`), each student **saved as it
  finishes** so a reload or a locked phone loses no completed student, and a student already scored
  (judged from the workspace the loop itself just saved, not the render's assessment) is skipped on
  a resume (no double score, no double charge). **How the loop's saves chain (review of PR #218,
  round 3):** `save()` is unchanged from `main` — it sends the render-closure revision, so any
  ordinary save and a second tab still 409 on a stale write (R7). The class-set loop instead calls
  `saveWriting(next, sendRevision)` (teacher-app.tsx), which sends the revision the PREVIOUS loop
  save returned and hands back the new revision and workspace. Before each per-student save the
  loop re-reads `latestSaved()` (the module-level snapshot every save/reload keeps current) and
  **folds that student's pages and scores onto the latest workspace** (`foldWritingStudent` in
  `lib/teacher-workflow.ts`, shared with the test) — so a rubric the teacher edits mid-run is
  carried, not overwritten. The fold builds the saved student list from the LATEST `ws.students`,
  adding only the students this run created; it never copies a name, note, evidence or any field
  from the roster captured when the loop started, so a student renamed, noted or deleted elsewhere
  mid-run keeps that change (round-4 review). A held lock (a teacher save in flight) makes
  `saveWriting` return `locked`; the loop waits and retries. A genuine `conflict` (another tab
  moved the server) makes it `reload()` and re-fold onto the fresh copy. There is **no app-wide
  revision ref**; the chaining lives only in the loop. A dropped scoring call is retried
  once (`withRetry`); a 402 shows one out-of-credits message that names the real next button, and
  already-scored students' pages are not kept as ungraded. Per-student page cap is **12** (the
  one-student panel's; the server caps a request at 24). No new workspace field. No AI prompt or
  request-body change — the `name_strip` and `writing` requests are the ones already documented in
  `docs/student-data-flow.md` section 4 (the `name_strip` pass now runs on writing pages too, to
  match them to students; the `writing` request adds no name or roster). Guarded by
  `tests/writing-class-set.test.mjs` and `scripts/browser-check/writing-class-set.mjs`. (The writing trait grid bullet below, PR #217, is independent.)
- **Rubric top scores** (22 Dec 2026 audit). The AI may score a trait up to the rubric's largest
  top score (at least 4; it was a fixed 4, so a 5- or 6-point rubric could never be scored full),
  and each score is still cut to its own trait's top. Saving a rubric goes through
  `applyRubricEdit` (`lib/teacher-workflow.ts`): a trait whose top score changed keeps its levels,
  has its percentages worked out again and goes back to the teacher to confirm; a level above the
  new top is cleared. Before saving, the panel says how many confirmed scores need confirming again
  and how many are removed (above the new top, or on a trait that is gone). Re-making a test as a writing test also
  clears the old test's student progress (`createWriting`).
- **Writing trait grid** (Michael, 11 Nov 2026, "option A"; review of #217): a writing
  test's Class analysis tab shows rubric traits down the side, score levels **0..max**
  across (a confirmed 0 has its own box, so the box counts always sum to "N scored"), each
  box the count of students at that level, coloured by the level on the same 0–4 cuts as the
  DOK grid (`components/writing-trait-grid.tsx`, `writingTraitGrid` in
  `lib/teacher-class-analysis.ts`). The grid is sized by the **largest max** across traits
  (the defaults are 4/4/2), so a mixed rubric lines up: a smaller-max trait shows the levels
  it does not have as disabled cells and keeps its own "of N". A trait with an empty id is
  skipped (no duplicate React keys). Computed from the CONFIRMED rubric scores already on the
  responses (keyed by the trait id) — **no AI call and no new workspace field** (nothing
  added to `sync_workspace`/`get_workspace_json`). Tapping a box lists those students and
  offers "Reteach this trait" **only when the trait's standard is in the teacher's catalog**
  (otherwise a note, not a dead-end planner with no Generate button); it opens the lesson
  planner carrying only the trait name, the tapped level (and its meaning) and the **rubric's
  description of the trait** — **no per-level score counts** (removed in the review of #217:
  `how-we-use-ai.md` promises no mastery records are sent) and never a student name or
  writing (`writingTraitReteachNote`; the identity-minimisation rule in section 2 and
  `docs/student-data-flow.md` section 4). The reteach banner clears when the teacher picks a
  different standard. Guarded by `tests/writing-trait-grid.test.mjs` and
  `scripts/browser-check/writing-trait-grid.mjs`.

**R7. A stale browser tab never overwrites newer data.**
- **Why:** every save replaces the whole workspace (R1), so a tab that loaded before another
  tab's save would delete what that save added. No incident is recorded: the guard predates
  this repository's history (23 Sep 2026).
- **Enforced by:**
  - the revision check in `updateWorkspace` (`lib/teacher-server.ts:481`), made under a
    row lock inside `sync_workspace_if_revision`
    (`supabase/migrations/20261014051245_atomic_workspace_revision.sql`), and the 409 in the
    route (`app/api/workspace/route.ts:170-175`);
  - `readWorkspace` reads the revision before the data (`lib/teacher-server.ts:446-457`).
- **Guarded by:**
  - `tests/invariants/stale-revision.test.mjs`, which runs the real `updateWorkspace` against
    an in-memory database;
  - `tests/invariants/atomic-revision.test.mjs`: two (and five) saves carrying the same
    revision at the same moment, against a database that models the row lock, write exactly
    once; a missing function is a 500, never a fallback to the unlocked check (and the
    fallback is absent from the source); the reset takes the same locked path; and the migration locks the row and compares
    before it syncs. Proof on the database: `supabase/checks/atomic-revision-round-trip.sql`
    (two-session race script included; run it in psql).
- **Residual risk (deadlock):** `initializeWorkspace` (first load, no row yet, so it cannot
  collide with a locked save) and the SQL `reset_teacher_data()` still call `sync_workspace`
  directly, child tables first and the workspace row last. If one runs at the same moment as a
  locked save for the same teacher, Postgres aborts one with a deadlock error: a 500, nothing
  half-written. No test; see G4.

**R8. No student data in the public repo, CI logs, `app_events` or screenshots.**
- **Why:** CLAUDE.md and `docs/student-data-flow.md`. These are published commitments in
  `content/legal/`.
- **Enforced by:**
  - `scrubEventText` and `scrubDetail` (`lib/app-events.ts:126-195`), also re-applied on the
    server (`:364-381`);
  - `logAiFailure` stores counts and enums only (`lib/app-events-server.ts:42-67`);
  - the production monitor's `/api/monitor` returns counts and enum values only, and without
    the token only check names and pass/fail (`lib/production-health.ts`), and `scripts/production-monitor.mjs` publishes only the
    names of failing database checks (`PRIVATE_DETAIL`), never their counts (§1.14);
  - placeholder names in tests, fixtures and browser-check scripts;
  - `.gitignore` excludes the orphan-photo manifests.
- **Guarded by:** `tests/app-events-scrub-names.test.mjs` and `tests/app-events.test.mjs`
  (`app_events` only).
- **NO TEST YET for the repo, CI and screenshots.** Known leaks:
  - `scrubDetail` accepts **any key name** with a numeric value, so `{MariaLopez: 1}` would be
    stored;
  - the provider's error body (up to 400 characters) goes to server logs and to `scans.error`
    (`lib/analyze-server.ts:49-62`);
  - the workspace-save rejection log prints zod messages (`app/api/workspace/route.ts:147-153`);
  - `.github/workflows/golden-set-eval.yml` uploads `golden-set-report.txt`, which prints
    uncaught errors raw.

**R9. A database change is patchable in place: `set lock_timeout`, no DROP.**
- **Why:** migrations are applied by hand to production (`supabase/migrations/README.md`).
  - A `CREATE OR REPLACE VIEW` silently dropped another session's `security_invoker` flag
    (README).
  - A whole-body redefinition written against an old copy reverts other people's changes. This
    is why `20261012200000` onward patch the live definition with `pg_get_functiondef` and
    refuse to run if a fragment is not found exactly once.
- **Enforced by:** convention since `20261012190000`.
- **Guarded by:**
  - `tests/invariants/migration-safety.test.mjs`: from `20261012190000`, every file must set
    `lock_timeout` and may not drop a table, column, function, view, type, schema or index; a
    dropped policy or trigger must be re-created in the same file. Exceptions are named one
    statement at a time in `ALLOWED_DROPS` in that test, and only an index may be listed;
  - **the first exception:** `20261014051729_custom_standards_per_framework.sql` drops the
    index `custom_standards_key` on `(teacher_id, code)` (gap G8). A unique index cannot be made
    non-unique except by dropping it, and it rejected the same code in two frameworks. An index
    holds no data; the file builds the wider unique index and re-points `sync_workspace` at it
    first, in the same transaction;
  - **the second exception (#215 review):** `20261117023655_provider_deleted_at.sql` drops the
    partial index `scans_provider_copy_pending` to move it from `(created_at)` to
    `(provider_delete_attempts, created_at)` — the backfill now orders its pending set by attempts
    then age so a wedged row sinks to the back, and an index's columns cannot be changed in place.
    The file re-creates it under the same name in the same file, right after adding the column it
    indexes; an index holds no data;
  - **the third exception (15 Dec 2026):** `20261215210000_drop_leftover_custom_standards_key.sql`
    drops `custom_standards_key` again. Production's recorded copy of
    `custom_standards_per_framework` is a patch that never dropped it (production lost it by
    hand), so a rebuild from production's history kept the old key; on production it is a no-op;
  - `tests/invariants/workspace-field-round-trip.test.mjs`: replays every patch migration and
    fails where one would raise on the database.
  - the `migrations` job in `.github/workflows/tests.yml` (`scripts/db/rebuild-from-migrations.sh`):
    replays every file on an empty Postgres 16 with stand-ins for Supabase's own schemas
    (`supabase/rebuild/`), fails on the first file that does not apply, then saves and reloads a
    class. Added 15 Dec 2026, when the history was found unable to build a database: the first
    migration had no row in production's history, so a Supabase branch stopped at tbf_18
    (`supabase/migrations/README.md`, "Rebuilding from scratch").

**R10. Viewing another teacher's account is read-only.**
- **Why:** if a view-as session lapsed, the next save would write the teacher's classroom into
  the manager's account, and `sync_workspace` would delete the manager's own data
  (`lib/teacher-server.ts:140-150`).
- **Enforced by:** `assertNotImpersonating` and `writingTeacherId` (`lib/teacher-server.ts:151-168`),
  which refuse while the view-as **cookie is present**; the client refusal is at
  `components/teacher-app.tsx:322`. The cookie has no lifetime of its own (`impersonationCookie`):
  until 22 Dec 2026 it expired with the 30 minutes, which lifted the server's refusal at the very
  moment it was needed. It ends when the manager presses exit, or when `GET /api/workspace`
  answers with their own classroom because the session has lapsed (not when that load fails).
- **Guarded by:** `tests/security-audit.test.mjs`, `tests/admin-api-gate.test.mjs`, `tests/account-export.test.mjs` and
  `tests/account-deletion.test.mjs`.

**R11. A page is charged at most once, and no scan exists uncharged.**
- **Enforced by:** `unique (teacher_id, content_sha256)` and `create_scan` (via `open_scan`) charging in the same
  transaction (`20260923230158_a_scan_cannot_exist_uncharged.sql:68-139`); `settleCharge` in
  `app/api/analyze/route.ts:223-227`.
- **Guarded by:** `tests/retry-charges-once.test.mjs` and `tests/page-metering.test.mjs`.

**R12. No grading or lesson request carries the roster or a typed student name.** The name is read
from the page, and matched to a student on our side. The one request that does carry a roster is
importing it from a photo or PDF (`mode: "roster"`), which the two privacy pages describe.
- **Why:** CLAUDE.md: a mode once put a class roster in a prompt and contradicted four
  published pages for a day.
- **Enforced by:** `buildPrompt` (`lib/prompt-payload.ts`); matching happens only in
  `resolveScannedGroups` (`lib/teacher-class-scan.ts:751`).
- **Guarded by:** `tests/prompt-separation.test.mjs`. **Re-read `docs/student-data-flow.md`
  section 4 before any prompt change.**

**R13. A title, an odd number or a bad flag never fails a whole save.**
- **Why:** an over-long title once failed `assessments_title_check` and with it the whole save
  (#72).
- **Enforced by:**
  - titles clamped in the route (`app/api/workspace/route.ts:165-166`);
  - patched fields clamp or null bad values instead of raising
    (`20261012200000…:41`, `20261013120000`, `20261013130000`, `20261020050037`);
  - the `safe_int`, `safe_numeric`, `safe_bool` and `safe_date` casts.
  - Credit is a whole percent, so 2 of 3 is stored as 67. `pointsOf` (`lib/teacher-workflow.ts`)
    turns it back into the half point the teacher gave (2, not 2.01) wherever points are shown or
    added up. `percent_scale()` treats only values BELOW 1 as fractions (migration
    `20261222025000`), so a 1% credit is no longer saved as 100%.
  - `assessments.points_possible` is `numeric` and written with `safe_numeric`, only when it
    is above 0 and at most 1,000,000 (`20261023211236`, applied on
    production: `assessments.points_possible` is `numeric`, checked 2026-12-14). It was `integer` via `safe_int`, which dropped a 2.5 total on save; the bound
    also keeps out `NaN`/`Infinity`, which jsonb cannot hold.
- **Guarded by:** `tests/assessment-title-and-empty-read.test.mjs`.
- **NO TEST YET:** `createdAt` is cast with a bare `::timestamptz`
  (`20261008193825…:119`), so a malformed `createdAt` fails the whole save.

**R14. One save never holds two rows for the same database key.** `ON CONFLICT DO UPDATE`
fails the whole save if one statement touches the same row twice.
- **Enforced by:** `normalizeRecognizedResponses` emits one response per question
  (`lib/teacher-workflow.ts:501`); `mergeSplitGroups` merges two rows for one student
  (`lib/teacher-class-scan.ts:973`). Custom standards: the database key is the key the app
  uses, `(teacher_id, framework, grade, subject, code)`, and `sync_workspace` reads them through
  a `distinct on` that key (`20261014051729`, applied on production, checked 2026-12-14).
- **Guarded by:** `tests/invariants/no-wrong-student.test.mjs` (no student and question pair
  saved twice); `tests/invariants/custom-standards-key.test.mjs` (the upsert's target, the
  live unique indexes on `public.standards` after replaying every migration, the payload
  `distinct on`, the delete, and the catalog loader's de-duplication all use the same four
  fields). Proven on the database by `supabase/checks/custom-standards-round-trip.sql`.

**R15. The app's own doors refuse, whatever the database would do.** A write from another
website, an admin action by a non-admin, another teacher's file or scan in progress, and a
call past the daily money cap are each turned away in our code first.
- **Why:** `app/api/scans/session/route.ts` and the admin actions use the service role, where
  row-level security does not apply. On 22 Dec 2026 five of these checks could be deleted
  with the whole suite green.
- **Enforced by:** `guardOrigin` first in every write route (bar the Stripe webhook, whose
  signature is the proof); `requireAdmin` /
  `requireAppManager` first in every action in `app/admin/actions.ts`; the owner filters in
  `lib/teacher-server.ts` and the scan-session route; `enforceSpendGate`; the typed email in
  `app/api/account/delete/route.ts`.
- **Guarded by:** `tests/write-routes-check-origin.test.mjs` and
  `tests/owner-and-admin-gates.test.mjs`, which read the routes and actions from the source
  tree so a new one is covered on arrival, and `tests/spend-gate.test.mjs`.

---

## 3. Known risky areas

Where a small change has the widest effect, roughly in order.

1. **`sync_workspace` / `get_workspace_json`** (the migrations above). Each one is a single
   function for the whole classroom. A missing key is lost data (R2); a missing row is a
   deletion (R1); one bad value or duplicate fails every save for that teacher (R13, R14).
   Change it only with the patch-style migration, and prove it with a rolled-back round trip
   (`supabase/checks/*-round-trip.sql`).
2. **`components/teacher-app.tsx` `save()` and the context** (`:313-418`).
   - Every screen saves the whole workspace through this one function.
   - The context's `students` and `assessments` are **one class only** (`:395-398`); handing
     either to `save` deletes the other classes (R1).
   - The in-flight lock drops overlapping saves silently (G7).
3. **`lib/teacher-class-scan.ts`.**
   - Grouping, name matching and batching all join on **array positions and group numbers**:
     `slice[r.page]`, `groupIndexes[g.group]`, `gradedByGroup.get(i)`, `"group-" + i`.
   - An off-by-one, or anything that renumbers groups between the grading and the matching
     screen, moves answers between children with no error (R3; G1, G3).
4. **`lib/teacher-workflow.ts` `normalizeRecognizedResponses`, `groupAnswers`, `applyGroupScore`
   and `mergeStudentResponses`.** Every grade passes through these four. They decide credit
   (R4), isolation (R5) and what a re-scan keeps (G5).
5. **`lib/math-answer.ts`.**
   - It is the only thing standing between a model's mistaken "match" and full credit.
   - It folds case, strips spaces and cuts at words such as "is", "for" and "because"
     (`:90-105`), so it is lossy by design.
   - It must stay one-directional: it may take credit away, never grant it.
6. **`components/teacher-class-scan.tsx` resume and sync** (`gradeCaptured`, `gradePages`;
   `components/use-scan-session.ts`; `lib/scan-session.ts` `planResume`, `mergeSessions`).
   Progress is saved as whole-scan group indexes plus the `layout` they refer to. Anything
   that renumbers groups, or reuses progress without `planResume`, moves answers between
   children (G1, G3). A resume plans only the ungraded students; never skip by `nextBatch`.
7. **`app/api/workspace/route.ts` schema.** It is deliberately loose for assessments
   (`z.any()`). It will accept any field, and that field is then dropped by the database (R2).
8. **Migrations applied by hand.** Merging a PR does not apply its SQL. The app can ship ahead
   of the schema, and a field then round-trips in tests and vanishes on production. Confirm on
   production with the round-trip check before merging.
9. **Force-static screens keep a stale query in the URL** (`app/[view]/page.tsx`; found on Next 16.2.6, workaround kept and its browser check re-run on 16.5.3).
   Once a screen has loaded in full with a query (a refresh, a shared link, the phone reloading
   the tab), the client router keeps that route's cached URL — including its query — when the
   sidebar `<Link>` navigates back to it. `lib/navigate.ts` (`go()`) works around it for
   same-page pushes by going through `history.pushState`; a plain sidebar `<Link>` does not.
   This bit Lesson Planning hardest because `ReteachView` keys off `?lesson=`/`?standard=`: a
   teacher who opened a saved lesson, refreshed, then returned via the menu found it still on
   that lesson (Ricky, 17 Nov 2026). Fixed for the lessons view: a plain "Lesson Planning" menu
   tap sets `LESSONS_FRESH_KEY` in `sessionStorage`; the view, on its next mount (it remounts
   on `key={view + "-" + classroom.id}`), reads the flag and strips any stale open-param to the
   bare `/lessons` Start panel. Browser check: `scripts/browser-check/lesson-return-fresh.mjs`
   (`next build --webpack` + `next start`). An in-app "open this lesson" never sets the flag, so
   deliberate opens still work. Any other screen that comes to key off its query would need the
   same guard.

   **Every non-deliberate door into `/lessons` starts fresh** (review of #216). The flag is set
   from two places, and nowhere else: (a) the sidebar "Lesson Planning" `<Link>` tap from another
   view, and (b) the shared `go()` wrapper (`components/teacher-app.tsx`) whenever it navigates
   to the **bare** `/lessons` from a different route — `!u.search && location.pathname !== "/lessons"`.
   That (b) covers the Classes "Class super grid" shortcut and the guide's "Open lesson plans"
   link (both `go("/lessons")`), which otherwise re-opened the force-static router's stale
   `?lesson=` (Ricky's path landing on `/lessons?lesson=plan-1`). A deliberate open carries a
   param (so `!u.search` skips it) and a reset already on `/lessons` is a same-route pushState
   (so `location.pathname !== "/lessons"` skips it), so neither is wrongly stripped.

   **Same-page "Lesson Planning" tap** (already on `/lessons`, so no remount and the flag is
   never read): the sidebar `preventDefault()`s the stale same-path `<Link>` and dispatches the
   `LESSONS_MENU_TAP` window event instead; `ReteachView` listens and returns to the Start panel
   in place, through the same unsaved-work confirm as the "New lesson plan" button — and waits,
   with a "still being written" note, while a generate is running (`aiBusy`).

   **Opening a specific standard past the stale query** (Ricky, 7 Nov 2026; Classes → Class
   insights → "Plan the next lesson", item 8). A cross-page `go("/lessons?standard=X")` is not
   reliable — the force-static router can serve `/lessons` with a stale `?lesson=` from an earlier
   open, and `ReteachView` reads `?lesson=` before `?standard=`, so it opened the old lesson.
   Fixed by handing the code over out-of-band: the caller stores it in `sessionStorage`
   (`LESSONS_OPEN_STANDARD`) and goes to the **bare** `/lessons` (which starts fresh and strips the
   stale query first); once stripped, `ReteachView` reads the stored code and opens it with a
   SAME-PAGE `go("/lessons?standard=X")`, which `useSearchParams` does follow. Browser check:
   `scripts/browser-check/lesson-plan-next.mjs`.

## Lesson Planning: data-driven follow-ups (Ricky, 7 and 13 Nov 2026; merged to `main` in #219)

- **A wrong answer to a bare sum gets a note.** `lib/lesson-check.ts` works out practice and
  exit-ticket questions that are only a sum ("What is 6 × 7?") in the browser (no AI, nothing
  sent, nothing stored): "Check this answer: 6 × 7 is 42, not 48." beside the answer key, and a
  line above the tabs. Word problems and sums inside worked answers are not judged: a rounded
  step or a wrong sum printed on purpose looks the same as a slip, and a false alarm is worse
  than a miss. No note is not a sign that an answer was checked. Tests:
  `tests/lesson-check.test.mjs`, `scripts/browser-check/lesson-slips.mjs`.
- **A math lesson's questions are solved a second time** (GRADE-17, Troy, 22 Dec 2026). Once the
  lesson is on screen, `checkAnswers` (`components/teacher-planning.tsx`) sends its practice and exit
  questions, never the printed answers, as a `key_check` with `problems` (free, limits in §1.17). Nothing
  waits for it: what came back is put beside each question by its wording, as `check`, wherever that
  question is by then, and is stored when the plan is next saved. `checkDiffers` (`lib/lesson-check.ts`)
  puts a note on a printed answer that does not hold the number found. It judges plain numbers in the same
  units only, so no note is not proof. A check that fails or takes over 45 seconds is said. So is a wrong
  answer found once the teacher has moved to another screen, by its question. "Add question"
  does the same for its one question. A check with `problems` is refused if it carries a page or a test.
  It shares the free allowance of a test's key check (20 and 3 for each page paid, §1.17): a lesson earns
  3 and uses 1, plus 1 for each question added, so only someone who adds many questions and grades almost
  nothing could run out, and would then be told to check a test's key themselves. A teacher who has never
  paid for anything has no allowance: a question added to a library lesson is kept, and said to be unchecked.
  Live run on 8 lessons: one of 56 printed answers was wrong, and it was the only one flagged.
- **A lesson for one student or a group is aimed at their confirmed kinds of mistake** on that standard
  (GRADE-16, `studentMistakes` in `lib/teacher-class-analysis.ts`): fixed-list names, no count and no one's
  name, shown under the Focus line. Not for an extension, and never with the class counts of a DOK-grid,
  cluster or next-unit lesson. Tests: `tests/lesson-second-check.test.mjs`,
  `scripts/browser-check/second-check-and-story.mjs`.
- **Writing is scored with the question and story on the test** (GRADE-20, `sourceForWriting` in
  `lib/prompt-payload.ts`). Both are kept in the test's `passage`, the question on a first line starting
  "Question: " (`lib/writing-source.ts`), so nothing new is stored. Added on the Rubric tab. Scores already
  given do not change. Live run on ten made-up answers, three times: 18, 19 and 16 of 30 trait scores in the
  range set beforehand without the story, 28, 28 and 29 with it.

- **The page is the class's data, then two ways to act on it.** `/lessons` opens on the class
  super grid, then a green **Data-Driven Lesson Planning** block: **Reteach a Standard** (starts on
  the weakest graded standard, `weakestStandard`), **Plan your Next Unit**, and **Saved lesson
  plans**, in that order ("Start from scratch" is kept as a quiet link).
- **A super-grid box plans its DOK next step.** Tapping a cell shows the same next step as the test
  DOK grid — Reteach / Offer targeted practice / Offer optional reinforcement / Offer extension
  activity, from `cell.level.nextStep` with the level's colour — for a standard the teacher picks
  from the cluster (the weakest by default). It opens `/lessons?standard=…&intent=<nextStep>&
  cluster=…&dok=…`; the planner recomputes the cluster cell's error-type counts from its own grid
  (`superGridCellErrors`) and sends `cluster` + `dok` + `errorTypes` (no student data). The old
  "Plan a pre-teach lesson" button is gone; the `preteach` request path remains in the planner but
  is no longer linked from the UI.
- **Plan your Next Unit** (`?start=nextunit`, `NextUnitStart`) builds a lesson for catalog
  standards the class has NOT been tested on, aimed at the class's common errors so far
  (`classCommonErrors`): `intent: "nextunit"`, the chosen code as `standard` plus the rest as
  `alsoStandards`, and the class error-type counts as `errorTypes` — codes and counts only, the
  same billing path (full + flow, one `lessonRun`) as any Generate. No common-error data yet → it
  still generates, and says so. The picker draws from `catalog` = `catalogFor(w, grade, framework)`,
  which already includes the class's **custom and shared** standards, so a grade 9-12 class whose
  standards are all custom/shared still has a next unit (the "every standard tested" message shows
  only when `untested` is truly empty). The picker caps the whole selection at **four** standards
  (review of #219). See docs/student-data-flow.md section 4.
- **Teaching Approach** is now the Visual / Hands-on / Auditory switch inside the **Lesson Flow**
  section (every Generate writes all three), not a standalone control; the separate "Teaching
  approach" tab is gone and its approach-specific framing moved under the switch (review of #219).
  The pre-generation panel says "We'll generate three approaches" with no up-front menu.
- **Two free-text inputs, kept apart (review of #219 round 2).** The **theme or backdrop** is an
  optional flavour field, capped at 200 chars in the browser AND the server (`analyzeInput.theme`,
  and `lessonRequestBase` cuts it too), in its **own `theme` field** (not `text`), never pre-filled.
  The editable **Focus line** (`focusText`, shown when `showFocus`) is the gap to target; it is
  prefilled from the observed misconception (`?student=`/`?students=`; never the app's own "check the
  original work" notes, which share that field -- `studentObservation` in `lib/read-notes.ts`; the
  grading AI no longer writes misconceptions, so this is usually empty), a writing trait's rubric
  wording (`?trait=`), or a reopened plan's saved focus (`?lesson=`), and rides as **`text`** — the
  teacher can edit it, as on main. A saved plan's single `notes` field **stores the focus** (no new
  Lesson field); reopening loads it into the Focus line and leaves the theme empty, so a plan with
  long notes regenerates without overflowing the 200-char theme cap (the BLOCKER). See section 4.
- **Class analysis names a standard it leaves out.** Its cards come from the class's standards list,
  so questions on a code that list does not have are not in them; `standardsNotListed` says which,
  on the page and in the report. The student page lists such records under "Other standards in
  their work" (a rubric trait on W.4.2.B, where the list has W.4.2).
- **A grid box's name starts with the words on it** (WCAG 2.5.3, voice control), then the standard or
  trait and level as `.sr-only` text: never an `aria-label` in other words. `.dok-cell-dok` ("DOK 1")
  is visually hidden on a computer, not `display:none`, so the name keeps it.
- **Mastery-level colours (Ricky, 1 Dec 2026 — intentional switch of blue and green): Beginning
  red, Approaching yellow, Proficient GREEN, Exceeding BLUE**, set once in `lib/mastery-levels.ts`
  (`tone`) and painted through `levelClass`/`.tone` + the `level-*` CSS everywhere (grids, legends,
  meters, student card bands, the print report's `lv-*`, the next-step buttons — so "Offer optional
  reinforcement" is green and "Offer extension activity" is blue). The `level-green`/`level-blue`
  CSS is unchanged (green stays green); only the table's tone assignment flipped, so every surface
  follows. The green "Data-Driven Lesson Planning" heading was neutralised to ink so it is not read
  as the now-Proficient green beside the super grid. `tests/invariants/level-colours.test.mjs` fails
  if any mapping ever puts Proficient on blue or Exceeding on green.
- **The classroom switcher is locked while a lesson is being written.** The planner dispatches
  `LESSON_GENERATING_EVENT` on every `aiBusy` change; the app shell disables the switcher and shows
  "Your lesson is still being written" — switching classes mid-generate spent the credit and
  dropped the lesson.

## Sign-in, email links and password reset (14 Dec 2026)

- `/login` (`app/login/page.tsx`) has three teacher modes: sign in, create account (`?mode=signup`),
  and **forgot password** (`?mode=reset`, or "Forgot your password?"). The reset form calls
  `resetPasswordForEmail` with `redirectTo` = `/auth/callback?next=/reset-password` and shows the
  same message whether or not the address has an account. After a send the button rests on "Link
  sent": each request replaces the browser's PKCE verifier, so a second click broke the first email's
  link (and opening that one first then broke the second). A reload, a second tab or "Send another
  link" can still replace it, so the message says only the newest email's link will work. The admin
  card has its own "Forgot your password?" (to the teacher form; same account).
- `safeNext` (`lib/auth-messages.ts`, used by `/login` and `/auth/callback`) parses `next` and keeps it
  only if it resolves on this site, returning that resolution (path, query, hash). A string check let
  `/\host` and `/<tab>/host` through, both read as another host: `/login?next=/%5Cevil.example` sent a
  teacher off-site after signing in. `authMessage` puts the Supabase errors a teacher can meet in plain English.
- Every email link (sign-up confirmation, password reset) returns through `/auth/callback`, which
  trades the code for a session (`exchangeCodeForSession`) and redirects to `next`. The code can
  only be traded in the browser that asked for it (PKCE), so a link opened on another device fails.
  A failure redirects to `/login?error=confirmation`, which now shows what went wrong (before, no
  screen read it: a blank sign-in form).
- `/reset-password` (`app/reset-password/page.tsx`) checks for a session; without one it offers a
  new link, with one it sets the password (`updateUser`) and opens `/app`. Browser check:
  `scripts/browser-check/password-reset.mjs` (needs a build with
  `NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co`; every Supabase call is mocked).
- A reset link always opens the reset page (22 Dec 2026, `lib/password-recovery.ts`):
  `/auth/callback` reads the new session's `amr` claim and sends a `recovery` session to
  `/reset-password` whatever `next` says; a reset link it cannot use (expired, used, other
  browser) goes to `/reset-password?link=invalid`, the page's "expired" state, instead of
  sign-in. If Supabase ever drops `redirect_to` (not on its Redirect URLs list) it sends the
  browser to the bare Site URL with `?code=<uuid>`; `RecoveryRedirect` (root layout) forwards
  such a code on the home page only to the callback. Only the home page: on the live site the
  callback's redirect arrives with the link's query still on it
  (`/reset-password?code=...&next=...`, a code already traded), so any other page must ignore it.
- Supabase Auth URL settings (Management API, not in this repo): Site URL
  `https://gradelume.com`; Redirect URLs `https://gradelume.com/**`,
  `https://www.gradelume.com/**`, `https://teachersbestfriend.netlify.app/**`,
  `http://localhost:3000/**`. Deploy previews are left off on purpose (they have no live
  database).

## Account emails (send-auth-email, 22 Dec 2026)

- Supabase Auth's **Send Email hook** points at the edge function `send-auth-email`
  (verify_jwt off). It checks the Standard Webhooks signature with the secret
  `SEND_EMAIL_HOOK_SECRET` (the same value is on the hook), renders the email and sends it
  through Resend (`RESEND_API_KEY`). It uses no Supabase key. Every type is covered:
  recovery, signup, invite, magiclink, email_change (one email to each address),
  reauthentication (a code, no link). The button is Supabase's own `/auth/v1/verify`
  address, exactly what `{{ .ConfirmationURL }}` would be; the dashboard email templates are
  no longer used while the hook is on.
- From `GradeLume <noreply@mailappsender.com>`, Reply-To `support@gradelume.com`, footer
  "This inbox isn't monitored. Just hit reply and it reaches us." Owner notices go to
  `support@gradelume.com`. Those rules and the layout live in
  `supabase/functions/_shared/resend.ts` and `_shared/email-templates.ts`; any new email
  (contact form, help desk, receipts) uses them. Tests: `tests/auth-email-templates.test.mjs`.
- **If the function fails, the account email fails** (Supabase shows the person an error).
  Switching the hook off in Auth > Hooks falls back to the built-in mailer, which only
  reaches the Supabase team's own addresses. Errors: the function's logs, `send-auth-email
  failed <type> <Resend's reason>`; no address is logged.
- Auth email rate limit: 30 an hour (`rate_limit_email_sent`).
- Deploy: `POST /v1/projects/<ref>/functions/deploy?slug=send-auth-email` with
  `verify_jwt: false` and all three files (`send-auth-email/index.ts`, both `_shared` files).

---

## Screens: accessibility and exports (22 Dec 2026)

- Text colours in `app/globals.css` meet WCAG AA (4.5:1) in all 10 colour themes.
  `scripts/browser-check/accessibility.mjs` (in CI) measures them; a new grey must pass it.
- Every dialog and sheet gives focus back to what opened it (`components/ui/return-focus.ts`).
  Radix does that only for its own triggers, and ours are opened by state.
- Every spreadsheet download passes its text through `plainCell` (`lib/csv-safe.ts`): a name read
  off a paper that starts with `=`, `+`, `-` or `@` stays text instead of running as a formula.
- The public pages carry no bracketed placeholders (`tests/public-pages-no-placeholders.test.mjs`);
  the legal drafts in `content/legal/` still do.

## Public pages (rebuilt 22 Dec 2026)

- `app/(marketing)`: Home, For teachers, For districts, Pricing, Contact and the legal pages, styled only
  by `marketing.css` (`m-` and `ls-` classes). The old site was one long page; `old-links.tsx` sends its
  shared `/#pricing`, `/#districts`, `/#how` and `/#coverage` links on to the page that holds them now.
- **The 3D story on Home** (`components/marketing/living-stack.tsx`, scene in `living-stack-scene.ts`,
  loaded after the page) follows the scroll. The words are plain HTML. No WebGL or a blocked file leaves a
  picture of the stack; reduced motion or no script lays the chapters out one after another. The
  steps on the right are buttons that scroll to a chapter. The wheel is smoothed by `lenis`, on Home only
  and never with reduced motion; touch and keys scroll natively. A slow computer gets a lower 3D
  resolution, then no idle float, before it drops frames.
- **What the pages may claim** is limited by what the app does: no accuracy figure, no invented quotes or
  customers, no saying why a student missed a question. The students, papers and scores shown are made up.
- **For districts** sells first and reassures second: benefits with real screens, a suggested first step,
  then the privacy facts (`#privacy`), whose wording is unchanged. It says plainly that there is no
  district dashboard; change that answer if one is built. The 84% is Pew Research Center, April 2024.
  Its hero is the district film
  `public/tutorials/districts.mp4` (`scripts/tutorials/districts.cjs`, about three and a half minutes); it
  repeats the page's claims, so a change to one of those means remaking it.
- Prices and credits come from `lib/marketing-plans.ts` (the `plans` table, with a fallback copy).
- **Videos:** Home shows the sales film `public/tutorials/story.mp4` (about three and a half minutes) and
  For teachers the six step videos, one between each pair of sections. All are made by `scripts/tutorials/`
  on the sample class. Remake them when a screen or a claim they make (price, credits, 14 days) changes.
- `scripts/browser-check/public-pages.mjs` (in CI) walks the menu, the old links and the fallbacks.

## First-login onboarding and the walkthrough (written 2026-12-22 against `claude/project-thread-ybckku`, not yet live)

- **Where a teacher is with it** is `settings.onboarding` (`new`, `started`, `skipped`, `done`, plus
  `hideSteps` and `home`), stored whole with the other settings, so there is no migration. Only
  `firstWorkspace` (`app/api/workspace/route.ts`) writes `new`. No value means an account from
  before this: it is offered the walkthrough on Overview and How to use, never sent through it.
- **Welcome** (`components/onboarding/onboarding.tsx`): name and school, a first class, then the
  offer of a walkthrough. The class is saved while the sample class stays open; `endOnboarding` moves
  the teacher to their own however it ends: declined, ended part-way or finished, or the tab closed on it
  (put right the next time the app is opened). Shown around again, they go into the sample class and
  back to the class they came from.
- **Never while viewing another teacher's account:** `readOnly` hides the welcome, the list and every
  start button, and drops a walkthrough left running in that tab.
- **Walkthrough** (`walkthrough.tsx`; steps in `lib/onboarding.ts`): lights the element carrying the
  step's `data-tour`. **Rename or remove a `data-tour` and its step goes with it.** Everything else
  is covered, so only the lit thing can be tapped.
  - It makes no AI request and changes no class. That is why it opens a test only in the sample
    class: opening a teacher's own can start a question read or a `key_check`.
  - The rest of the page is `inert` while it runs (`isolate`), so a screen reader cannot reach what
    the cover hides.
  - One part started from How to use ends with that part and records nothing.
  - The step showing is in `sessionStorage` (`tour-store.ts`), not on the account.
  - On a phone the menu drawer is non-modal while it runs (`guided` in `components/ui/sidebar.tsx`),
    or the drawer would close on, and take focus from, the walkthrough's card.
- **Set-up list** on Overview: read from the teacher's own classes and tests each time; nothing stored
  but `hideSteps`.
- **Guarded by:** `tests/onboarding.test.mjs` and `scripts/browser-check/onboarding.mjs`.

## The logo and the name (written 2026-12-22 against `claude/project-thread-7kp3xc`; logo merged as `00db4ab`, name change built, not yet live)

- Every on-screen logo is `BrandLogo` (`components/brand-logo.tsx`, one file:
  `public/brand/gradelume-logo.png`): public header and footer, `/login`, `/reset-password`, the app
  sidebar and its loading screen, and the admin sidebar. Its dark green letters vanish on the dark
  panels, so those pass `plate`, which puts the logo on white in every color theme. The theme does
  not tint it. The tab icon is `public/brand/gradelume-favicon.png`; home-screen icons are in
  `public/icons/`. Guard: `tests/brand-logo.test.mjs`.
- The written name is GradeLume too (Troy, 22 Dec 2026): page titles, the installed app's name and
  label, printed footers, the student report, the data export, the "wrong address" notices
  and the legal pages (name only; no promise changed). Web addresses, the contact email, the repository and the
  Supabase and Netlify project names keep the old name. Guard: `tests/brand-logo.test.mjs`.

---

## 4. Open gaps

These are ways the code breaks the rules today. Each one is reproduced or confirmed by
reading the code, as marked. None has a test in the suite, because each test would fail on
`main`; a fix should land together with its test.

- **G1. Resuming after the piles changed re-mapped saved answers by index** (R3).
  - **Fixed in code by the G3 PR (#140):** progress records its `layout`; `planResume` refuses
    a resume unless the pages are exactly the layout's, and the run then plans only the
    ungraded students (`planRemainingBatches`), waiting on an in-flight job only if it was
    sent for exactly those students (`inFlightMatches`). Pages added, removed, reordered or
    merged in from the other device now stop and ask (`askToRegrade`).
  - **Fixed in code by the G1 PR (#144, stacked on #140):** on save, pages no SAVED row
    covers are kept on screen for the next grading (`pagesWithoutRow`, `keepForNextGrading`)
    instead of cleared with the rest: pages the other device merged in mid-grade, the rest of
    a run that stopped part-way, and rows the save skips (no answers, a cleared name). A row
    the teacher discarded counts as handled. Like `reset()`, it clears the account copy first
    (`sync.clear()`), so the saved rows cannot be merged back; the kept pages are saved as a
    new scan. Guarded by
    `tests/invariants/scan-pages-not-dropped.test.mjs`.
  - The other device writing a stale copy just after the save's DELETE no longer brings the
    saved rows back: it is refused, and lets go of them too (22 Dec 2026, §1.11). The 409 retry in
    `components/use-scan-session.ts` applies the other device's state mid-run (unchanged; holding it back was tried and removed after review, because it
    could resurrect a just-saved class and drop the other device's pages from the server).
  - Reproduced 14 Oct: the wrong-student part of G1 was the name-split path (G3's
    mechanism). With the teacher's own camera piles, group numbers follow the piles in
    order, so a page added to a pile stayed with the right student even on main.
- **G2. A front page with no name, in a stack without declared piles, joins the student before
  it** (R3; by design, `lib/teacher-class-scan.ts:270`). A child who forgot to write their name
  is graded as the previous child. Since 22 Dec 2026 a paper longer than the rest of the stack
  is asked about (`unassigned: "long"`, §1.7), so what is left is a stack with no usual length:
  fewer than three papers of one size, or sizes too mixed. The camera's "Next student" piles avoid it, but the desktop
  whole-stack upload and Import from Photos with no split do not.
- **G3. FIXED in code (G3 PR, awaiting review). A failed whole-stack upload resumed as ONE
  student, wearing the wrong name** (R3; reproduced with the lib functions, 14 Oct; guarded by
  `tests/invariants/scan-resume-layout.test.mjs`). What it was:
  - `startStackScan` grades by name (`components/teacher-class-scan.tsx:992-993`). If it fails
    partway, its progress survives, and the auto-resume (`:401-408`) runs `gradeCaptured`,
    which passes the single pile `[N]` (`:926-929`).
  - The resume is accepted. Group 0's saved answers (the first student's) then attach to one
    row holding **every page**.
  - `pickRead` names that row after the **most confidently read name in the whole stack**. In
    the reproduction, Ana's answers were pre-filled under Ben.
- **G4. FIXED (migration applied by hand 14 Oct 2026; fallback removed). The revision check
  was not atomic on Supabase** (R7). Two saves carrying the current revision that arrived
  together both passed; the second whole-workspace replace won, and whatever the first added
  was deleted.
  - The fix: `sync_workspace_if_revision` checks the revision under a row lock and syncs in
    the same transaction (`supabase/migrations/20261014051245_atomic_workspace_revision.sql`;
    `lib/teacher-server.ts:342-354`, `:481`). The reset (`replaceWorkspace`) takes the same
    path. Guarded by `tests/invariants/atomic-revision.test.mjs`.
  - Confirmed in real use on 14 Oct: 4 of 4 production saves went through
    `rpc/sync_workspace_if_revision` with 200, none on the fallback. The fallback (the
    PGRST202 branch, the check-then-write in `updateWorkspace`, the `"missing"` break in
    `replaceWorkspace`) is removed; a missing function is now a 500.
  - **Residual deadlock risk:** `initializeWorkspace` and the SQL `reset_teacher_data()` still
    call `sync_workspace` directly, which locks the child rows first and the workspace row
    last, the reverse of the locked save. Run at the same moment for one teacher, Postgres
    aborts one (a 500, rolled back, nothing half-written). `initializeWorkspace` only runs when
    there is no row, so a locked save cannot hold it. `reset_teacher_data()` is the real case,
    but nothing in the app calls it (SQL editor only), so it needs someone running it by hand
    while that teacher is saving.
- **G5. FIXED in code (#147, awaiting review). Re-scanning a student replaced their
  teacher-confirmed grades with no warning** (R6). Confirmed grades are now kept by default
  (`mergeStudentResponses`, `mergeSplitGroups`, including grades on questions the new read
  does not cover), and all three paths that re-read a student's work ask first: the class
  scan's Save, "Check student work", and the review screen's "Upload pages" / "Take a
  photo" (`components/teacher-review.tsx` `uploadPages`, which now also layers pages instead
  of replacing every answer). `tests/teacher-class-scan.test.mjs`, which had pinned the silent
  replacement as intended, was changed with a note.
- **G6. A matching-screen row with an empty name is silently not saved**
  (`components/teacher-class-scan.tsx:1021`).
  - It is reachable: the second half of a split is named `two.detectedName || ""` (`:1131`).
  - The Save count still includes the row.
- **G7. Overlapping saves are dropped with no message** (`components/teacher-app.tsx:330`).
  `save()` returns `false`; Grade by question returns early on `false` with nothing shown
  (`components/teacher-review.tsx:446`, `:458`). A fast second click can look saved and not be.
- **G8. Two custom standards with the same code fail every save** (R14; confirmed by reading
  the SQL).
  - Custom standards are unique on `(teacher_id, code)`
    (`20260909214251_tbf_21_workspace_facade_columns.sql:20-21`).
  - The catalog loader de-duplicates by framework, grade, subject **and** code
    (`components/teacher-classes.tsx:730-734`).
  - Loading two frameworks that share codes (California and Common Core both use `3.OA.A.1`)
    puts two rows with one code into the payload, and `ON CONFLICT` raises.
  - Reproduced 14 Oct on a full replay of `supabase/migrations` (PGlite): "ON CONFLICT DO
    UPDATE command cannot affect row a second time".
  - **FIXED (migration applied on production; checked 2026-12-14):**
    `20261014051729_custom_standards_per_framework.sql` keys custom standards on
    `(teacher_id, framework, grade, subject, code)` and drops the old index (the one R9
    exception). The live unique index is `custom_standards_identity_key` on those five
    columns. The round trip `supabase/checks/custom-standards-round-trip.sql` was not re-run
    for this check.
  - Still open: the "resolve standard links" step in `sync_workspace` links a question to a
    standard by **code** only, so with one code in two frameworks the question's
    `standard_id` points at either row. Reports that group by `standard_id` could count it
    under the other framework; the app itself reads `standard_code`.
- **G9. Upload recovery could return a purged file. FIXED 26 Oct 2026:** `findUploadByHash`
  now skips rows with `purged_at` set. The purge took only 200 rows per table per run, and
  each class-scan page creates two rows; since 14 Dec 2026 the repo's edge function keeps
  taking batches until none is due (50-second budget; a batch that moves nothing stops the
  run) and answers 500 when it could not delete everything due
  (`tests/photo-retention.test.mjs`). Live since 2026-12-15: the repo copy was deployed as
  version 2 that day and the cron job's HTTP timeout raised to 60 seconds (the 5-second
  default would have cut a long run off; the budget is checked between batches, so a run can
  go slightly past 50 seconds). Both checked read-only on production 2026-12-15. Version 1, the 200-row copy, also lacked the
  repo's `regression-fixtures` skip; version 2 has it.
- **G10. The reuse cache key is looser than the read it caches.**
  - The page hashes are sorted and de-duplicated, so a reordered set gets the old order.
  - The passage is keyed by length only.
  - `answer_key` results carry the **old assessment's question ids** and are reused without
    re-running `finalizeAnalysis` (`lib/analyze-server.ts:299-322`; `app/api/analyze/route.ts:119-121`).
  - No student data is involved, but a wrong key grades everyone wrong. Today this is limited
    to async scans (§1.10).
- **G11. Custom standards lose their skills, misconception, example and DOK on reload** (R2).
  `sync_workspace` writes none of them (`20261008193825…:278-288`). The teacher's own "skills"
  field in Standards > Add (`components/teacher-insights.tsx:167`) is gone after a refresh.
  - **FIXED (migration applied on production; checked 2026-12-14):** `20261014051729` writes skills,
    prerequisites, next, vocabulary, misconception, example, dok, source and officialCode into
    the row's `meta` jsonb, and `get_workspace_json` reads all of them back (prerequisites,
    next and vocabulary were hard-coded `[]`).
  - **Neither the defaults nor the catalog's values are frozen.** The reader and
    `normalizeStandard` fill every missing extra (skills `[]`, DOK 2, a stock misconception
    and example) from the shared catalog or a default, the client sends them back, and
    `StandardsLoader` (`components/teacher-classes.tsx`) copies catalog rows whole. Storing
    any of that would freeze a snapshot into every teacher row on its first save after the
    migration, and a later catalog refresh would never reach it. So the save stores only the
    teacher's real differences:
    - lists only when non-empty; misconception and example only when they differ from the
      stock texts (both apostrophe forms); DOK only when it is not 2;
    - and no key whose value equals the shared catalog's copy of the same standard
      (`teacher_id` null, active, same framework, grade and code -- the reader's match).
    - A row with nothing left stores `meta` NULL.
  - The reader merges per key, `catalog || teacher`: the teacher's values win, the catalog
    fills every key the teacher has not set, including a later refresh.
  - **Rule this creates: an empty or default value means "inherit from the catalog".** A
    teacher cannot clear a field to empty, or keep a value equal to an old catalog value once
    the catalog changes, where the catalog has that standard: the catalog's value shows. The
    same holds for DOK: a teacher's 2 cannot beat a catalog 3. No screen reaches any of this
    today: Standards > Add creates district standards, which have no catalog row, and nothing
    edits a saved standard's extras or DOK. A screen that edits them must store an explicit
    override first.
  - Guarded by `tests/invariants/custom-standards-key.test.mjs` (the merge; the stock texts
    and DOK match `normalizeStandard` and `get_workspace_json`; the save compares against
    the catalog row with the reader's match); proven on the database by
    `supabase/checks/custom-standards-round-trip.sql` steps 5-7 (step 7: catalog v1, teacher
    loads and saves, catalog refreshed to v2, the teacher sees v2 and keeps their own example).
- **G12. FIXED in code (G12 PR, awaiting review). An unrostered child whose name is a
  near-variant of a rostered child was pre-filled as that child** (R3; reproduced 14 Oct;
  guarded by `tests/invariants/no-near-name-prefill.test.mjs` and the near-name pairs in
  `tests/invariants/no-wrong-student.test.mjs`).
  - What it was: `matchRosterStudent`'s fuzzy tier scored "Christina Lee" against "Chris Lee"
    at 0.947, "Josefina Ruiz" against "Jose Ruiz" at 0.940 and "Danielle Kim" against
    "Daniel Kim" at 0.970, all above `PREFILL_SCORE` (0.9).
  - Now: `resolveScannedGroups` pre-fills only when `givenNameMayPrefill` holds:
    - the written given name is the roster's (case and accents aside), or a short form from
      `SHORT_FORMS` that belongs to **exactly one** full name (so "Sam" never pre-fills
      Samantha: it may be her brother Samuel). Forms that are given names in their own right
      (Liam, Leo, Jack, Bella, Nathan…) are not short forms here;
    - and, when both carry a family name, the surnames are the same, or the shorter is an
      initial or a dotted abbreviation ("C.", "Ga."): "Maria Garza" is not Maria Garcia, and
      "Amy Lin" is not Amy Li;
    - and a short form never pre-fills when the class holds a sibling it could stand for
      ("Danny Kim" with Daniel and Daniela Kim).
    - `SHORT_FORMS` is narrower than `NICKNAMES` (translations, misspellings), which still
      drives suggestions. Anything else is a suggestion, one tap away.
  - Still open:
    - a first name alone ("Maria") pre-fills the only rostered Maria (an exact given name
      by Troy's rule);
    - reversed names ("Garcia, Maria") are a suggestion: one tap per child where a school
      teaches "Last, First" -- a tradeoff to put to the teachers;
    - a roster entry that is only a first name ("Maria") fits any "Maria …" at 1.0.
- **G13. FIXED in code (22 Dec 2026 audit). A model `blank` verdict erased text the student
  wrote.** A `blank` that comes with an answer, or with "?" / "[unreadable]", is now Unsure and
  keeps the text (`readText` in `lib/teacher-workflow.ts`, R4). "(blank)", "no answer" and a bare
  answer line still count as blank.
- **G14. FIXED in code (#143). The sign guard was off for keys with units, %, °, ±, `$`, a
  second part, or "x is"** (reproduced 14 Oct). `provablyDifferent("-12", "12 cm³")`,
  `("-50%", "50%")`, `("±3", "3")` and `("2; -3", "2")` were all `false`, and `compareAnswers`
  said "same" for `"x is 5"` vs `"x is 6"`. Now a lone number or a list of numbers is read past
  its label and unit (`quantity`, `valueList` in `lib/math-answer.ts`); anything those cannot
  read falls back to the old check, never to "different". Guarded by
  `tests/invariants/sign-guard-units-parts.test.mjs`. Still not caught: "5" for "5/x" (a
  different variable is not a provable difference in value).
- **G15. Camera shots are deleted from the device before they upload**
  (`components/scan-camera.tsx:671`, then upload in `components/teacher-class-scan.tsx:544-573`).
  An upload failing partway loses the remaining pages.
- **G16. Student work outlives the 48-hour purge on devices and in sessions.**
  `class_scan_sessions` keeps transcribed answers and names read for 7 days; the localStorage
  draft is expired only when it is read; camera shots in IndexedDB never expire. All of them
  sit on shared school devices. Check `docs/student-data-flow.md` against this.
- **G17. FIXED in code (#140). A stack upload followed by camera piles lost the camera piles'
  boundaries** (R3; #140 review). Now only the stack pile is split by names
  (`groupMixedPiles`); guarded by `tests/invariants/scan-resume-layout.test.mjs`.
- **G18. FIXED in code (G18 PR). "Replace writing" discarded confirmed rubric scores with no
  count or confirmation** (R6; #147 review). It now asks Keep / Replace / Cancel with the count
  of confirmed trait scores, and keeps them unless the teacher chooses Replace (see R6). Manual
  answer entry in `components/teacher-scan.tsx` still overwrites confirmed answers with what the
  teacher types (deliberate, noted).
- **G19. A grading batch that returns valid output with no usable student is still charged**
  (found 15 Dec 2026 by failure injection, confirmed by reading the code). The analyze route and
  the poll route confirm a `class_scan` batch's pages whenever the model's output parses;
  `deliveredNothing` (hand the pages back) covers only an assignment read with no questions.
  So a batch whose answers all name groups that were never sent (`finalizeAnalysis` drops them)
  is charged and delivers nothing. Grading the same pages again is free (a page is charged once
  per content, §1.3), so the teacher pays only once either way; they lose the credits only if
  they give up on those pages. Rare (the model has to answer for no student it was sent).
  **Decided 16 Dec 2026 (Troy): keep it.** The batch stays charged and grading it again is
  free. This is the intended behaviour, not an open bug; do not add a refund for it.
  Since 15 Dec the teacher at least keeps the pages on screen to grade again (§1.7).
