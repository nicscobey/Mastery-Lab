# Fill in empty scores leaves typed scores alone (`claude/fill-keeps-typed`)

On `claude/typed-paper-scores` (d01e8ae6). Not live.

In Grades, a score typed on work that's missing or not started was replaced by **Fill in empty scores**: a typed 70%
became 0%. The preview listed it, and Undo brought it back, but as a filled-in score. Now a score the teacher typed, a
zero too, isn't empty: it isn't in the preview, and the pop-up says "So are scores you typed" with what's left alone.

**Database:** `20271214235945_mastery_lab_fill_keeps_typed.sql` (December 14, 2027, 23:59:45), before the app. It changes one
function, `set_score_changes`, to leave typed scores as they are. So a score typed right after a fill stays when that
fill's Undo is pressed, and one typed in another window while the pop-up is open stays too. No stored score changes.

**Many schools** must start from this text of `set_score_changes`.

## To know

- Scores typed on empty work before release 12 aren't marked as typed, because nothing told them apart then. Fill in
  empty scores can still replace those. The preview lists them.
- To change a typed score, type over it or press Delete. After Delete it's empty again, and a fill includes it.

## Hand test

1. In Grades, find an item two students are missing. Type 70% for one.
2. In the item's menu, choose **Fill in empty scores…**. Only the other student is listed. Press Apply.
3. Press Undo in the message. The typed 70% is still there.

## Checked (cloud)

- On the live app's code (07e1f1ff), a typed 70% on missing work became 0%, and Undo brought it back as filled in.
- The new browser test in `09-grades-typing` passes in Chromium and WebKit, with the rest of that file and
  `09-grades-scores`; `89-how-submitted` in Chromium.
- All the database tests, with new ones for a fill, its Undo and a score typed after the fill.
- Release 12's app on the updated database: the same two Grades files pass in Chromium.
- Not run: the full browser suite, GitHub's checks, Mac-only.
