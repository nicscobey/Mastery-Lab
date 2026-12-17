# Grading view: one student's work, its score, and the next student

Status: **design only, nothing built** (2026-12-17). The questions at the end
need answers before any code. What Canvas SpeedGrader does badly (below) is
from general knowledge of it, not from testing it for this design.

## What a teacher grades by hand today

STEMwise scores almost everything itself. These are the cases where a teacher
looks at one student's work and decides something:

| Work | What they can do today | Where | What's missing |
|---|---|---|---|
| **Assessment attempt** | Replace the whole score (%), with a private note | Results → the student → Set the score | Points for one question; a comment the student sees; a next student |
| **Paper score** | Type one student's total (%), one form per student | Results, each student's row | Typing a class set in one go; points instead of % |
| **Practice grade** | Change the grade, once it's finalized, with a private reason and a note to the student | The practice's period page | A next student |
| **Lab report** | Read the report; accept late work | The student's report | Any change to the score; a comment; a next student |
| **Written answers** (later) | Nothing: there's no such question type yet | | Everything |

The same job works four different ways. Only practice lets the teacher write to
the student. None has a "next student" button, so a class set means going back
to a list 30 times.

## What to avoid from SpeedGrader

| SpeedGrader's problem | What STEMwise does |
|---|---|
| A separate app with its own look, opened in a new tab | It's the item's own **Results** tab, opened wide. Back returns to the same row |
| Moving to the next student reloads the page | The next student is already loaded; the change is instant |
| Unclear whether a grade saved; a typed comment is lost unless you press Submit | Both save as you type, with the green "✓ Saved" next to them |
| Whether students can see a grade depends on a posting policy set somewhere else | One line always says it: "Students can't see scores yet" with **Release scores**, or "They see this right away" |
| Easy to grade the wrong section or an old attempt | The period and "Attempt 2 of 2 · Counts" are always on screen |
| Grading one question for the whole class is hard to find | **By student** and **By question** are two buttons at the top |
| Shortcuts are hidden, and typing a comment can set them off | Shortcuts show on their buttons, and never fire while typing |
| Hard to use on a phone | The work, then the score panel under it |

## The view

**Opening it:** **Grade** on the item's Results tab, or a cell in Grades. It
opens at the first student who needs something, or the one you clicked.

```
← Unit 3 quiz · Results     Period 3 ▾     [By student | By question]
‹ Previous   Ana Ruiz ▾  · Submitted, 2 days late · Attempt 2 of 2, counts   Next ›
12 of 29 checked · Students can't see scores yet  [Release scores]
┌──────────────────────────────────────┬─────────────────────────┐
│ Ana's work                           │ Score                   │
│ 1. Right                     1 / 1   │ 14.5 / 18 points · 81%  │
│ 2. Wrong   (Ana's answer,  0 / 2 ▾ │ Late: −10 points  Waive │
│    the right one, the question)      │ Final: 71%              │
│ 3. Written answer            – / 4 ▾ │ Comment to Ana          │
│    "The mass stays the same…"        │ Private note            │
│                                      │ ☑ Checked               │
└──────────────────────────────────────┴─────────────────────────┘
```

- **Left: the work,** as the student saw it. Assessments: the paper page that
  exists now. Labs: the report. Practice: the skills, levels and sessions.
  Paper: "Done on paper, version 7".
- **Right: the score panel,** the same for every kind of work.
- **The name is a list** of the period's students with a status word each:
  Needs grading, Checked, Not submitted, Missing. It can show only the ones
  that need grading.
- **Questions that were wrong are open; right ones are folded.** "Show all"
  opens everything.
- **Hide names** replaces names with "Student 1…" until it's turned off.

### Changing a score

- **Assessment:** change the points on one question, up to its maximum, in half
  points. The total and % follow. "Set the whole score" stays for other cases.
- **The automatic score is never erased.** A changed one shows "You gave 1 of
  2 (scored 0)", with **Undo**. Each change is kept with its date, as score
  changes are now.
- **Same mistake, whole class:** on By question, "Give everyone who chose B
  full points" says how many scores will change and asks first (a change to
  grades students already have, `docs/ux-principles.md` §5).
- **Lab:** change the total, or one area (Accuracy, Technique and so on), the
  same way. This builds the roadmap's "Lab grade adjustments" (2026-12-09).
- **Practice:** stays a %, after finalizing, as now.
- **Late points** still come from the class's late policy and are taken off
  after the teacher's score. The panel shows both.

### Paper scores

By student works, but a class set is faster as a list. **Type paper scores**
opens the period as one column: name, points, version. Enter saves and goes to
the next name. It shows the % as you type, and skips anyone who already has an
attempt unless you open their row.

### Comments

- **Comment to the student**: one per attempt, plain text, up to 2,000
  characters. They see it on their results, with the score and never before it.
- **Private note**: only the teacher. Today's notes move here.
- **Saved comments**: the ones you reuse, offered while you type. Each teacher
  has their own list.
- Comments on one question, files, audio and replies from students: not in the
  first version.

### Written answers (when that question type exists)

- Points for each, with an optional checklist the teacher writes with the
  question ("Names the limiting reactant: 2 points"). Ticking a line adds its
  points.
- **By question** is the normal way: everyone's answer to question 3, one after
  another, so the grading stays even.
- The attempt's score shows "Not finished: 1 to grade" to the teacher. The
  student sees "Being graded" instead of a number that will change.
- "Needs grading" is added to Home's Needs attention.
- They count toward the assessment score only, never toward Proficient. Those
  rules need right or wrong.

## Keyboard

Shown on the buttons, and under **?**.

| Key | Does |
|---|---|
| `J` / `K` | Next / previous student (or answer, on By question) |
| `N` | Next one that needs grading |
| `S` | Go to the score (then Enter saves and stays) |
| `C` | Go to the comment |
| `0`–`9` | Points for the selected question |
| `↑` / `↓` | Select a question |
| `Esc` | Leave the box, so the keys above work again |

Letters and numbers do nothing while a box is being typed in. Every action also
has a button, and Tab goes: work, score, comment, next.

## States

- **Nobody has submitted:** "No one has submitted yet. This opens for grading
  when they do", with a link to the live view.
- **Everything is checked:** "All 29 checked", with **Release scores** if they
  haven't been.
- **Loading:** the page's shape; the score panel keeps its place.
- **Save fails:** "Not saved, retrying…" next to the box. What was typed stays,
  and leaving the page asks first.
- **Changed in two windows:** the second one says "This score was changed at
  10:42 in another window" and shows both, instead of overwriting.
- **Student moved or removed:** still listed, marked "Left this period".

## How it would be built

| Step | What | Database |
|---|---|---|
| 1 | The view for assessments, By student, with whole-score changes, notes, next and previous, shortcuts | None |
| 2 | Comments the student sees | `work_comments` (kind, attempt, text), written only by a function that checks the teacher |
| 3 | Points per question, and By question | `assessment_item_overrides`, append-only like score changes; `test_attempt_score` reads it first |
| 4 | Type paper scores as a list | None (`record_paper_score`, once per row) |
| 5 | Labs and practice in the same view; lab score changes | `lab_score_overrides`, append-only |
| 6 | Written answers | With that question type's own design |

- **Grades change only when the teacher changes one.** Steps 3 and 5 add a
  layer on top; nothing stored is rewritten, and no migration changes a score.
- **Security:** a student never reads the private note, another student's work,
  or a comment before scores are released. Each gets a test as the student.
- **Next year:** saved comments belong to the teacher and stay. Comments and
  scores belong to the year's attempts and aren't copied.

## Questions for you

1. **What do you grade by hand most?** Recommended: start with assessments
   (steps 1 and 2), because labs and practice score themselves. If paper scores
   take you longest, step 4 can go first; it needs no database change.
2. **Points per question, or only the whole score?** Recommended: both, in half
   points.
3. **When does a student see a comment?** Recommended: with the score, never
   before it.
4. **Can students reply?** Recommended: no, not in the first version.
5. **Hide names:** off by default, remembered for each teacher? Recommended:
   yes.
6. **"Checked" marks:** do you want to track which ones you've looked at, or
   only which ones need a score? Recommended: track them. They're only for you.
7. **Written answers:** do you want them soon? Recommended: after steps 1 to 3,
   so the grading view is ready first.
