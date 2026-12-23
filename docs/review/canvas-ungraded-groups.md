# Canvas import: ungraded groups (Dec 23)

Branch `claude/canvas-ungraded-groups`, on top of 0439591. Finishes the grade
setup import (`canvas-grade-setup.md`).

Canvas teachers keep work out of the grade by putting it in a group worth 0%.
Until now that group made no category, so its hand-ins couldn't be assigned
until the teacher picked one, and its practice and tests lost their place.

- A group worth 0% with work in it now comes over as a 0% category. Its work
  can be assigned and scored, and counts for nothing, as in Canvas.
- The review says so: "Stays out of the class grade while it's worth 0%."
- A class whose own categories aren't weighted starts it as "No category",
  because its points would count there.

## Migration

`20270410120000_mastery_lab_canvas_ungraded_groups.sql` replaces one function.
Put the **database live first**; the code live today works with it.

## Hand test

1. In an empty class, import a Canvas course that has a group worth 0%.
2. Grade setup shows it as a new category at 0%, and the total is still 100%.
3. After the import, assign something from that group, and type a score in
   Grades. The student's class grade doesn't change.

## Checks

Types, lint, unit tests, the database suite and spec 99 in Chromium pass. The
full run on GitHub (with WebKit) and Mac-only come with the release it joins.

**Live Dec 23, 2026** (`1f3adb5`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51407252510) passed
(browser, Chromium and WebKit: 684 passed, 0 failed; database 743; unit 947), and Mac-only
66 passed, 0 failed.
