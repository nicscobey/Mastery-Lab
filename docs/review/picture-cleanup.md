# Review: cleaning up unused pictures and files

Branch `picture-cleanup`, from `61f4bf8` (the `release-dec20` merge: every
earlier batch, syllabus included). Answers "Waiting for you" item 9 in
`docs/review/README.md` ("clean up"), with the recommendation as written:

> A picture uploaded in an editor but never saved, or brought in by a Canvas
> import that was then cancelled, stays in storage and counts toward the
> teacher's storage. Once a day, remove only files that no question, choice,
> explanation, passage or import points at and that are more than 2 days
> old, and list what was removed in a log the teacher can read.

## What it does

- **Once a day** (Vercel Cron, 11:30 UTC, about 3:30 AM Pacific, half an
  hour before the other two jobs), `/api/picture-cleanup` removes every
  stored picture and file that nothing points at and that is more than 2
  days old. Files go through Supabase Storage, so the stored bytes are
  deleted too, not just their rows.
- **Two places only:** the question picture store (`question-pictures`:
  bank and video question pictures, Canvas import pictures) and the file
  store (`content-files`: pictures and files in instructions, resources,
  the syllabus, unit File items, Canvas pages). No other bucket is ever
  listed or removed from: the database names these two and nothing else, and
  the app removes only from these two even if the database answered with
  another (a unit test checks a made-up `hand-in-photos` is ignored).
- **The teacher sees it** under **Class settings › Storage**, below the
  meter: "Pictures and files that nothing uses (added but never saved, or
  from an import you cancelled) are removed after 2 days.", then one line
  for each of the last 5 days something was removed, newest first, for
  example "Removed 3 unused pictures (1.2 MB) on Dec 21." or "Removed 1
  unused picture and 1 unused file (8 KB) on Dec 20." The meter goes down
  by the same amount.

### What counts as "used" (anything that can't be confirmed unused is kept)

A file in a teacher's folder is chosen only if **all** of these hold:

- **Question pictures:** no bank question picture (question, choice or
  explanation) and no video question picture (question, choice or feedback)
  points at it, and no Canvas import still under way (not done, not
  cancelled) lists it.
- **Files:** no item uses it (practice and assessment instructions,
  resources, syllabi, unit File items), no row anywhere refers to it by a
  link to the file (found from the database's own list of links, so one
  added later counts too), no Canvas import under way lists it, and the
  teacher didn't add the same file again in the last 2 days (the editor
  may be holding it, unsaved).
- **Both, as a second check:** its id (and a file's fingerprint) appears in
  no text or JSON column of any table at all: a picture marker left in a
  choice, a passage's text, a pending video edit, a draft, an answer. The
  only places not searched are the file's own record, the cleanup's own
  log, and finished or cancelled imports' lists.
- **More than 2 days old**, which protects uploads in progress and import
  previews.
- **A name STEMwise makes**, in the folder of a real account
  (`<teacher>/<id>.webp|.jpg`, `<teacher>/<fingerprint>`). Anything else is
  never chosen.

If any check can't read what it needs, the run stops with an error and
removes nothing.

## Migration

`20270214120000_mastery_lab_picture_cleanup.sql`. Applied to the local
database only.

- **`content_files.last_added_at`** (new column, `now()` for every existing
  row). `register_content_file` is replaced (same signature, same checks)
  and now also sets it when the teacher adds a file they already stored.
  Because existing rows start at the migration's time, nothing stored before
  this goes live is removed for 2 days.
- **New table `file_cleanups`**: one row per removed file (teacher,
  store, picture or file, its name when it had one, size, when). RLS on: a
  teacher reads only their own rows; nobody writes it except the job.
  Signed-out visitors and students read nothing (DB test).
- **New table `private.file_cleanup_claims`**: the files one run picked,
  until it finishes. Not readable by anyone but the job's functions.
- **`claim_unused_files(key, teacher, limit)`** (anon, needs the job key):
  picks up to 100 files a store as above, writes a claim for each and
  forgets a file's record (`content_files` row). One run at a time.
- **`finish_file_cleanup(key)`** (anon, needs the job key): each claimed
  file that's gone from Storage is written to the teacher's log; one still
  there is kept and unclaimed.
- **`file_cleanup_may_remove(bucket, name)`** and **two Storage rules for
  anon** (`file_cleanup_read`, `file_cleanup_remove`): Storage lets the
  job remove a file only if it was claimed in the last 10 minutes **and** is
  still unused at that moment (checked again: a picture row or import added
  since, or the same file added again, and Storage refuses).
- **`my_file_cleanups()`** (teachers): the last 5 days with removals, by
  day in Pacific time.
- Grants: everything revoked from public, anon and authenticated, then
  only what's needed (the two job functions and the rule to anon; the log
  to teachers). Every function has `search_path = ''`.
- Nothing about scores, grades, attempts or answers changes.

**Can the database go live before the code? Yes.** Everything is new
except `register_content_file`, which behaves the same for today's code
(it only also stamps `last_added_at`). Nothing removes anything until the
new code's cron calls the job.

**Spot-check SQL** (after `db push`; read-only):

```sql
select count(*) as logged from public.file_cleanups;  -- 0 until the first run
select count(*) as files, count(*) filter (where last_added_at is null) as missing_stamp from public.content_files;  -- missing_stamp 0
select policyname, roles, cmd from pg_policies
 where schemaname = 'storage' and tablename = 'objects' and policyname like 'file_cleanup%' order by 1;
  -- file_cleanup_read {anon} SELECT; file_cleanup_remove {anon} DELETE
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as teacher
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('claim_unused_files', 'finish_file_cleanup', 'file_cleanup_may_remove', 'my_file_cleanups')
 order by 1;
  -- claim/finish/may_remove: anon true, teacher false; my_file_cleanups: anon false, teacher true
-- What the first run could remove at most (question pictures only, before the second check), by teacher:
select split_part(o.name, '/', 1) as teacher, count(*), pg_size_pretty(sum((o.metadata ->> 'size')::bigint)) as size
  from storage.objects o
 where o.bucket_id = 'question-pictures' and o.created_at < now() - interval '2 days'
   and not exists (select 1 from public.question_pictures p where p.path = o.name)
   and not exists (select 1 from public.video_question_pictures p where p.path = o.name)
 group by 1;
```

## Deploying

- **No new settings.** The job uses `CRON_SECRET` and `CALENDAR_SYNC_KEY`,
  both already in Vercel for the school calendar sync (and the key's hash
  already in the hosted database). If either is missing the job answers
  401 or 503 and removes nothing.
- `vercel.json` adds a third daily cron, and `lib/supabase/proxy.ts` lets
  `/api/picture-cleanup` past the sign-in redirect, like the other two jobs
  (the browser test caught this: without it the cron would have landed on
  the sign-in page).
- The cron line: Vercel's Hobby plan allows daily
  crons; if Vercel ever refused the deploy over it, that line is the one
  to look at.

## Decisions

1. **The school calendar's job key is reused** rather than adding a new
   one: both are server-only daily jobs, and a new key would mean a new
   Vercel setting plus a hash typed into the hosted database at deploy
   time. The database checks the key the same way (only its hash stored,
   retired keys refused).
2. **Removal goes through Storage as the signed-out (anon) role**, not with
   a service key. STEMwise has no service key anywhere and this keeps it
   that way: Storage can remove a file only while the job has it claimed
   (10 minutes at most, normally a second or two) and it is still unused.
   The trade-off: during that window someone with the public app key who
   guessed a claimed file's exact name could also read it. These are files
   nothing uses, about to be deleted, so I judged that acceptable.
3. **"Used" is checked twice** (the known places, then a search of every
   text and JSON column for the file's id). The search makes the job
   future-proof: a new feature that stores a picture id somewhere is safe
   without touching the cleanup. It costs one pass over the text columns a
   run, only when there are candidates. If it ever grows too slow for the
   database's time limit, the run fails and removes nothing (Vercel's cron
   log shows 502).
4. **Finished and cancelled imports don't count as using a file.** A
   finished import's used pictures and files are already in its questions
   and pages; what's left (a question that stayed behind) is unused. An
   import still under way keeps its files, and so does a failed one (to be
   safe); starting a new import cancels a failed one, and then its leftover
   files go too.
5. **The log is one row per file**, shown as one line per day (last 5
   days with removals). File names are kept in the log (for a later "show
   which" if wanted) but not shown, to keep the card short.
6. **"Picture" vs "file"** in the line: everything in the question picture
   store, and image types in the file store, are pictures; the rest (PDFs,
   documents, audio, video) are files.
7. **Days are Pacific time**, like the rest of the app's defaults.
8. **Up to 100 files a store a run.** More than that waits for the next
   day; the job never piles up.
9. **The run can be limited to one teacher** (`?teacher=<id>`), still only
   with the secret; Vercel never sends it. The browser test uses it so it
   never touches another test's files (or, with `--shared-db`, the hand-test
   accounts' files).
10. **The editors' own removal is unchanged.** They still remove a picture
    right away when it's taken out before saving; the cleanup is the
    safety net for what they miss.

## Checks

All on this branch's last code change (`lib/supabase/proxy.ts`); the
catalog inventory change after it is DB-test only and the full DB suite
was rerun after it.

- **Typecheck** (`next typegen` + `tsc --noEmit`): passed.
- **Lint** (`eslint`): passed, no warnings.
- **Build** (production): passed.
- **Unit tests:** 708 passed, 0 failed (5 new in
  `lib/test/file-cleanup.test.ts`: only the two buckets are ever removed
  from, even if the database listed `hand-in-photos` or `course-imports`;
  batches of 100; a failed batch still finishes; a refused or odd claim
  removes nothing; the log line's wording).
- **DB tests, full suite:** 558 passed, 0 failed (5 new in
  `supabase/tests/picture-cleanup.test.mjs`, run as anon the way the job
  runs, with Storage's removal done as anon under the bucket rules):
  - the job refuses without the key, with a wrong key, and as a signed-in
    teacher; nothing is claimed or removed;
  - question pictures: a file used by a question picture, a choice
    picture, an explanation picture, a marker in a choice with no picture
    row, a passage's text, a video question's picture, and an import under
    review is never chosen; an unused one older than 2 days and one from a
    cancelled import are; an unused new one isn't; a name STEMwise doesn't
    make and a folder that isn't an account are never chosen; the storage
    meter goes down by exactly the removed bytes;
  - files: used by instructions, a unit File item, a resource, a passage's
    text (no use row) and an import under review are kept; an unused one,
    an orphan (uploaded, never recorded), a cancelled import's and one
    taken out of its item are removed with their records; one added again
    today is kept; the log names and sizes them;
  - Storage removes only a claimed file that is still unused (a picture row
    added after the claim, or the same file added again, and Storage
    refuses; a claim older than 10 minutes is refused); another bucket's
    file is never claimed or removable, and a claim for another bucket
    can't even be written;
  - the log: each teacher reads only their own (by day, Pacific time);
    another teacher, a student and a signed-out visitor read nothing.
  - The catalog's inventories (`catalog.test.mjs`, `student-home.test.mjs`)
    now name the new table (105 tables, 102 readable by teachers), the
    three anon functions and `my_file_cleanups`.
- **Browser tests, full suite** (`npm run test:e2e`, Chromium and WebKit):
  "Full suite: 478 passed, 2 failed, 0 flaky, 18 skipped". The 2 failures
  are `41-lab-speed` (titration and density, "draws 30+ frames a second":
  19.95 and 19.84). Rerun once on its own: density passed, titration
  failed again (20.55 frames a second). This branch changes nothing in the
  labs; the same titration failure shows in the earlier runs of `main` on
  this machine (`e2e-speedmain.log`), so it is the machine's speed, for
  the quiet-machine rerun of spec 41 that's already planned.
  - New `e2e/84-picture-cleanup.spec.ts` (Chromium), with the real local
    Storage: the job answers 401 without the secret and with a wrong one;
    with it, `{claimed: 2, removed: 2, kept: 0, bytes: 8000}`; the unused
    picture and PDF can no longer be downloaded, the used picture can; a
    second run finds nothing; Class settings shows "Removed 1 unused
    picture and 1 unused file (8 KB) on <today>." and nothing runs off the
    side at 390 px wide. (Its first run caught the sign-in redirect, fixed
    in `lib/supabase/proxy.ts`.)
  - `e2e/run.mjs` gives the app a `CRON_SECRET` and job key made for each
    run; the spec adds the key's hash to the test database itself.

## Hand test

Needs the job to have run once on production (the morning after deploy),
or ask Claude to call it for your account.

1. Open any question in a skill, click Add picture, choose a picture, then
   leave the page **without saving**. Note the Storage line in Class
   settings (it went up a little).
2. Start a Canvas course import with pictures, let it get the pictures
   ready, then cancel it.
3. Two days later, the morning after: open **Class settings**. Under
   Storage you should see a line like "Removed 4 unused pictures (1.3 MB)
   on Dec 23." and the meter a little lower. Does it read clearly?
4. Check that every question with pictures still shows them (in the bank,
   in practice as a student, in a video's questions).
5. Check that files in instructions, resources, the syllabus and unit File
   items still open.
6. On a phone (or a narrow window), Class settings › Storage: the line
   wraps and nothing runs off the side.
7. A brand new teacher account (nothing removed yet): Storage shows only
   the sentence about removing after 2 days, no list.
