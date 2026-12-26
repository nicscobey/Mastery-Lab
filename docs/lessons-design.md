# Lessons inside STEMwise: notes for whoever builds it

Written Dec 25, 2026, against main 3c00da3a. The plan Nic reads is the Claude Doc "Building lessons into STEMwise"; the drawings are https://claude.ai/artifact/6GAT43vH5r6jTxxW2eXCBd. Read both, then this. Copy this into the repo as `docs/lessons-design.md` in the first commit. Check anything here against the code; it was read, not run.

## The main choice: a lesson is stored as a lab

In the database a lesson is an `activities` row of kind `lab` whose `lab_id` is a lesson's id (`lesson-mole-ratios`). On screen it is always "Lesson".

Why:
- The app never reads a lab's name from the database. Every page calls `getLab(lab_id)` (`lib/labs/registry.ts`), so one catalog lookup can answer "Lesson" and its title. SQL sends `title: null` and `lab_id` for labs already.
- About 80 database functions, views and triggers know about labs: due dates, extensions, excused work, late work, grades, missing work, calendar, copying a class, semesters, closed classes, observers, co-teachers, who gets it, the Test student. A new kind would have to be added to each. This way they work unchanged.
- The rules match what Nic decided. `lab_assignments.graded` and `.completion` already mean Not graded, Score, Completion. `lab_gradebook_cells` already counts the best score by the due date.
- It stays clear of the many schools branch. Its migrations do not recreate any lab function (checked against `claude/many-schools` in the bundle). Re-check when merging.

Cost: code says "lab" for a lesson. Keep it in one place: `itemKind(kind, labId)` returns `"lesson"` when the catalog entry is a lesson. Every place that prints a kind goes through it. Files that test for `"lab"`: about 40 in `lib` and `app` (`grep -rln "\"lab\"" lib app`).

## Database: one migration

Do not reuse the many schools dates (Dec 1 to 3, 2027). Pick a later one.

1. `private.lab_is_available`: add the lesson ids that are live. The eight new labs will need this list too when students get them, so agree on one migration order with that branch.
2. `public.start_lab_attempt`: today every lab except density gets a titration unknown in `lab_attempt_secrets`. For `lesson-%`, skip that and store the drawn questions instead (next section).
3. `private.lab_attempt_payload`: for a lesson, `sim` returns the question numbers only, never answers.
4. Size limits on `lab_attempts`: trials 8 KB, answers 4 KB, resume_state 16 KB, 3,000 events. Measure a full play-through of the longest lesson (Limiting reactants, Empirical formulas) first. A typed explanation plus notes may not fit 4 KB of answers.
5. New lessons start on Completion. That is only the form's default (`defaultGrading` in `app/ui/lab-assignment-forms.tsx`); labs keep Score.

Rules from the many schools branch for anything that joins after it: use `private.my_school()` or the class's school, never a one-row table; every new function must pass the isolation test in `supabase/tests/schools.test.mjs`. Do not depend on that branch: Nic said not yet for going live (Dec 25, 9:39 PM PT).

## An attempt

- The first attempt holds the whole lesson: place (part, step, version), notes, practice results, then the six answers. Handing in happens when the sixth is answered, not after the explanation, or a student who skips it never finishes. The explanation must still be savable for a handed-in attempt: put it before hand-in as skippable, or add one small RPC. Decide while building.
- "Try six new questions" starts a new attempt that opens at the six. The first attempt is never changed.
- "Practice these 2" before a redo is saved in the new attempt's events, so the teacher sees "Practiced again after try 1".
- Completion is earned by the first handed-in attempt. A redo cannot take it away.
- Two tabs: the `revision` and `tab_id` check exists. Reuse its message.
- Events to log: part_started, part_done, second_problem (skill), show_me (skill), jump_passed, final_answer (n, right), why_written (helped). These feed Results. Keep them few.
- Time: sum gaps between events, ignoring gaps over 5 minutes. Do not use end minus start.

## The six questions are drawn and checked on the server

The demos draw and check in the browser. In the app:
- The server draws six question ids and their numbers when an attempt starts and avoids the versions used in the last attempt.
- The browser gets the question without its answer. After each answer it posts to a route that checks and returns right or wrong with the explanation. An answered question cannot be answered again.
- The score uses the labs' signing (`lib/labs/signing.ts`, `record_lab_score`). Total is right / 6 x 100, one decimal. `areas` holds one entry per skill.
- Honest limit: practice results are reported by the browser, as lab events are.

So each end question needs: `make(seed)`, `view(q)` with no answer in it, `check(q, answer)` with no DOM. In the demos the check lives inside the question's page code, so this split is most of the work of moving a lesson.

**Not enough versions.** In 14 of the 23 lessons nearly every slot has 2 versions and the last has 1, so a redo repeats about half. Balancing, writing equations, half-life, the three Unit 6 lessons and all eight remaining-units lessons. Bring each slot to at least 4. The other nine make numbers as they go or pick from longer lists; check each one.

## Moving the lessons

Five engines exist, from copies that drifted:

| Family | Lessons | Notes |
|---|---|---|
| `remaining-units/site/engine.js` | 8 remaining units, half-life (same file), Unit 6 x3 (52 lines differ), balancing (57), writing equations (87) | 14 lessons. Use the newest one as the base. |
| `stoichiometry/site/engine.js` | Moles and grams, Mass to mass, Limiting reactants | own step list and picture |
| `mole-conversions/site/kit.js`, `player.js` | 2 | |
| `teach-first/lesson.js`, `player.js`, `bca.js` | Mole ratios | the most tested, and the one in the drawings |
| `acids-bases`, `polarity-imfs` | 3 | share a player |

Build one player in React with the site's own styles, plus one component per question kind. Start with Mole ratios and Balancing equations, one from each main family, so the player is proven on both before the rest move. The saved place must store ids, not positions, so an edit does not land a student on the wrong step.

Use the copies on the live links, not old bundles: the Safari pass changed them (keyboard.js last, `scrollTo` never `scrollBy`).

Sound: about 2 to 4 MB a lesson, stored inside JavaScript as text. Save real MP3 files, one per line, loaded when needed, never all at once. Names from a hash of the words, so a changed line is a new file. All 23 are roughly 40 MB; check that against the repo and the free Vercel plan before adding them all. Every line is also on screen, and the lesson works with sound off.

Never copy names from Nic's Unit 2 slides, and do not use problems from the notes, problem sets or keys in the end questions.

## Screens

| Drawing | Where |
|---|---|
| Add from the unit | `app/ui/new-thing.tsx`, `app/ui/lab-picker.tsx` |
| Lesson page, three tabs | new `app/(app)/classes/[id]/lessons/[activityId]`, reusing the lab page's parts |
| Assign | `app/ui/lab-assignment-forms.tsx` |
| Results, one student | new; data from attempts, scores, events |
| Grades column | `lib/grades-data.ts`, `app/ui/grades-table.tsx`: points on top, "Got 4 of 6" under it, on Completion too |
| Student row, start, score page | `lib/student-pages-data.ts`, new `/lessons/[id]` |
| Materials, Find | `lib/materials.ts` KIND_GROUPS, `lib/find.ts` words, `lib/find-data.ts` |
| Calendar feed, news, attention, observers | through the catalog name; check each prints "Lesson" |

- The lesson list must be the same data the library will use (`library/site/data.js`): title, topics, minutes, goals, mistakes, words, prerequisites. The library plan replaces "Lesson here" with "From the library", so keep the picker thin.
- The Canvas import calls its videos "Video lesson". Change those words to "Video".
- The teacher's note uses the one rich editor (Short level), like every text students read.
- A student never gets the finished notes or key by link. Check on the server.
- "See as a student" and the Test student must work and never count.

## Tests to write

- Database, as the student: cannot read the answers, answer twice, hand in twice, start before it opens, start when excused, archived or not given.
- Completion: 0 of 6 earns full points; five answered earns none; late follows the class's policy; a redo changes nothing.
- Score: best of three by the due date; a later better one shows as late; 4 of 6 is 66.7%.
- Changing the grade choice after someone finished (today it locks at the first attempt).
- Copy a class with a lesson, close a semester, co-teacher, observer.
- Existing labs: same scores before and after.
- Lessons: every version of every end question has exactly one accepted answer (the demos' `errs.mjs` and `facts.mjs` do this; keep them), then the five made-up students play through.
- Browser: Chromium and WebKit, 390 wide, keyboard only, sound off, close and reopen mid-lesson, two tabs.
