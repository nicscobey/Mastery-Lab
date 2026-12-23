# Gradebook column widths and item menus (Nic, Dec 22)

Branch `claude/project-thread-g6ai23`, from `main` (`80db254`, the new look).
**Live Dec 22, 2026** (`8d314a4`), with Units dragging and the look's size fixes.

On **Grades**, a teacher can drag the right edge of any heading to make its
column wider or narrower. The others keep their width. **Reset column widths**,
under the table, puts them back.

Headings no longer show a due date, and the Percent/Points switch is now one
choice in a menu on each heading: due dates by period, sorting, messaging
students, grading, sharing scores, and percent or points. The design is in
`docs/class-grade-design.md`, "An item's menu". Nic said "looks good" to its
mockup.

## Migrations

None. No score, grade or attempt is touched, so the code can go live on its own.

## Decisions to look at

1. **Widths are kept on this computer**, for each class, like the practice
   question size: the right width depends on the screen. They aren't shared with
   your other computers.
2. **Phones keep their own widths**, with nothing to drag: the names and one or
   two scores already fill the screen.
3. **Limits:** a column stops at the narrowest that fits a word like "Missing".
   The names and the class grade, which stay in view, can't cover the scores.
4. **By keyboard:** Tab to a heading's edge, then the left and right arrow keys.
5. **A new item** gets an automatic width until you change it.
6. A copied class starts with automatic widths.
7. **Share scores opens the page that shares them**, instead of sharing from the
   menu: that page asks first, one period at a time, and warns when students are
   still working.
8. **Sorting is in the address, not saved:** opening Grades fresh starts by name.
   Grouped by period, it sorts inside each period.
9. **"Scored below" leaves out missing work**, which has its own choice.
10. **Not in the menu yet:** Fill in empty scores, Curve scores and Hide scores.
    They come next, and Nic sees how each works first.

## Checks

- **On GitHub, for every push:** typecheck, lint, unit tests, build, the
  database suite and the browser suite. Results:
  https://github.com/nicscobey/mastery-lab/actions?query=branch%3Aclaude%2Fproject-thread-g6ai23
- **New tests:** the limits and what's remembered (unit), and dragging, arrow
  keys, scrolling, reload, reset and phone width (`e2e/09-grades-widths.both.spec.ts`, in Chrome and
  Safari's engine); sorting, who gets a message, the menu by mouse, keyboard and
  phone (unit, and `e2e/09-grades-menu.both.spec.ts`).
- **Before a deploy:** merge `main` again (letter grades also changes Grades),
  then the Mac-only tests.

## Hand test

1. Open **Grades**. Is it clear that a heading's edge can be dragged?
2. Drag a column wider, then narrower. Does it follow the pointer?
3. Drag **Student** wider and scroll right. Names and class grades stay in view.
4. Reload. The widths are still there.
5. Click **Reset column widths** under the table.
6. Open the menu on an assignment's heading. Are the due dates easy to read?
7. Sort by **Missing first**. Is it clear what the table is sorted by, and how to
   go back?
8. Choose **Message students who…**. Does it pick the students you'd expect?
9. On an assessment, choose **Share scores**. Is it clear what to press next?
