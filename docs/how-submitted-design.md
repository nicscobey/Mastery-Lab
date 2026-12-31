# How each assignment is submitted

The school asked for it to be clear how each assignment is submitted, "digital
or virtual". Read here as online or on paper. Drawn as option A, picked by the
teacher on December 30, 2026: a quiet column of its own, in plain words.

## The words

| In the database | In a column | Where there's no heading |
| --- | --- | --- |
| `online` | Online | Submit online |
| `paper` | On paper | Submit on paper |
| `either` | Online or on paper | Submit online or on paper |
| `class` | In class | Done in class |
| `both` (quizzes and tests only) | Online and on paper | Submit online and on paper |

Practice, labs, lessons and videos are online by themselves. A quiz or test is
online too, unless it has answers on paper that the teacher collects: then it's
both. Resources, links, files, notes and headings say nothing. Only on a hand-in
does the teacher choose, in its Settings: "How do students submit it?", with
"Where should they put it?" for a paper.

The choice changes the student's page too, so the word can't be wrong: on paper
and in class there is no upload box.

## Where it shows

Student Home (list and calendar), All my work, the class Overview and Unit work,
the hand-in's own page, the calendar feed, observers' Home, calendar and class
pages, and for teachers the class Dashboard (Coming up), Overview (Key dates), Units (list, week by week, a helper's list), Materials
(a column, a filter, and several set at once with Undo), Home and Coming up.

The words are in `lib/submit-by.ts`, drawn by `app/ui/submit-by.tsx`. What isn't
simply online comes from `public.submit_ways()` (`lib/submit-ways-data.ts`). If
that can't be read the page says so; it never guesses "Online".

## Papers

- **Never Missing by itself.** Past due and not checked in, a paper says "Not
  checked in yet". It may be on the teacher's desk.
- **Check in papers** (`/classes/…/hand-ins/…/check-in`): a tick for each paper,
  "Everyone", and "Mark the others missing" once it's past due. Every tick saves
  by itself. Units shows "3 to check in" from the day before it's due.
- A score above 0 typed in Grades counts as checked in, whether it's stored as
  "set" (over a real score) or as a "fill" typed by hand (`score_changes.by_hand`,
  where there was none). One from Fill in empty scores doesn't: it says nothing
  about the paper. If a file is handed in and graded later, that score takes over. A typed score shows on
  the hand-in's Results and in Check in papers too, where files have no score.
- A typed score is shared as a graded file's is: it follows "When students see
  scores", and Hide scores. `private.paper_score_hidden` answers for one student,
  `private.paper_scores_hidden` for a class at once (use it for anything about a whole class).
  Once it's shared, the student is told (Home, News), as are their observers, and
  the hand-in's own page shows it with the teacher's note. Until then Grades says
  it isn't shared yet. A filled-in score isn't announced, and shows as before.
- A paper that's checked in with no score is in Needs grading on Home and the
  class's page, with "Type scores", which opens Grades on that work. It waits
  from the time it was checked in. A semester's "left to grade" counts it too.
- Marked missing follows the class's rule for missing work, as online work does.
  It holds for the due time it was marked after: given more time, the paper is
  not checked in yet, and stays so until the teacher says otherwise. It holds
  only while the work is on paper (or either one).
- A missing mark isn't work: it doesn't stop Remove. Taking the hand-in from
  the period is refused, since the mark would be lost.
- For a group, one paper is enough: a tick is for everyone in the group.
- "In class" is done once its time passes. A score is typed in Grades. Scored,
  the student's Unit work says "Done", never "Handed in".
- The Test student has no papers.

`private.paper_state` answers "in", "missing" or nothing for one student.
`hand_in_papers` holds what the teacher said. It is changed only through
`public.check_in_papers`, by someone who grades the class.

## Changing the choice later

- What was handed in online stays, still shows, and can still be graded.
- Pages a student added but didn't hand in stay too, and their page says so.
- Once a paper is checked in, "Online" and "In class" are refused, so nobody's
  paper stops counting. "Either one" works.
- On work students can open, the choice waits for Save changes. In Materials it
  is saved at once, with Undo.
