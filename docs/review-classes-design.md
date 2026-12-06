# Reviews and their classes: one place to manage everything (design)

Status: **approved 2026-12-06** (§9 lists the decisions), **live 2026-12-06**
(built on branch `review-classes`, merged into main). No database change (§6).

## The problem

A teacher thinks of a review as one thing: "Unit 3 Review, open Monday, due
Friday, periodic table allowed." The app splits it in two:

- the **review** (title, objectives, published or not), on `/reviews/[id]`;
- one **assignment** per class (dates, graded or practice, reference sheets,
  the class's objective list, grades, progress), each on its own page,
  `/assignments/[id]`.

So the settings a teacher thinks of as the review's are actually spread
across classes. Each one is changed separately, with nothing to carry a change
to the other classes, and the pages are hard to find. There's no nav item; the
ways in are the Dashboard's "Live assignments" list, the "Assignments" card at
the bottom of a review, and the "Assignments" card on a class page. The word
"assignment" also names a thing the teacher never chose to create.

## The idea in one paragraph

**The review page becomes the one place to manage a review in every class.**
The content stays at the top. Below it is one row per class, showing that
class's settings (editable in place) and a short progress line. Settings that
are usually the same across classes get **Apply to all classes**. Adding
an objective to the review offers to add it to the classes too. Clicking a
class opens today's detailed page (gradebook, student progress, watch list),
now titled "Unit 3 Review · Period 3". Teachers no longer see the word
"assignment". The database model stays as it is: one `reviews` row, one
`assignments` row per class.

## 1. The review page

Top to bottom:

1. **Header** (as today): title, status, Try it, Edit, Duplicate.
2. **Objectives** (as today), with the change in §3.
3. **Publish** (as today), only while unpublished.
4. **Classes** (replaces the "Assignments" card), one row per class.
5. **Add a class** (replaces "Assign to a class"), §1.3.
6. Archive review (as today).

### 1.1 A class row, closed

```
Period 3 · Chemistry            Practice      ›  Open
Opens Mon 8:00 AM · due Fri 3:00 PM · Periodic table, Solubility
64% average · 5 of 24 mastered · 3 not started            [Edit settings]
```

- Line 1: the class (name · section), the type (Practice or Graded), and
  **Open**, which goes to the class's detailed page (§5.2).
- Line 2: when it opens and is due (graded: "deadline", with "extended" if
  it moved), and the reference sheets allowed ("No sheets" if none).
- Line 3: progress, the same numbers the Dashboard shows (average mastery,
  fully mastered, not started). For graded rows after the deadline:
  "Grades: 18 of 24 finalized" instead.
- Warnings, only when they apply: "Missing 1 objective the review now has"
  (today's drift note, now per row), "On watch: 2 students", "Closed"
  (archived).

Rows are sorted soonest due first, then by class name. Closed (archived)
classes sit at the bottom, behind "Show 2 closed".

### 1.2 A class row, open (Edit settings)

One row open at a time, so the page stays short with six classes. These are
the same settings the class page has today, with the same rules (the
database enforces them; the page only explains them):

| Setting | Practice | Graded |
|---|---|---|
| **Opens** | Editable until a student starts practicing, then locked: "Locked: students have started" | Same |
| **Due** | Editable any time, can be cleared | **Deadline:** can only move later, with a reason (audited; students never see it). Locked once any grade is finalized |
| **Reference sheets** | Editable any time while open | Same |
| **Objectives** | Add any time; remove only before anyone practices | Add or remove only before anyone practices |
| Type | Fixed when added (shown, not editable) | Same |
| Close / Reopen (today: Archive) | Any time | Only after every deadline, including extensions, has passed |
| Remove from this class (today: Delete) | Only with no history | Same |

Each setting saves on its own ("Saved" beside it), like the forms today, so
a teacher can change one thing without touching the rest.

**Questions per attempt** isn't listed. It's stored but unused (practice is a
continuous loop), and it's hidden today too (decision 7).

The detailed page (§5.2) keeps all of these as well, so a teacher who's
already there doesn't have to go back.

### 1.3 Add a class

Today's form, with one change: **pick one or more classes** (checkboxes;
classes it's already in are left out). The type, dates and reference sheets
entered apply to every class picked, and each class can be changed afterward
from its row. Behind the scenes it's one `create_assignment` per class (plus
`set_assignment_reference_sheets` if sheets are ticked). If one class fails,
the others are still added and the page says which didn't and why.

## 2. Apply to all classes

**Opens**, **Due/Deadline** and **Reference sheets** get **Apply to all
classes** in the open row. The other settings don't: type is fixed, objectives
have their own flow (§3), and closing or removing is a per-class decision.

- It's an explicit button, never automatic. Classes often differ on
  purpose (Period 1 meets on A days, Period 5 on B days), so a change to one
  class never silently changes another.
- First it shows what would happen, class by class:

  ```
  Apply "Due Fri 3:00 PM" to all classes?
  ✓ Period 1   Thu 3:00 PM → Fri 3:00 PM
  ✓ Period 5   no due date → Fri 3:00 PM
  – Period 6   Graded: deadlines change with "Extend", below
  [Apply to 2 classes]  [Cancel]
  ```

- **Graded deadlines** get their own "Extend for all graded classes" with
  one reason, recorded in each class's audit trail. Classes where the new
  deadline isn't later, or where grades are finalized, are listed as skipped.
- **Opens** skips classes where students have already started (locked).
- Closed classes are never changed.
- Afterward: "Saved for Period 1 and Period 5. Period 6 not changed: graded
  deadlines can only be extended."
- Each class is saved by its own call (the same RPCs as today), so it isn't
  all-or-nothing. That's fine here because the classes are independent, and
  the result says exactly which changed. (An all-or-nothing version would
  need a new RPC: §6.)

## 3. Objectives added to a review that's already in classes

Today a banner says new objectives "apply to new assignments", and the
teacher has to visit each class page to add them. Instead, right after an
objective is added to the review:

```
Also add "Limiting reagents" to these classes?
☑ Period 1 (Practice)  Mastery is recalculated: anyone at 100% now will be at 75%
☑ Period 3 (Practice)  No one has started yet
☐ Period 6 (Graded)    Locked: students have started. Duplicate the review for a retake.
[Add to 2 classes]  [Not now]
```

- It uses `add_assignment_objectives` and its rules exactly
  (`docs/assignment-objectives-design.md` §2): practice classes any time
  while open; graded only before anyone practices; the objective must have
  10 active questions and not be archived.
- Allowed classes are ticked by default; locked ones are shown, unticked
  and disabled, with the reason (decision 4).
- The recalculation warning is today's, worded per class with its real
  numbers.
- Choosing "Not now" leaves the per-row warning ("Missing 1 objective…"),
  where "Add" still works, as on the class page today.
- **Removing** an objective from the review offers the same in reverse
  (`remove_assignment_objective`, only where no one has practiced; it never
  removes a class's last objective). Unlike additions, **removal boxes start
  unticked**: the teacher opts in class by class (decision 5).

## 4. Wording: no "assignment" for teachers

**Students keep the word "assignment", permanently** (decision 9): their
home page, class pages and practice pages are unchanged, and no student
wording pass is planned.

| Where | Today | Proposed |
|---|---|---|
| Review page card | Assignments | **Classes** |
| Review page form | Assign to a class / Assign | **Add a class** / **Add to classes** |
| Review page banner | "Changes to the objectives apply to new assignments" | gone (§3 replaces it) |
| Class page card | Assignments ("Assign a published review from its page") | **Reviews** ("Add a review to this class from the review's page") |
| Dashboard card | Live assignments | **Reviews in progress** |
| Dashboard row | review title, class | **Unit 3 Review · Period 3 · due Fri** |
| Dashboard stat | Live assignments | **Reviews in progress** (counted per class) |
| Detailed page title | review title, "Assigned to Period 3" | **Unit 3 Review · Period 3** |
| Settings heading | Settings | **Class settings** |
| Archive | Archive assignment | **Close for Period 3** ("Students can't practice it; they keep their history") / **Reopen** |
| Delete | Delete assignment | **Remove from Period 3** |
| Objectives | Add to assignment / Remove this objective from the assignment | **Add to Period 3** / **Remove from Period 3** |
| Graded lock text | "Students have already practiced this graded assignment" | "Students in Period 3 have started this graded review" |
| Review archive | "Existing assignments aren't affected" | "Classes already using it aren't affected" |
| Publish card | "Unpublishing stops new assignments" | "Unpublishing stops adding it to more classes" |
| Setup checklist | Assign the review to a class | **Add the review to a class** |
| Error messages (`lib/db-errors.ts`) | "this assignment", "live assignment" | "this class's review", "a review a class is using" |

"Assign" survives only as an ordinary verb where it reads naturally, never as
a noun (decision 6). "Class settings" is the name for the per-class settings
everywhere.

## 5. Navigation

### 5.1 Getting to a class's settings

| From | Clicks | Path |
|---|---|---|
| **Reviews** | 2 | Reviews list → the review → **Edit settings** on the class row (inline) |
| **Dashboard** | 1 | "Reviews in progress" row → the class's detailed page (settings in its side column) |
| **Dashboard** (all classes) | 1 | The review title in that row → the review page |
| **My Classes** | 2 | The class → its "Reviews" list row → the detailed page |
| Watch list | 1 | As today: the student's activity, with a breadcrumb back |

### 5.2 The detailed page

- **URL:** `/reviews/[reviewId]/classes/[classId]` for teachers. A review is
  in a class at most once (the database already guarantees it), so the pair
  names the page, and "Reviews" stays highlighted in the sidebar. The old
  `/assignments/[id]` redirects teachers there; students keep using it,
  unchanged (decision 1).
- **Breadcrumb:** Reviews › Unit 3 Review › Period 3, plus a link to the
  class ("Period 3's page").
- **Content:** as today (details, objectives, grades, student progress,
  deadline changes, class settings, close/remove), with the §4 wording.
  Per-student pages move to `…/classes/[classId]/students/[studentId]` the
  same way.
- **Switching classes:** a small "Other classes: Period 1 · Period 5" row
  under the title, to jump between classes of the same review in one click.

No new sidebar item: "Reviews" is the way in, and the Dashboard is the
shortcut.

## 6. Database: no change

Everything above uses what exists:

- reads: `assignment_summary`, `assignment_objectives`, `assignment_progress`
  and the dashboard's existing queries (all teacher-readable through RLS);
- writes: `create_assignment`, `update_assignment`, `set_formative_due_date`,
  `extend_deadline`, `set_assignment_reference_sheets`,
  `add_assignment_objectives`, `remove_assignment_objective`,
  `archive_assignment`, `unarchive_assignment`, `delete_assignment`, called
  once per class.

The one thing that would need a change is making "Apply to all" or "Add to
several classes" all-or-nothing, which would need a batch RPC. I recommend
against it: per-class results are clearer, and the classes are independent
(decision 2).

The new page queries are per review (all its classes at once), not per
class, so the review page stays one round of queries however many classes
there are.

## 7. Formal assessments, same pattern

`docs/assessments-design.md` §6 already copies an assessment's default
settings to each class. It should follow this design from the start:

- **The assessment page is the one place.** Questions and default settings
  at the top, then one row per class: opens/closes, time limit, reference
  sheets, shuffle, when results are shown, which attempt counts, plus a
  status line ("Opens Tue 9:00", "Live: 18 of 24 working, 3 submitted",
  "Closed: average 81%") and **Open live view** while it's open.
- **Defaults and differences:** a class row shows where it differs from the
  assessment's defaults ("Time limit: 60 min (default 45)"). **Apply to all
  classes** works as in §2, with the assessment rule that settings change
  only until the window opens; after that, only "closes at" (later, audited)
  and per-student time.
- **Add classes** picks several at once, as in §1.3.
- **Detailed page:** `/assessments/[assessmentId]/classes/[classId]`
  (results, papers, item analysis, retakes), with the same breadcrumbs and
  class switcher.
- **Wording:** no "assignment" for teachers: "Unit 3 Test · Period 3 ·
  opens Tue". Its sidebar item stays "Quizzes & tests".
- **Database:** `assessment_assignments` keeps its name internally. It should
  get a unique (assessment, class) pair, like reviews, so the URL above
  works. That's part of the assessments migration (not written yet), not a
  change to anything that exists. §6 and §9 of the assessments design would
  be updated once this is approved.

## 8. Build plan (all app-side)

1. Wording (§4), the teacher URL and redirect, breadcrumbs and the class
   switcher (§5).
2. Class rows on the review page with progress and inline settings (§1.1,
   §1.2).
3. Apply to all classes (§2).
4. Add a class to several at once (§1.3).
5. Objective changes offered to classes (§3).

Each step ships on its own; tests cover the per-class results and skip
reasons, and the existing DB tests already cover the rules.

## 9. Decisions (approved 2026-12-06)

All approved as recommended, except 5 and 9, which the teacher changed.

1. **Teacher URL for a class's page.** Recommend
   `/reviews/[reviewId]/classes/[classId]`, with `/assignments/[id]`
   redirecting teachers and staying as is for students.
2. **Apply to all: per class or all-or-nothing.** Recommend per class
   (no database change), with a preview first and a per-class result.
3. **Graded deadlines across classes.** Recommend one "Extend for all
   graded classes" with one reason, written to each class's audit trail.
4. **Objective added to the review: which classes are ticked by default.**
   Recommend every class where it's allowed; locked graded classes shown
   disabled with the reason and "duplicate the review".
5. **Offer removals too** (objective removed from the review → remove from
   classes where no one has practiced). **Approved with a change:** yes, but
   removal boxes start **unticked** (the teacher opts in per class);
   addition boxes stay ticked by default.
6. **The verb.** Recommend "Add a class" / "Add to classes" on buttons and
   never "assignment" as a noun; "assign" can still appear in sentences
   where it's natural.
7. **Questions per attempt.** Recommend not showing it (unused by the
   continuous practice loop).
8. **Archive and delete wording.** Recommend "Close for Period 3" / "Reopen"
   and "Remove from Period 3".
9. **Students' wording.** **Decided:** students keep "assignment"
   permanently (home page, class page, practice). There will be no student
   wording pass; this change is teacher-only.
10. **Dashboard list.** Recommend flat rows, "Unit 3 Review · Period 3 · due
    Fri", soonest due first (it's for triage), rather than grouping by review.
11. **Assessments** (§7). Recommend adopting this pattern now and adding the
    unique (assessment, class) pair to the assessments migration when it's
    written.
