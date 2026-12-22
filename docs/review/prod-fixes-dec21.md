# Review: fixes from the Dec 21 production hand test

Branch `prod-fixes-dec21`, from `main` at `0d3c5bd` (the Dec 21 release, live).
Fixes the four bugs in "Results: hand test on the live site, Dec 20–21, 2026"
(`docs/review/README.md` on the `prod-seed` branch). **No migration.** Not
pushed or deployed: Nic asked to be away overnight, so this waits for
"deploy prod-fixes-dec21".

## 1. Teacher saves refused on the live site (most urgent)

**What the hand test saw:** as Ms. Rivera (TEST), the grader said "Couldn't
save. Check your connection; trying again." on every change, and adding a
file to a unit said "You've been signed out", even right after signing in.
Pages loaded fine and Avery's (student) actions worked.

**What I checked** (read-only queries on the hosted database, nothing
changed):

- Ms. Rivera's sign-in session was alive and never revoked (one session,
  created at the 07:54 UTC sign-in; its refresh token not revoked).
- She has the teacher role, teaches the period, and the `authenticated`
  role may run `save_hand_in_grade` and `register_content_file`.
- Nothing she did in the grader reached the database: no marks, no grade,
  no saved file rows.
- **But at 07:57 UTC, three minutes after that sign-in, a question picture
  she added went into Storage from her browser, with her as the owner.** So
  her browser held a good sign-in, and Storage accepted it.
- Every place that worked on the live site goes through the server (pages,
  Server Actions, the test-event route) or through Storage from the browser
  (Avery's hand-in photos, question pictures). Every place that failed is a
  call from the browser straight to the database (`/rest/v1`) or the sign-in
  service (`/auth/v1`). The two are 401 for the same browser that Storage
  accepted.
- The same order of steps (a student signs in and out, then the teacher
  signs in in the same browser and grades) works on the local database.

**Cause:** not proven. The pattern above is clear: on the live site, the
browser's direct database and sign-in calls were refused while the server's
and Storage's weren't. I couldn't read Supabase's or Vercel's request logs
from here (no login for either on this computer), and signing in on the live
site is Nic's to do, so I couldn't watch it happen.

**Would real teachers be affected?** Most likely yes. Nothing here depends on
the account being a TEST one, and there's no sign of any account ever having
saved through one of these browser calls on the live site (no file rows at
all). Until this is deployed, assume on the live site: the grader doesn't
save, files can't be added to rich text or units, "Download with comments"
and "Download all (zip)" fail, the live view of an assessment doesn't
refresh, and "Use your phone" never shows the phone's photos.

**The fix:** everything that called the database from the browser now goes
through the server, with the session cookie, the way every working page does.

| What | Before | Now |
|---|---|---|
| Grader: score, note, marks, saved comments | browser → database | Server Actions (`lib/grader-actions.ts`) |
| Grader: next student, an earlier version | browser → database | Server Action |
| "Download with comments" (grader) | browser read marks and score | Server Action reads, the browser still makes the PDF |
| "Download all (zip)" | browser read everything | Server Action reads (and makes the links), the browser makes the zip |
| Adding a file (units, instructions, resources, syllabus, Canvas import) | browser asked who's signed in, checked, recorded | Server Actions (`lib/content-file-actions.ts`); the bytes still go straight to Storage |
| Live view of an assessment | browser → database every 2.5 s | Route Handler `app/api/assessment-live` |
| "Use your phone" (student's computer) | browser → database every 2.5 s | Route Handler `app/api/hand-in-phone` |

Left in the browser (they worked on the live site): uploads into Storage,
including resumable ones, and the live view's realtime channel. If the
realtime channel is refused too, the live view still refreshes every 2.5 s
from the new route.

**Checking it:** spec 85 refuses every `/rest/v1` and `/auth/v1` call the page
makes (401, as the live site did), then grades (score, note, another
student, back, reload) and adds a file to a unit. Both pass with the fix.
The old code made exactly those refused calls, and the test also checks that
the page makes none of them now.

## 2. Question pictures in "Preview as student"

**Cause:** the preview builds its own paper and never asked for the
pictures' links (a student's real paper does, in `withPaperPictures`). With
no picture at all, the "didn't load" box also took the picture's stored width
of 4 pixels, which is why it was a sliver.

**Fix:** the preview adds the pictures the same way (links made for the
teacher), and also carries the questions' and choices' rich text, so the
preview looks like the real thing. A picture that truly can't load now gets a
readable box (16rem wide). Spec 60 test 4 opens the preview and checks the
picture draws, with its description.

## 3. "Save and add a question" left the Passage on "None"

**Cause:** the question form chose the passage only when it first appeared.
On the live site it first appeared with the skill's passages from before the
new one was saved (it was the skill's first passage), then again with it; the
choice stayed "None". Reloading worked because the list was right from the
start.

**Fix:** the form picks the passage as soon as it's in the list, unless the
teacher has already chosen something, and the new-question form starts fresh
for each passage. Spec 76 (already checking this) passes.

## 4. Units: a Text row's eye and ⋯ on their own line

**Cause:** the eye and ⋯ were placed "last" in the row's grid, which put them
after a Text row's "Edit" link, on a new line.

**Fix:** they're pinned to the first line's last column. Spec 72 now checks
the ⋯ sits level with the row's tag.

## Decisions

- Grader errors keep the database's own sentence when it's about the work
  ("The score must be between 0 and 10"), and use the app's plain messages
  otherwise ("You've been signed out…", "You can't do that here…").
- The live view and the phone handoff use Route Handlers, not Server
  Actions, because Server Actions run one at a time per page and polling
  would hold up the teacher's buttons and the student's saves.
- I didn't change the sign-in code or Supabase settings: nothing shows
  they're wrong, and the fix doesn't depend on them.

## Note for Nic

`.env.local` on this computer (dated Dec 5, not used by `npm run dev` or the
tests) has the live site's Supabase address with `/rest/v1/` on the end. The
live site's own address is right (I checked the published page), so it isn't
the cause, but if you copy from that file into Vercel ever, drop the
`/rest/v1/`.

## Checks

- Typecheck, lint, build: passed.
- Unit tests: 749 passed. One test changed on purpose: a picture with no
  stored size now gets a readable 4:3 box instead of a 4 px sliver
  (`lib/test/question-rich.test.ts`).
- Database suite: passed.
- Browser suite, full (`npm run test:e2e`, Chromium and WebKit): 476
  passed, 19 failed, with the machine's load at about 24. Every failure was
  a timeout except one strict-mode clash in 39 (two "Density of an unknown
  metal" headings while the page was still loading).
- Rerun once, together (17, 18, 20, 21, 23, 25, 39, 41, 44, 45, 47, 71):
  **121 passed**, except `41-lab-speed` (titration and density frame rate).
- `41-lab-speed` alone, three more times: 6 to 9 frames a second against a
  floor of 30. **`main` (the live code) gets the same tonight** (5 and 7
  fps), so it's this computer at night (screen asleep), not this branch,
  which doesn't touch the labs. Per our rule, it isn't deployed around:
  run `npm run test:e2e -- e2e/41` with the Mac awake before "deploy".

## Can the database go first?

There's no migration. Deploy is code only.

## Hand test (after the deploy, on the live site)

1. As a teacher, open a hand-in's Results › **Grade**. Click a rubric
   button and type a note. The top right shows "Saved", and a reload keeps
   both.
2. Put a ✓ and a comment on the page; reload: they're still there.
3. Units › **+ Add to unit › File**: choose a PDF, **Add file**. It appears
   as a File row, with no "signed out" message.
4. Open an assessment that has a question with a picture › **Preview as
   student** › Start preview: the picture shows, the same size as in
   practice.
5. On a skill, **New passage**, write it, **Save and add a question**: the
   new question's Passage already says the passage's title.
6. Units: a Text row's eye and ⋯ sit at the right of its first line, like a
   heading's.
7. With a student taking an assessment, open its live view: the student's
   row updates within a few seconds.
8. "Use your phone" on a hand-in: a photo taken on the phone appears on the
   computer within a few seconds.
