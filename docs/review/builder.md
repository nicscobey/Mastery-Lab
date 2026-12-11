# One-page builder, steps 1 and 2: review notes

Branch `builder`, from `school-calendar`. Not pushed, not deployed. Design:
`docs/one-page-builder-design.md` §16, steps 1 and 2.

## What to look at locally

1. A class → the new **Settings** tab → Gradebook & defaults.
   - With a class that has no categories, the empty state offers the
     starting set or "+ Add category".
   - Watch the "✓ Saved automatically" pill and the "✓ Saved" next to each
     field as you edit.
2. The one-time tip "There's no Save button…" shows once per teacher.
   "Show the tutorials again" in Profile brings it back.
3. The rich-text editor has no real screen until step 3. To try it, run
   the app with `STEMWISE_DEV_PAGES=1` and open `/dev/rich-text` as a
   teacher.

## Migrations and their path

- **Step 1: no migration.** The one-time tip reuses `user_tutorials` (key
  `autosave_tip`).
- **Step 2:** `supabase/migrations/20261221120000_mastery_lab_gradebook.sql`.
  - **Additive.** It adds two tables (`gradebook_categories`,
    `course_defaults`) and two columns, `courses.weighted_categories`
    (default true) and `activities.category_id` (null = Not graded).
  - **Two triggers on `activities` inserts** copy the course defaults into
    new items.
  - **No existing function, policy or view changes.**
  - Applied locally with the scratchpad `apply-sql.mjs` (no reset).
- **Order on hosted, after `school-calendar`'s 20261220120000:**
  1. dry run;
  2. `db push --remote`, before the code;
  3. spot-check: 2 new tables, and both new columns present;
  4. ff `main`, then push.

  The old code never reads the new tables. The triggers only fill the new
  column and a draft test's time limit, shuffles and "which attempt counts"
  from the defaults. With no defaults saved, those are today's values
  (30 minutes, shuffled, highest), so nothing changes for existing classes.
- **Rollback:** revert the code. The tables and triggers can stay: a class
  with no saved defaults behaves exactly as before.

## Decisions

Wherever the design gave an answer, I followed it. Everything I had to
decide is listed here.

### Step 1: shared pieces

1. **Our own sanitizer, no new dependency.**
   - `lib/rich-text.ts` is an allowlist: p, br, strong, em, u, sub, sup,
     ul, ol, li, a, img.
     - Links: http, https or mailto, opened in a new tab with
       `rel="noopener noreferrer"`.
     - Images: https only, with alt text.
   - It runs without a DOM, so the server (saving) and the browser (the
     editor) use the same code.
   - Rich text is sanitized when saved and again whenever it's shown.
   - Text pasted from Google Docs keeps bold, italic, underline, sub and
     sup even when they come as styles.
   - Saved text is capped at 20,000 characters.
2. **The editor uses the browser's own editing commands**
   (`contentEditable` and `execCommand`), with no editor library.
   - `execCommand` is deprecated but works in every current browser.
   - If that ever changes, only the editor needs replacing: the stored
     format (sanitized HTML) stays the same.
   - Chromium wouldn't turn subscript or superscript off at the caret, so
     the editor moves the caret past the `<sub>` itself.
3. **Images are added by address** (https) for now. Uploading needs
   storage, which comes with Resources.
4. **Autosave.**
   - Typing saves after a 0.8-second pause. Switches, menus and leaving a
     box save at once.
   - A failed save retries with the latest value after 2, 5 and 10
     seconds, then every 20.
   - A save the server refuses with a check (for example, two categories
     with the same name) doesn't retry. The pill says "Not saved: see the
     message below", and the field says what to fix. This "failed" state
     isn't in the design, which only has "retrying".
   - The header pill is the only live region screen readers hear.
5. **Toasts:** one at a time. Each stays 5 seconds, or 10 with Undo, and
   hovering or focusing one keeps it open.
6. **A test-only page.** Nothing real uses the editor until step 3, so the
   browser tests use `/dev/rich-text`.
   - The page exists only when `STEMWISE_DEV_PAGES=1`; the test server sets
     it.
   - It's never available in production. Its save action stores nothing.
   - It can be removed once step 3 uses the editor.

### Step 2: Class settings

7. **A new Settings tab on the class.** There was no class settings page
   yet, so I added one.
   - It holds Gradebook & defaults, plus links to Manage periods and the
     School calendar.
   - Renaming a class stays in the My Classes menu for now (the design's
     "General" section).
8. **Categories.**
   - **A new class starts with none** (§17.5). The empty state asks the
     teacher to set them up and offers the old starting set (Tests 40,
     Quizzes 25, Labs 20, Practice 15) as one button.
   - **"Weight the categories" is on by default.**
   - **The total doesn't have to be 100 to save.** The list saves as the
     teacher types, and the page shows "Total 95%: 5% to go" or "… too
     much".
   - **Limits:**
     - at most 20 categories;
     - names up to 60 characters, unique regardless of case;
     - "Not graded" is reserved;
     - weights 0 to 100, with two decimal places.
9. **Reordering uses ↑ / ↓ buttons, not drag handles.** §9.1 says drag
   with arrow keys. Buttons are the keyboard way the UX principles ask for;
   drag can be added later.
10. **Removing a category.**
    - If it's empty, it goes at once with Undo. Undo adds it back with a
      new id.
    - If it has items, the page asks where they go: another category or
      Not graded. That removal has no Undo.
    - Course defaults that pointed at it follow the same move.
11. **An item's category is stored on `activities`.** One column covers
    assessments, practice and labs, instead of the two columns sketched in
    §15.
12. **Categories don't change grades yet.**
    - The per-period "Graded / Not graded" choice still decides what
      counts.
    - The builder pages (steps 3, 4 and 9) replace that choice. Then
      "graded" will mean "has a category".
    - There's no category picker on today's item pages, because those pages
      are being replaced. A new item gets its category from the course
      defaults. Changing it by hand comes with step 3's Settings tab
      (`set_item_category` is ready).
13. **Course defaults only include settings that exist today.**
    - The calculator, access code, attempts allowed and "after the grade
      locks" join when their steps are built.
    - The built-in values follow the design: scores "Right after they
      submit" (§0 decision 9), the Periodic table for assessments, a
      30-minute time limit, shuffled, Highest, and Score for labs.
14. **Where the defaults apply today.**
    - New items get their category, plus a new assessment's time limit,
      shuffles and which attempt counts, from a database trigger.
    - Today's assign forms start from the per-period defaults: show
      scores, show answers, reference sheets and lab grading.
15. **"Apply these defaults to them too…"** is offered when a kind has
    drafts (items no period has yet). It asks first, then updates their
    category and, for assessments, the time limit, shuffles and which
    attempt counts.
16. **The class header's tabs scroll sideways on a phone.** Five tabs no
    longer fit at 390 px.

## Tests

- **Unit:** `lib/test/rich-text.test.ts`, 6 tests:
  - allowed tags;
  - loose text;
  - 15 attack strings;
  - links and images;
  - Google Docs paste;
  - plain text both ways.
- **DB:** `supabase/tests/gradebook.test.mjs`, 8 tests:
  - a new class's starting state;
  - saving the whole list;
  - the checks;
  - other teachers are refused;
  - defaults are checked, merged and copied to new items;
  - removing a category with moves;
  - an item's category;
  - Apply to drafts.

  `catalog.test.mjs` was updated: 68 tables, 146 RPCs.
- **Browser:**
  - `e2e/24-class-settings.spec.ts`, 6 tests: the starting set and the
    tip; weights, names and order; remove and Undo; course defaults with
    keyboard tabs; a new item copying the defaults and removing a category
    with items; phone width (screenshot 38).
  - `e2e/25-rich-text.spec.ts`, 3 tests: typing, bold, lists, subscript
    and links; pasting HTML with scripts and handlers; a failed save
    retrying, and a toast's Undo.

## Results (all checks, at dcad3d5)

| Check | Result |
|---|---|
| Typecheck, lint, build | pass |
| Unit | 264/264 |
| DB | 255/255 |
| Browser (Chromium + WebKit) | 189 passed |
