# Small gaps after "how each assignment is submitted"

Branch `claude/submitted-gaps`, on `claude/checks-split-lane` (`32770ba5`), which
is on main `d01e8ae6`. Not live.

1. **Students are told about a score typed for a paper**, or for work done in
   class: in New scores and feedback, in News, and on the hand-in's own page,
   with the points and the teacher's note. Their observers' New scores has it too.
2. **These scores follow "When students see scores".** They didn't: a typed score
   showed in Grades at once, even with "When you show them" or Hide scores. Now
   it waits as a graded file's does. The teacher's Grades says which ones aren't
   shared, and Results has "Show scores now".
3. A typed score says **"Entered by your teacher"**. "Filled in by your teacher" is
   only for Fill in empty scores.
4. The word is in **Coming up** on the class Dashboard and in **Key dates** on the
   teacher's Overview.
5. + New says a hand-in is "Online, on paper or in class".
6. Assigning a hand-in, video or lab says **"✓ Assigned"** as soon as it is, while
   the page catches up. It said "Assigning…" until then.
7. The grader fills the screen on a computer: no empty strip at the bottom.

## Worth knowing

- **A score that shows today can become hidden.** If a class shows scores "When
  you show them" (or after closing), scores typed for papers there before this
  stop showing until the teacher shows them. That is what the setting says.
- Scores typed before release 12 weren't marked as typed, so nobody is told about
  those, and they show as they did.
- Online work with no file, scored in Grades, is as before.

## Database

`20271214235950_mastery_lab_paper_scores_shared.sql` (December 14, 2027, 23:59:50),
before the app. It adds `private.paper_score_hidden` (one student)
and `private.paper_scores_hidden` (a class at once, so Grades stays fast), and changes nine functions
that read: `private.class_grade_items`, `private.class_grade_of`,
`private.grade_item_times`, `private.term_left`, `class_grade_setup`,
`class_overview_setup`, `my_class_grade`, `my_score_comparison` and `my_scores`.
No stored data changes. The old app works with it.

## Hand test

1. As a teacher, type a score in Grades for a hand-in that's **On paper**. As the
   student, open Home: it's in New scores and feedback, and in News.
2. Open the hand-in as the student. Your score, the points and "Entered by your
   teacher" are at the top.
3. In that hand-in's Settings choose **When you show them** for when students see
   scores, for one no student has a score in yet. Type a score. The student sees no
   score anywhere.
4. On its Results tab press **Show scores now**. The student sees it, and is told.
5. Open the class Dashboard and the Overview. Coming up and Key dates say how each
   one is submitted.
6. Assign a hand-in. The button says "✓ Assigned" once it's done.
