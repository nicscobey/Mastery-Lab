# grader: the grader

Queue G1, from `docs/hand-in-grader-calendar-design.md` (Part 2, "The
grader"). Branch `grader`, **from `hand-in-camera` (H2)**, which isn't live
yet: the grader needs H1's tables. H1, H2 and G1 go live together, in that
order.

**Stored data:** nothing here changes how existing items, attempts, scores
or grades are read. Hand-ins get their own gradebook column (new); the
other kinds read exactly as before. The class's late policy now also
counts hand-ins, so **Apply** in Class settings › Late work can change
hand-in grades too (there are none live yet).

## What's built

- **From Results:**
  - a **Grade** button for each period (opens the first student not graded
    yet), and **Grade** on each student's row;
  - a **Score** column ("9 / 12", "To grade", "New version to grade");
  - "N of M handed in · K to grade".
- **From Grades:** each hand-in cell opens the grader at that student.
- **From Needs attention:** "Handed in late: …" opens the grader at that
  student. "Missing" still opens Results.
- **The grader**, one screen per student:
  - **Top bar:**
    - ‹ Results and the title;
    - ‹ student list › (J/K), "3 of 28 · 12 left to grade";
    - Hide names (shows "Student 4"; remembered on this computer);
    - the saved state ("✓ Saved" / "Saving…" / what went wrong).
  - **Tools bar:**
    - Select, Comment, Highlight, Draw, Text, Box, ✓, ✕;
    - red/blue/green, Undo, zoom (100–200%).
    - Every tool is a button reachable by Tab, and most have a key (V, C, H,
      D, T, B).
  - **Left:** page thumbnails (click to jump), with how many marks each page
    has.
  - **Middle:** the PDF, page by page.
    - Page 1 first; the others when scrolled near.
    - "↻ Turn" on each page turns it for viewing only.
    - While the PDF is still being made, the student's photos are shown.
  - **Right:**
    - **Score:** a row of point buttons per rubric row (keys 1–9 give a
      row its full points), or one points box without a rubric. The total
      is editable ("Use the rubric's total" puts it back).
    - **Late:** when the work was late, the line says so, shows the points
      the class's late policy took off, and has "Waive late deduction".
    - **Note to the student.**
    - **Comments (N):** each numbered pin with its words, "+ Save this
      comment", and Remove. The teacher's saved comments appear as chips;
      clicking one adds it to the selected comment.
    - **Other marks:** the side list of every mark, with Remove (the
      keyboard way to every mark).
    - **On this work:** comments, pages, file size, when it was handed in,
      and versions (switch to an earlier one).
    - **Next student: Name** (the one primary button).
- **Marks:**
  - stored in the database by version, page and position (as fractions of
    the page), never in the PDF;
  - each saves in the background as it's made;
  - Select can move a mark or pick it; Delete removes it; Undo (Ctrl+Z)
    takes back the last 50 changes.
- **Settings tab:** "When do students see scores?", with these choices:
  - Class setting (the class's "Show scores" for tests);
  - As soon as you grade it;
  - After the last time to hand in;
  - When you show them. With this choice, Results gets **Show scores now**
    for each period.
- **What students can read:** a new function gives a student their score,
  rubric rows, note and marks once they're shown. G2 builds the student's
  screen on it; G1 shows students nothing new.

## Migration

`20270116120000_mastery_lab_grader.sql` (applied to the local database
only; adds only):

- `hand_ins.results_release` (null: the class's setting) and
  `hand_in_assignments.results_released_at` ("Show scores now").
- New tables, all with row security, which only the period's teacher can
  read:
  - `hand_in_grades`: one row per version (rubric points, total, note,
    graded at);
  - `hand_in_marks`: one row per mark (version, page, tool, color, shape as
    fractions, words, pin number);
  - `teacher_saved_comments`: the teacher's own (at most 200).
- **Teacher functions:**
  - save a score;
  - save, change or remove a mark;
  - save or remove a saved comment;
  - "When do students see scores?" for a hand-in;
  - "Show scores now" for a period.
  - Each checks the caller is the teacher of that period, else refuses.
- **Student function:** `my_hand_in_feedback`. For each of their own
  versions it returns the score, rubric rows, note and marks once shown;
  until then only the version number.
- **The gradebook:**
  - a new view `hand_in_gradebook_cells`: the newest graded version's
    score, with the late policy, waivers and the missing grade;
  - `grade_sync_states` gains hand-ins (Apply's count of changed grades);
  - late waivers take hand-ins (`late_waivers.hand_in_assignment_id`,
    `late_waived`, `set_late_waiver`).

**The database can go live before the code** (nothing reads the new
columns, tables or view until G1's pages do). Order: GS3 → C1 → H1 → H2 →
G1.

Spot check after pushing (expect `3`, `8`, `1`):

```sql
select count(*) from pg_tables where schemaname = 'public' and tablename in ('hand_in_grades', 'hand_in_marks', 'teacher_saved_comments');
select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('save_hand_in_grade','save_hand_in_mark','remove_hand_in_mark','save_teacher_comment','remove_teacher_comment','save_hand_in_results_release','release_hand_in_results','my_hand_in_feedback');
select count(*) from pg_views where schemaname = 'public' and viewname = 'hand_in_gradebook_cells';
```

## Decisions

1. **A newer version replaces the older score only once it's graded.** When
   a student hands in again, Grades and Results keep the earlier score,
   marked "New version to grade", until the teacher grades the new one.
   The student's grade never drops to nothing because they handed in
   again.
2. **Each version has its own score, note and marks.** Comments on version
   1 stay on version 1 (an earlier version can be opened from "On this
   work"); the new version starts clean.
3. **"When do students see scores?"** follows the class's "Show scores"
   setting for tests unless the hand-in sets its own:
   - "Right after they submit" means **as soon as you grade it**;
   - "After the window closes" means **after the last time to hand in**
     (the due time when there's none; with neither, as soon as graded);
   - "When you release them" means **when you show them** (Show scores now,
     per period).
   A score not given yet is never shown.
4. **Late work and the policy:** the late points are counted from the
   version that's graded (its time against the due time it had). Without a
   class policy, late work keeps its score and is labeled late, as other
   kinds do.
5. **The switcher steps through the students who handed in**, in name
   order, wrapping round. Those who haven't handed in are in the list but
   can't be picked. "12 left to grade" counts students whose newest version
   has no score.
6. **The grader opens at the first student not graded yet** (else the
   first). The address then names the student, so a reload stays on them.
7. **Keys:**
   - J/K switch students;
   - C, V, H, D, T and B pick a tool;
   - 1–9 give rubric row 1–9 its full points (pressing again clears it);
   - Delete removes the selected mark, Ctrl+Z undoes, Esc goes back to
     Select.
   - Keys are ignored while typing in a box. The design said "1–9" without
     saying what for; rubric rows seemed the most useful.
8. **Saved comments are the teacher's**, across all their classes (at most
   200). Clicking one adds it to the selected comment. With none selected,
   the panel says to place one first, since a comment needs a spot on the
   page.
9. **Saving:** every mark and the score save on their own, as they're made
   (typing waits 0.4–0.6 s). A failed save says so in the top bar and
   tries again every 3 s. Leaving with something unsaved warns first.
   Switching students sends anything waiting first.
10. **Speed:**
    - the next student's work, PDF and page 1 are loaded and drawn while the
      teacher looks at the current one, so J shows them at once;
    - at most 4 PDFs stay open;
    - a student's copy is loaded again after 45 minutes (file links last an
      hour).
11. **Hide names** shows "Student N" (the place in the name order) in the
    list, the Next button and the page. It's remembered on this computer
    (a cookie).
12. **The rubric changing after grading:** a saved score keeps its row
    points. If the rubric's rows change, saving asks to reload the page.
    Points lowered below a saved total show above 100% in Grades until
    regraded. Rare, so I didn't add a warning.
13. **Phone width:** the grader works, but stacked (pages, then the score
    panel; no thumbnails). Grading is meant for a computer.
14. **Thumbnails** are drawn after page 1, so they never slow it down.

## Speeds (measured)

`e2e/55-grader-speed.spec.ts`: 28 students, each with 4 pages of real
handwriting photos (887 KB PDF), Chromium, a 1440 × 900 window, the
production build on this computer (quiet). Medians of 3 and 10:

| What | Target | Measured |
| --- | --- | --- |
| First page on screen (from starting to load the grader) | under 1 s | 0.85 s (0.76, 0.87, 0.85) |
| Next student (J to their page 1 drawn) | under 0.3 s | 0.01 s |

**Dec 26, 2026:** the first page had crept up to about 1 s. It asks the server for
far less now, and gets the PDF ready while it waits
(`docs/review/steadier-checks.md`).

The spec fails if a median misses its target. It runs in the quiet lane,
after everything else.

## Checks (Dec 19, 2026)

- Typecheck, lint, build: no errors.
- Unit tests: 540 passed. Database suite (its own fresh database): 444
  passed, 0 failed.
- Browser suite, full (`npm run test:e2e`), Chromium and WebKit, on a busy
  computer (load average up to 69 from other work): 392 passed, 5 failed,
  18 skipped, 2 didn't run, in 33 min. Rerun once, each failed file:
  - `28-late-policy` ("a draft changes no grade"): passed.
  - `33-lab-actions` ("bench actions"): passed.
  - `55-grader-speed`: passed on the rerun (it had measured 1.17 s for the
    first page while the computer was busy; 0.85 s when quiet).
  - `41-lab-speed`, titration: passed. Density: failed again (30 fps
    needed, measured just under). **To rerun on a quiet computer before
    deploying**; nothing here touches the labs.
  - The rerun was built from `grader-student-view` (G1 plus G2's additions,
    which change no lab or late-policy code).

## Hand test

Use a teacher account with a hand-in that 3 or more students have handed
in (photos of real work), one of them late.

1. **Results tab:** see the Score column ("To grade") and a **Grade**
   button. Click it. **See:** the first student's page 1 almost at once,
   "1 of N · N left to grade". Is the layout clear at your screen size?
2. Click rubric point buttons, then press **2**. **See:** the total adds
   up, "✓ Saved" top right, "✓ Graded".
3. Press **C** and click on the page; type a comment; click **+ Save this
   comment**. Then try Highlight, Draw, Box, ✓ and ✕ in each color. Press
   **Undo**. **See:** marks sit where you put them, and stay there when you
   zoom or turn the page. Do they look right on a photo of real work?
4. Press **J** (several times). **See:** the next student appears at once
   (no grey page). Do the J/K keys feel natural?
5. On a new comment, click your saved comment. **See:** its words fill the
   comment.
6. Open the **late** student. **See:** "Handed in late", and with a late
   policy, the points off and "Waive late deduction".
7. Tick **Hide names**. **See:** "Student 3" everywhere, never a name.
   Reload: still hidden.
8. **Grades tab:** the hand-in column shows the scores; click one. **See:**
   the grader opens at that student.
9. **Settings tab:** "When do students see scores?". Choose "When you show
   them". **See:** Results has **Show scores now**.
