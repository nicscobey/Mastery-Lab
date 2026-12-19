# unit-video-results: the Results tab, changes after students answered, and broken links

Queue V3. Branch `unit-video-results`, from `unit-video-questions` (V2, not
live yet), which comes from `unit-videos` (V1). The three go live together.
Not deployed. Design: `docs/unit-videos-design.md`.

**What's new:**

- **Results tab** (teacher):
  - Tiles: Finished, Started, Not started, Average score. A video with no
    questions keeps V1's counts.
  - A period filter.
  - **Needs attention:** students who haven't started when it's due within
    2 days, by name, with **"Copy N names"** (see "Waiting for you" about
    "Message N").
  - Each question: **% right on the first try** (how many students tried)
    and the **most common wrong answer**. Written answers open under their
    question.
  - **Rewatch strip:** the video in parts. Darker parts were watched again
    by more students. It's built from the watch ranges already saved.
  - **Student table:** status, answered, score, last watched. Open a row to
    see each try. You can **Give an extra try**, **Excuse** the student,
    set their own Due, or waive the late penalty.
  - Empty states: "No questions on this video" and "No students yet".
- **Changing a graded question after students answered.** You can now
  change the right answer, the points or "counts toward the grade". The
  change doesn't apply right away. The top of the page says **"Not applied
  yet: This changes N students' scores."** with **Undo changes** and
  **Apply to N scores**. "A right answer on a later try earns" works the
  same way. Wording and moving a question's time apply at once and never
  change a score.
- **Links that stop working.** When a student's player can't play the
  video, it tells the server once. The teacher then sees "This video
  stopped working" on every tab, with three buttons:
  - **Replace the video**;
  - **Excuse it**: everyone who hadn't finished is excused;
  - **It plays now**: clears the note.

  Students see "This video isn't working right now. Your teacher has been
  told." Scores already earned stay.
- **Excused** is a new state for videos:
  - In the gradebook the cell says "Excused" and is left out of the
    average. The CSV leaves it empty.
  - The student sees "Your teacher excused this video: it won't count
    toward your grade."
- **Offline answers.** When an answer can't be sent, its button says "Not
  saved, retrying…". It tries again after 2, 5, 10 and 20 seconds, and at
  once when the connection comes back.
- **Loading:** the teacher's video page shows a skeleton while it loads.

## Migration: `20270107120000_mastery_lab_video_results.sql`

Adds data only. It doesn't change any score that exists now: no video
scores exist yet, and the changed view gives the same scores for the same
answers.

- **New columns.** All are empty or false by default, which keeps today's
  behavior.
  - `video_student_settings.excused`: one excused student.
  - `video_assignments.excused_at`: "Excuse it" for everyone.
  - `videos.problem_at`: when a student's player reported the link broken.
  - `videos.pending_settings`: a credit change waiting to be applied.
  - `video_questions.pending`: a right answer, points or graded change
    waiting to be applied.
- **Trigger `videos_link_changed`:** a new link clears `problem_at`.
- **`video_scores` (view, replaced):**
  - A question counts as answered right if the stored answer was right
    when it was given. So a student who answered right stays done, even
    after the key changes.
  - Preview mode is set per transaction with
    `mastery_lab.video_preview`. It scores with the pending values, and
    only for that video's own teacher. A student who sets it gets the
    normal scores.
- **Functions:**
  - `private.video_pending_changes` and `public.video_pending_of(video)`:
    how many students' scores would change. Teacher only.
  - `apply_video_changes` (returns the count) and `undo_video_changes`.
  - `update_video_question`:
    - Once a question is answered, its right answer, points and graded
      wait in `pending`. Setting a value back to the original removes it.
    - It refuses a different number of choices (23514) and a right answer
      that isn't one of the choices (22023).
  - `save_video_settings`: a credit change waits in `pending_settings`
    once anyone has answered.
  - `answer_video_question`: refuses another try at a question the
    student already got right.
  - `set_video_student_excused`, `set_video_excused`: teacher of that
    class.
  - `report_video_problem(assignment)`: the student themselves, on a video
    open to them. It sets the time only once, and never for a Drive link.
  - `clear_video_problem`: teacher.
  - `video_gradebook_cells`:
    - status `excused`, with a null grade;
    - two columns appended, `late_policy_status` and `locked` (always
      false).
  - `grade_sync_states`: videos are included.
  - `my_video_assignments`: `excused` and `problem` appended.
- **Grants:**
  - execute to `authenticated` on the 7 new public RPCs;
  - `video_pending_changes` and the trigger function are revoked from
    everyone.
  - All are security definer with `search_path = ''`, and each checks the
    caller.

**Can the database go live before the code?** Yes. All three video
migrations go in the same push. The new columns are empty, and the
replaced functions and views keep their old columns and arguments.

Spot check after the push (expect 5 rows, then 7):

```sql
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and (table_name, column_name) in (('videos','problem_at'),('videos','pending_settings'),
        ('video_questions','pending'),('video_assignments','excused_at'),('video_student_settings','excused'));
select proname from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('video_pending_of','apply_video_changes','undo_video_changes','set_video_student_excused',
                   'set_video_excused','report_video_problem','clear_video_problem');
```

## Decisions

1. **"Message N" is "Copy N names" for now.** STEMwise has no messages,
   and teachers can't see students' emails. Showing them would be a
   permission change the design doesn't cover, so it's under "Waiting for
   you".
2. **"Not applied yet" scores the pending change ahead of time.** That's
   how N is counted, so it's exact: the same way the late policy previews
   its changes. Nothing is stored until Apply.
3. **A right answer stays right.** If the key changes, a student who was
   right still counts as done. Their points come from the new key, so a
   first try that was wrong and is now right earns full points.
4. **Tries per question apply at once** and don't wait, because more
   tries never lower a score. Fewer tries than a student has already used
   is refused with a plain message.
5. **A different number of choices is refused** once anyone has answered ("students have answered this question, so it
   keeps its number of choices"). Choice wording can still change.
6. **Excuse:**
   - "Excuse it" excuses everyone who hadn't finished. Finished students
     keep their score.
   - A student excused on their own is excused even if they finished
     (the teacher's choice).
   - Excused students aren't counted in "Not started", "Needs attention",
     the average, or late.
7. **Only a student's player reports a broken link**, not the teacher's own
   preview. The teacher sees the error in the player and can replace the
   link. A YouTube "embedding turned off" also counts as broken.
8. **"It plays now"** clears the note, for when the link was only down for
   a moment. A new link clears it by itself.
9. **The offline queue lives in the open page only.** If the student
   closes the tab before it sends, the answer isn't kept. They're asked
   the question again when they come back, because the server never got
   it.
10. **Rewatch strip** parts are 5 seconds long. A part counts students who
    watched it 2 or more times. Each part has a label in words for screen
    readers.
11. **Needs attention** is students who haven't started and are due within
    the next 2 days, using each student's own Due. Past due, they show as
    Missing in the table and the gradebook instead.
12. **The skeleton** has the same layout as the page, so nothing jumps when
    it loads.
13. **A broken file link no longer loads forever.** A 404 could fail
    before the player was listening for errors, so the student saw a
    spinner. Found by this batch's tests; the player now checks for an
    earlier error. This fixes V1's player too.
14. **A credit change reloads the page,** so "Not applied yet" shows at the
    top right away.
15. **Tests changed:** V2 said "points are locked once answered". Now they can
    change, and the change waits as "Not applied yet". Spec 45 and two
    tests in `video-questions.test.mjs` now check for that.

## Checks

All run on this branch, with `unit-video-questions` (and so `unit-videos`
and `main`) merged in:

- typecheck, lint (no warnings), build: clean.
- Unit tests: 459 of 459, including `lib/test/video-results.test.ts`.
- Database suite: 364 of 364. `video-results.test.mjs` runs as the student
  and the teacher:
  - a student can't see the pending preview or excuse themselves;
  - another teacher is refused;
  - Apply and Undo work;
  - wording and time never change a score.
- Browser suite, Chromium and WebKit: 305 passed, 15 skipped (the usual
  ones), 3 failed:
  - **Spec 46, test 3, both browsers:** the test's fault. Earlier specs
    move Riley out of Period 3, so the test now excuses whichever Period 3
    student is first. Rerun: passes in both.
  - **Spec 28, "turning the policy off…" (Chromium only):** a one-off. It
    passed on rerun, and on V2's full run.

  The 4 tests that didn't run were the ones after the failing test 3 in
  spec 46. They passed in the rerun (spec 46 and spec 28: 18 passed).

## Hand test

See the combined hand test for V1 to V3 in `docs/review/README.md`.
