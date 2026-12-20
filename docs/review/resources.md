# Review: `resources` (R3)

Resources in units (`docs/resources-design.md` §4). Branch from
`content-files` (R2), so it goes live after R1, R1b and R2.

## What's built

- **Resource is a new kind of unit item**, next to Practice, Lab,
  Assessment and Video, ordered with them (drag, ↑/↓, Move to…). **+ New →
  Resource** and **+ Add to unit → New resource here** make a draft called
  "Untitled resource" and open it with the title selected, ready to type
  over. It has no grade and no due date.
- **One page per resource for the teacher:** the title, "Resource · Draft"
  or "Resource · Visible", the saved pill and who sees changes, the Full
  editor across the page (headings, tables, math, callouts, pictures and
  files from R2), **Preview as student**, **Show to students** / **Back to
  draft**, and More: **Duplicate** and **Remove from class**. Everything
  saves as it changes.
- **Show it with:** a checklist of the class's practice, assessments, labs
  and videos, grouped by unit. Students then see a link to the resource
  beside each ticked item: "Stuck? Review: …" with practice, "Study first:
  …" before an assessment, "See also: …" with a lab or video. It shows on
  their Home (beside the item in what's due), the class page, the practice
  page, the assessment's start screen, the lab's banner and the video page.
  One copy: editing the resource changes it everywhere.
- **Students read it on its own page:** the title, a **table of contents**
  ("On this page") when it has 3 or more headings, a **Print** button, and
  the text. It reads well at phone width and prints without the menus.
  Drafts never reach students (the database refuses them, not only the
  page).
- **Class page for students:** visible resources sit in their unit among
  the work, in the teacher's order, with **Read →**. A unit with only
  resources says "2 to read".
- **Search this class** on Units also finds a resource by words in its
  text, not only its title. A **Resources** filter shows only resources.
- **Links inside rich text** to a resource (`/go/resource/…`) now open it:
  the teacher's page for the teacher, the reading page for a student once
  it's visible.

## Migration

`20270125120000_mastery_lab_resources.sql` (adds only; undoable by dropping
what it adds and restoring the two functions it extends):

- `resources`: title, the text (rich, and the same words in plain text for
  search), visible (default **false**: a draft), times. RLS: its teacher,
  or a student of its class once visible (`private.can_read_resource`).
- `activities` gets kind `resource` and a `resource_id` column (unique).
  Existing rows are untouched.
- `resource_links`: which items a resource shows beside, in order. Same
  class and same teacher only, never another resource. RLS follows the
  resource.
- R2's file tracking now covers resources: files in a resource can be
  opened by whoever can read the resource, and not while it's a draft.
  (`tg_content_file_uses` reads the column named by the trigger;
  `can_see_content_item` has a resource case.)
- RPCs, each checking the caller is the resource's teacher:
  `new_resource`, `save_resource` (title and/or text; null keeps that
  part), `set_resource_visible`, `set_resource_links`,
  `duplicate_resource` ("Copy of …", a draft, right after it; it isn't
  shown with any item until the teacher ticks some), `remove_resource`.
- `private.copy_resource` is there for copying a class to next year.

**The database can go live before the code.** Nothing existing changes; no
resource exists until a teacher makes one with the new code.

## Decisions (please look)

1. **Shown to every period at once.** Per-period timing ("show starting
   on a date") is a later step, as the design says.
2. **Remove deletes the resource.** There's no student work to keep, so
   there's no Archive: Remove (with "This can't be undone") takes it off
   every item and out of the unit. Back to draft is the way to hide one
   for now.
3. **"Show it with" lives on the resource's page**, not on each item's
   settings: one place to see everything a resource is attached to.
   Archived items aren't offered unless already ticked.
4. **The lead words:** "Stuck? Review:" (practice), "Study first:"
   (assessment, from the design) and "See also:" for labs and videos (the
   design doesn't say).
5. **Table of contents from 3 headings** (Heading 2 and 3). Shorter
   resources don't need one.
6. **Copy to next school year isn't built anywhere yet**, so resources
   can't be copied that way either. `private.copy_resource` is ready for
   it (visibility resets to draft, as the design says).
7. **Pinned class-wide resources and the Syllabus tab are R4**, the next
   batch.
8. **Printing any page now leaves out the menu bar and sidebar** (a small
   change to the app's layout, so every page prints cleanly).
9. **Search looks at the first 20,000 letters** of each resource's text.
10. Colours: teachers' **Resource** tag is violet; students' rows say
    **Read**.

## Checks

- Typecheck, lint, build: pass. Unit tests: 598 pass. DB suite: 476 pass.
- Full browser suite (Chromium and WebKit), with `content-files` merged
  in: 411 passed, 2 failed, 18 skipped, 3 didn't run. Every failure was in
  this batch's own new spec 65, and each was the test's mistake, not the
  app's:
  - the student's class page shows units folded, and the resource (made
    with no unit) was in the folded "Other assignments" group;
  - after Duplicate, Next keeps the page it came from mounted but hidden,
    so "the title box" matched two;
  - Chromium and WebKit share the class, so the other browser's resource
    can be listed beside Moles practice too.
  The spec now opens the group, looks only at what's showing and checks its
  own resource. Spec 65 then passed 11 of 11. (WebKit's first try also
  sat on "Making a draft…" while the computer was busy; it went through on
  every rerun.) The later `syllabus` and `canvas-pages` full runs include
  all of this again.

## Hand test

1. Units → **+ New → Resource**. The page opens with "Untitled resource"
   selected. Type a title. It saves on its own.
2. Write a few paragraphs with **three headings**, a table and a picture.
   Does the page feel like a document editor, full width?
3. Under **Show it with**, tick one practice and one assessment.
4. Click **Preview as student**: the title, an "On this page" list that
   jumps to each heading, and your text. Click **Back to editing**.
5. Click **Show to students**. The tag says "Resource · Visible".
6. As a student: Home shows "Stuck? Review: …" under that practice, and
   the assessment's start screen shows "Study first: …". Do they read
   naturally?
7. As the student, open the class page: the resource sits in its unit with
   **Read →**. Open it on a phone (or a narrow window): easy to read?
8. Press **Print** on the student's page: no menus, clean text.
9. Back as the teacher, search Units for a word that's only in the text: it
   finds the resource.
