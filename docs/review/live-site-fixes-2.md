# More bugs found on the live site (Dec 26, 2026)

**Live since Dec 26, 2026** (`586927c1`).

Branch `claude/live-site-fixes-2`, on top of `claude/quiz-saving`. No migration. How
scores are worked out doesn't change; items 1 to 3 stop a given score from being lost.

## What was wrong, and what it does now

1. **A note could erase a score.** One student's hand-in open in the grader in two tabs
   (or by two teachers): a score given in the first, then only a note typed in the
   second, and the score was gone. Written answers on a quiz did the same with a comment.
   Now only what was changed there is saved, and what the other one gave shows. Both
   changed the same thing: it asks which to keep.
2. **Back brought an old score back.** The grader, left and reached again with the
   browser's Back, showed the score as it was when it was left, and the next save put it
   back. It now loads the student again.
3. **Grade categories in two tabs:** renaming one in the second tab removed one added in
   the first. Both are kept now, and a message says the other window's changes are here.
4. **Leaving while a save couldn't get through lost the words without a warning.** It
   keeps trying after you leave the page, and closing the tab asks first.
5. **A dropped connection replaced the whole page** with "This page didn't load" on
   about 110 buttons and forms, with whatever was typed there. The page stays now, and a
   pop-up says to check the connection. Forms have **Try again**.
6. **Hide stopped at the first period that couldn't be hidden**, with the earlier ones
   already hidden and the message off screen at the top. It now goes through every
   period and says which ("Hidden from Period 3. Still shown to Period 2: …"), and the
   message stays in view until it's closed. Show does the same. Units and Materials.
7. **A half-written question or passage was lost without asking** by its back link,
   Cancel, the menu, or the browser's Back. They ask first now, as class news does.
   Leave means it: opening the page again starts empty. A passage that was saved also
   no longer comes back in the next new one.
8. **Changing a question's answer type threw its answers away**, though the page said it
   kept the question. Each type's answers now stay until you save.
9. **"Group 1" and "Group 2" looked filled in** on a new sorting question. The empty box
   now says "Name this group", in lighter type.
10. **Coming up on Home called a lesson a "Lab"**, and so did a lesson's browser tab.
11. **Practice said "Average 39%" while Grades said 44%.** Both are right: Grades uses
   each student's best score by the due date. Practice now says "Average score now".
12. **Grades, where scores show as percents under a heading like "10 points":** typing 8
   means 8%, as before. The line under the box now says so while you type: "8 is 8%.
   For points, type 8/10". The keyboard list says it too.
13. **Two tabs, or two teachers, saved over each other** in texts that save by
   themselves: the syllabus, resources, instructions of practice, assessments and
   hand-ins, unit text and overviews, and rubrics. The second one to save is asked
   first. Work students can open already did this.
14. **Undo after Dismiss said "Undone" before the row was back**, seconds before on a slow
   day. Every Undo now says "Undoing…" until the page shows it.
15. **A resource hidden on Units still said "Visible" on its own page** when you went
   back to it. Class settings, too, could go back to an old list of categories.
16. **Private notes** say "Adding…" until the note is in the list. The box used to empty
   first, for up to 18 seconds on the live site.
17. **"All graded" showed on a hand-in nobody had handed in.** Now it doesn't.
18. **A draft's questions, open in two places:** moving or removing one in the second
   removed a question added in the first. Added ones stay now, and removed ones stay out.
19. **A period's dates, open in two places:** setting only Grade locks, or a choice in the
   Settings pop-up, put the old due time back. Only what was changed there is saved now.
   The same date changed in both: it keeps the first, shows it, and says so. The same for
   hand-ins and videos.
20. **"+1 day" and "Shift all dates" were an hour off** when the clocks change in between
   (March 14, 2027: due 11:59 PM became 12:59 AM the day after). The time of day stays.
21. **"Only you can see this draft"** was wrong for a class with two teachers. It says
   "Students can’t see this draft".
22. **A quiz's time running out while the connection is down:** answers picked then come
   too late to count, as before. The last page now says which ones may not have saved, so
   the student can tell their teacher. Closing the page while answers are waiting asks first.
23. **What if** says that work still to come doesn't count toward the grade yet.

## Faster

About 20 buttons (Save changes, video questions, assigning a hand-in or a video, due
dates, make-ups, key dates, contact details) loaded the page twice after each save. They
load it once now, so each save asks the database for about half as much. The page's
answer to the save already has the new version in it.

## Decisions

- Hide goes ahead for the periods it can, instead of all or nothing: each can be undone.
- After "Don't save mine", that tab saves nothing more. The words stay on screen to copy
  until the page is reloaded.
- The check in 13 reads the text just before saving it (one small read more per save).
  Two saves in the same fraction of a second could still pass each other; closing that
  too needs a migration. Titles and switches still save as the last one set.

- For scores (1), different parts of a score changed by two people are put together. A
  total typed over a rubric's rows, when someone else has just changed those rows, asks.
- The checks in 1 to 3, 18 and 19 work the same way as 13: look, then save.

## Checks

In the cloud, in Chromium:

- Types and lint clean; unit tests pass, with new ones for putting two people's scores,
  categories, questions and dates together, and for "+1 day" when the clocks change.
- The whole browser suite except the 3D labs (131 files, 714 tests): all pass. One new
  test had a mistake in its setup, corrected and run again.
- New browser tests: `85-two-graders`, `85-two-windows`, `85-second-look`,
  `85-lost-connection` 5, and `82-typed-and-paper-answers` 6.
  16 of these 19 fail on the first batch's code; `85-second-look` 5 and 6 pass on both, and
  `85-lost-connection` 5 wasn't tried there.

Still to run: GitHub's full checks (Safari's engine, and the 3D labs) and `--mac-only` on
the Mac.

## Hand test

1. Open one student's hand-in in the grader in two tabs. Score it in one; type a note in
   the other. The score appears there too, and both are in Grades.
2. Open a class's syllabus in two tabs. Write in one, wait for "Saved", then write in the
   other. It asks before saving over the first.
3. Start a new question, choose Matching, fill in two pairs, change to Put in order, and
   back to Matching. The pairs are there. Press Cancel: it asks.
4. In Materials, hide a graded practice that only one of your periods has started. The
   message says which period still sees it.
