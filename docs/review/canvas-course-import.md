# canvas-course-import: bring a whole Canvas course over

Phase 1 of `docs/canvas-course-import-plan.md`. Branch `canvas-course-import`,
from `long-lists` (not live yet; it's needed, because a full course has more
skills than a class page could show before). Not deployed.

**What it does:** on Units → + New → **Import a Canvas course** (also in class
settings and in an empty class), the teacher picks the `.imscc` file Canvas
gave them, looks over what STEMwise suggests, and clicks Import. Then a report
says what came over, what's left to do, and what stays in Canvas.

**With your Honors Chemistry export:** about 5 seconds to read and 18 to
import. 34 units, 240 skills, 57 practices, 23 assessments and 1,664
questions. Every one of the file's 2,439 question entries is accounted for:
1,664 came over, 757 are listed with the reason, and 18 are passages or text
blocks. Importing the same file again copied nothing twice.

## Migrations (two)

`20261231120000_mastery_lab_course_import`:

- Three new tables: `course_imports` (one row for each upload),
  `course_import_items` (what was found, and what the teacher chose) and
  `canvas_links` (which Canvas item became which STEMwise item, so importing
  again doesn't copy twice). A teacher can read only their own rows, and can
  change them only through checked functions.
- Eleven functions, and a private storage folder `course-imports` (25 MB a
  file). A teacher can put a file there only for an import they started.
- **It changes nothing that exists.** No stored score, grade or attempt is
  touched. **The database can go live before the code.**

`20270101120000_mastery_lab_check_costs`: **speed only; who can see what
stays the same.** The database sometimes asked "may this student read it?"
about every practice in STEMwise to find the student's own few, so student
pages got slower with each practice anyone made. With about 400 practices in
the local database, Home took over 8 seconds and failed; now it takes 0.04.
One imported course adds about 80 practices, so this goes live with the
import. It can also go before the code.

Spot check after both are pushed (expect `3, 11, false, 16`):

```sql
select
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
     and c.relname in ('course_imports', 'course_import_items', 'canvas_links')) as tables_locked,
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('start_course_import', 'course_import_uploaded', 'claim_course_import', 'stage_course_import',
       'fail_course_import', 'save_course_import_choices', 'begin_course_import', 'cancel_course_import',
       'import_course_item', 'fail_course_item', 'finish_course_import')) as functions,
  (select public from storage.buckets where id = 'course-imports') as folder_is_public,
  (select count(*) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.procost = 5000) as checks_priced;
```

## Decisions

1. **Only questions and settings are uploaded.** Pictures, videos, documents
   and page text stay on the teacher's computer. 155 MB became 1.3 MB.
2. **The uploaded file is deleted as soon as it's read** (the plan said 7
   days). The copy kept for the review page is cleared after the import.
3. **What counts as practice:** unlimited tries, no time limit and no access
   code. The teacher can switch any quiz. The plan said "ungraded", but every
   quiz in the real course has points.
4. **A bank becomes a skill.** Questions typed into a quiz stay with that
   assessment, or become a skill of their own if the quiz becomes practice.
5. **"Combine the small skills in each unit"** is a button with Undo, not the
   default (question 1 under "Waiting for you").
6. **A module with nothing to bring over starts unticked,** so it doesn't make
   an empty unit ("Sub Plans", "Quick Links", "Handouts").
7. **Nothing students practice changes.** Questions added to a skill the class
   already had arrive as drafts. Everything made is a draft until assigned.
8. **A question is never half brought over.** With a picture, a shared passage
   or a formula that can't be written as text, it stays behind and is listed.
   Simple formulas are written out ("(18.0 g)/(1 mol)"), with a note.
9. **Choices that point at each other** ("All of the above") aren't shuffled.
10. **No time limit in Canvas** becomes the class's usual limit, with a note.
    Access codes and due dates aren't copied.
11. **The import runs on the server,** signed in as the teacher, so the
    teacher can leave. If it's cut off, it carries on the next time the
    import page is open.
12. **Long unit names:** the "Move to…" menu on Units no longer grows to fit
    them and covers the row.

## Security

- **Only the teacher's own class:** the database checks it in every function.
  Tested as another teacher and as a student, who can't open the page, the
  progress or the file.
- **Zip bombs:** limits on the file, each piece, the total and the number of
  files. Unpacking stops at the size a piece claims.
- **XML:** our own small reader. Anything with a DOCTYPE or its own entities
  is refused (XXE), and there are limits on depth and size.
- **HTML:** questions become plain text. Quiz instructions are the only HTML
  kept, cleaned exactly as the editor cleans it, without pictures.
- Answers go straight into the teacher-only tables.

## What can't come over yet (your course)

| What | How many |
|---|---|
| Number answers | 284 |
| Multiple choice with a picture | 181 |
| Fill in the blank | 85 |
| Hot spot | 74 |
| Multiple choice about a shared passage | 40 |
| Essay | 37 |
| Matching | 27 |
| Multiple answers | 17 |
| More than 6 choices | 10 |
| Ordering, categorization | 2 |
| Pages (listed, with links) | 86 |
| Canvas assignments | 83 |
| Files (pictures, videos, documents) | 884 |
| Links, headings, assignment groups, the syllabus | 8, 80, 7, 1 |

One quiz has no questions in the file at all. The report says how to bring it
over by itself.

## Checks

All run on `drop-ab-columns`, which includes this branch, on 2026-12-17:

- Typecheck, lint and build: clean.
- Unit tests: 460 passed. Database tests: 356 passed.
- Browser tests: 318 passed, none failed, in Chromium and WebKit. 18 are
  skipped in WebKit on purpose: they need Chromium to slow the page down or
  measure jumps.

## Not tested

- On the live site. The import uses the hosted file storage there, which works
  like the local one but hasn't been tried.
- Classic quizzes. The reader handles them, but your course has only New
  Quizzes, so they're tested only with made-up files.

## Hand test

Use a **new class**, so your real ones stay as they are.

1. My Classes → make a class called "Import test". In Units, click **+ New** →
   **Import a Canvas course**. Are the Canvas steps right for your school?
2. Choose your Honors Chemistry `.imscc` file. Within about 10 seconds you
   should see your modules as units, with counts.
3. Open one unit you know well. Are the quizzes right, and does each say
   Practice or Assessment as you'd want?
4. Read the "practices can't be assigned yet" box. Click **Combine the small
   skills in each unit**, look at the result, then click **Undo**. Is it clear
   what it did?
5. Click **Import**. The bar should move and finish in about 20 seconds.
6. Read the report. Is it clear what you'd do next?
7. Open **What stays in Canvas** → pages, and click one. It should open that
   page in Canvas.
8. Click **Go to Units** and open one practice and one assessment. Check three
   questions against Canvas: wording, choices, right answer.
