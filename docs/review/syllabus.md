# Review: `syllabus` (R4)

Pinned class resources and the Syllabus tab (`docs/resources-design.md`
§4). Branch from `resources` (R3), so it goes live after R1, R1b, R2 and R3.

## What's built

- **Pin a resource to the top of the class page.** On a resource's page,
  **Pin to the top of the class page** (for a supply list or a safety
  contract). Students see pinned resources in a **Class resources** box at
  the top of their class page once they're visible; the teacher sees them
  at the top of the class Overview ("Pinned for the class", with Draft on
  any not shown yet). A pinned resource still sits in its unit too.
- **A Syllabus tab on every class** (teachers: between Grades and Settings).
  - The teacher writes it in the Full editor (headings, tables, pictures,
    files). It saves as they type and is a **draft** until **Show to
    students**.
  - **Filled in by STEMwise**, after the teacher's text, read from the
    class settings each time so they're never typed twice and always
    match how grading works:
    - **How grades work**: the grade categories and their weights (or
      "every graded item counts the same" without weights).
    - **Late and missing work**: the class policy in plain words, with the
      same worked example the gradebook uses. Only the policy grading
      uses: a draft policy never shows.
    - **Units**: the list of units (off at first; the design says
      "optionally").
    Each has a switch, and the page shows exactly what students will see
    below the text as the switches change.
  - **Preview and print**: the student's page, with **Print or save as
    PDF**. It prints without the menus.
- **Students** get a Syllabus tab only once it's shown. If they open the
  address before that: "Your teacher hasn't shared a syllabus yet."

## Migration

`20270126120000_mastery_lab_syllabus.sql` (adds only; undoable by dropping
what it adds and restoring `can_see_content_item`):

- `resources.pinned_at` (empty: not pinned) and `set_resource_pinned`
  (its teacher only).
- `course_syllabi`: one per class, made the first time the teacher saves
  (reading it makes no row). Text, visible (default **false**), and the
  three block switches (grades on, late policy on, units off). RLS: its
  teacher, or a student of the class once shown
  (`private.can_read_syllabus`).
- Files in it follow it (R2): hidden while a draft, readable by the
  class's students once shown.
- RPCs: `save_syllabus`, `set_syllabus_options` (null keeps a setting) for
  the class's teacher; `syllabus_of` for the teacher (defaults when there's
  no syllabus yet) or a student of the class (null while a draft), refusing
  anyone else, with the live blocks.

**The database can go live before the code.** Nothing existing changes.

## Decisions (please look)

1. **The filled-in blocks come after the teacher's text**, each with a
   switch, rather than as blocks placed anywhere inside the text. Simpler
   to use and can't be deleted by accident; the design doesn't say where
   they go. Placing them inside the text could come later.
2. **Draft until "Show to students"**, like resources. A class's students
   see nothing new until the teacher decides.
3. **The late policy shown is the applied one.** A saved but not applied
   draft policy isn't shown (it doesn't change grades yet either).
4. **Units list off at first** ("optionally" in the design); grades and the
   late policy on.
5. **Pinned order:** first pinned first. Pinning doesn't change who can
   read a resource.
6. **Copy to next school year isn't built anywhere yet**, so the syllabus
   and pins can't be copied that way either. When it's built, the syllabus
   row and `pinned_at` copy with the class, back to draft.
7. **Every class's tabs scroll sideways at phone width** (the student's
   tabs didn't before; they now have up to three).
8. **Fixed during checks: the editor no longer restarts after the first
   save.** It was keyed by the syllabus row, which only exists once the
   first save makes it, so a teacher pausing for a second while writing a
   new syllabus would have lost their place in the text. It's now keyed by
   the class.

## Checks

- Typecheck, lint, build: pass.
- Unit tests: 602 pass. The first full run found that the syllabus text
  wasn't listed with its editor level (`lib/student-text.ts`); it is now
  (Full).
- DB suite: 481 pass.
- Full browser suite (Chromium and WebKit): 417 passed, 3 failed, 18
  skipped, 2 didn't run. Fixed:
  - 09 (Grades): the test expected the class tabs without Syllabus.
  - 66 test 1 (Chromium): the editor restarted after the first save
    (decision 8, a real bug).
  - 45 "a wrong file says what to do" (Chromium only, under full load):
    a one-off timeout. Rerun once with 09 and 66: 45 passed in both
    browsers, as did 09.
  - That rerun showed 66 test 1 failing in WebKit because both browsers
    share the class (Chromium had already shown the syllabus). Test 1 now
    starts by putting it back to a draft with Units off.
  - 66 rerun alone: 11 passed, 0 failed (both browsers).
- The fixes are in R5's (`canvas-pages`) full browser run too, which
  contains this branch.

## Hand test

1. A class → **Syllabus**. Write a welcome with a heading, a table and a
   file. Does the editor feel the same as resources?
2. Look at **Filled in by STEMwise**: does "How grades work" match your
   grade categories in Settings? Change a weight in Settings and come back:
   it changed.
3. Switch on **Units**: the list appears in the preview below.
4. **Preview and print** → **Print or save as PDF**: clean pages, no menus?
   Do the late policy sentences read clearly for a family?
5. **Show to students**. As a student, the class has a **Syllabus** tab;
   it reads well on a phone.
6. Open a resource → **Pin to the top of the class page** → **Show to
   students**. The student's class page shows it in **Class resources** at
   the top; your Overview shows it too.
