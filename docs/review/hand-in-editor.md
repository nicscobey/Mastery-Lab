# Hand-in instructions in the one editor

Branch `hand-in-editor`, from `ui-polish` (it needs nothing from `roles`,
`density-fixes` or `stoichiometry-lab`). Not pushed. Roadmap item "Hand-in
instructions in the one editor" (New ideas, 2026-12-21).

## What changed

- **Teachers:** a hand-in's Instructions tab now uses the one rich-text
  editor at the Full level (`docs/resources-design.md` §1a), like practice
  and Assessment instructions: bold, lists, links, headings, math,
  pictures and files. It saves as you type and shows Saved.
- **Students:** the hand-in page shows the instructions as formatted text
  (lists, links, pictures, file cards), in the same "From your teacher"
  box.
- **Older hand-ins:** plain-text instructions written before this still
  show (turned into paragraphs). The first edit in the editor saves them
  as rich text and clears the old plain copy.
- **Copy for next school year** copies the rich text too.

## Migration

`20270216120000_mastery_lab_hand_in_instructions_html.sql`

- Adds `hand_ins.instructions_html` (null by default = today's behavior;
  at most 20,000 characters).
- `save_hand_in` accepts `instructions_html` (saving it clears the plain
  `instructions`); it still accepts `instructions`. It now also returns
  `instructions_html`.
- `copy_hand_in` copies it. `my_hand_ins` gains the column (at the end).
- Pictures and files in the instructions count as uses
  (`content_file_uses`, new kind `hand_in`), so the unused-file cleanup
  keeps them, and only the teacher and students who can see the hand-in
  (opened, active period, unit shown) can open them.

Can the database go live before the code? **Yes.** Nothing reads the new
column until the new code ships, and the old code keeps saving plain text.
Spot check after pushing the database:

```sql
select count(*) filter (where instructions_html is not null) as rich, count(*) as all_hand_ins from public.hand_ins;
```

Expect `rich = 0` until a teacher edits instructions in the new editor.

No stored scores, grades, attempts or pages change.

## Decisions

1. **Convert on first edit, not in the migration.** Old plain text shows
   as paragraphs until the teacher edits. Alternative: convert every row
   in the migration. Rejected: it rewrites teachers' data in bulk for no
   visible gain, and practice and Assessments already work this way.
2. **Full level**, as §1a says for instructions (pictures and files
   allowed). Alternative: Short. Rejected: teachers attach worksheets to
   hand-ins most often.
3. **The plain `instructions` column stays** (cleared on the first rich
   save) so the change can be undone and older code keeps working during
   a deploy. It can be dropped later.

## Also fixed

- "Add a blank" in the question editor keeps the cursor in the question
  when clicked (see Checks, 71). Nothing else about blanks changes.

## Security self-review

- No new table or function exposed; `save_hand_in` still requires the
  teacher who owns the hand-in (a student is refused, tested).
- The HTML is sanitized at the Full level in the server action before
  saving, and again when shown (`RichContent`).
- Files in the instructions open only for the owner and students who can
  see the hand-in; a student in a period without it is refused (tested).

## Checks

- Typecheck, lint: pass.
- DB `hand-ins.test.mjs`: 9 pass (a new test for rich instructions,
  files and the copy; the first test now also expects
  `instructions_html: null` in what `save_hand_in` returns).
- Browser `52-photo-hand-in` (Chromium and WebKit): 15 passed; it now
  types a paragraph and a bulleted list in the editor and checks the
  student sees the list.
- Build: pass. Unit tests: 750 pass (the list of rich-text columns,
  `lib/student-text.ts`, now includes `hand_ins.instructions_html`; the
  first run caught that it was missing). DB suite: 597 pass.
- **Full browser suite:** 517 passed, 7 failed, 7 didn't run. Rerun once:
  15, 47, 52 and 55 passed. Two kept failing:
  - **71 Fill in the blanks** failed the same way on `ui-polish`, so it
    was already there: on a busy computer, typing right after clicking
    "Add a blank" went to the button (the space pressed it again).
    **Fixed** here: the button no longer takes the focus on a mouse
    press. 70, 71, 72 now pass (27 passed).
  - **41 lab speed** (titration 7 fps): this Mac's screen is locked
    overnight, so the browser slows its drawing. Not caused by this
    branch (no lab code changed). It needs a rerun with the screen
    awake before a deploy.

## Hand test

1. As a teacher, open a hand-in that had instructions before this change.
   You should see the old text in the editor, as paragraphs.
2. Add a bulleted list and make a word bold. "Saved" should show within
   a second or two.
3. Add a picture and a PDF to the instructions. Both should appear.
4. Reload the page. Everything you added should still be there.
5. Sign in as a student in that period and open the hand-in. The "From
   your teacher" box should show the list, the bold word, the picture and
   the PDF card, and the PDF should open.
6. At phone width, the instructions box should fit the screen without
   sideways scrolling.
7. Clear all the instructions as the teacher. The student's page should no
   longer show the "From your teacher" box.
