# White page tops, tabs and steps (Dec 23, 2026)

Branch `claude/white-top-and-tabs`, on top of the navy unit bars and tables
(`e30cb6e`). **No migrations of its own.** The same branch also carries typing
grades in the gradebook (`gradebook-typing.md`), which has one migration, database
first, so both are tested and can go live together. Nic picked 65A: "make sure any page that has
steps uses the same view as the editor here, but those without discrete steps
just show tabs."

## What's built

- **The top of every page is white,** with a gray line under it. Navy stays in
  the menu, unit bars, table key rows and main buttons.
- **Tabs have an outline.** Closed ones are gray; the open one is white with a
  green line on top and joins the page. A student's tabs and a parent's share
  a phone's width, so all of them show.
- **Steps have circles:** in the video, hand-in, assessment and practice
  editors, and the Canvas import. A check mark is done, a number is not done,
  "!" needs attention, and navy is the open one. Screen readers hear it too.
- **A parent's page for each student has three tabs:** Coming up, Last week
  and Skills. Same facts as before, still nothing to change.
- **Small tabs** in Course defaults and Add questions match.
- **Link underlines look the same everywhere.** Nic saw "1 to grade" drawn two
  ways on Units: the browser left a gap around the "g" in some rows only,
  depending on where the row landed on the screen. Every link now has one solid
  line, 4 pixels below the letters.

## Decisions

1. Practice and assessments keep their navy bar, because they have no menu.
2. Three steps on a phone go one under another, as drawn for the import. In
   the assessment and practice editors they stay in view while the page
   scrolls, which takes about a fifth of an upright phone's screen.
3. Between a phone and a computer (tablets, small windows), the circle and
   name are a little smaller, so "Video & questions" isn't cut off.
4. The import's status lines also cover the moments not drawn: "Choose the
   file from Canvas", "Reading your file", "Bringing it in" and "Finished".
5. A parent's "← Family" link stays, above the student's name.
6. The larger "See everything for ..." button isn't built. Nic hasn't been
   asked about it.
7. Details under a page's name keep the site's darker gray, a little darker
   than drawn, because Nic asked for darker small words.

## Checks

On `ee79285`: [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51309004017) passed (browser 641 passed, 0 failed),
and Mac-only 63 passed, 0 failed.

**Live Dec 23, 2026**, as one release (`7aad94e`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51354014374) passed
(browser 672 passed, 0 failed; database 734; unit 938), and Mac-only 66 passed, 0 failed.

## Hand test

1. Open a class. Is it clear these are tabs, and which one is open?
2. Open a video or an assessment. Can you tell which steps are done?
3. Scroll down in it. The name and steps stay at the top, and nothing shows
   through.
4. Open the same page on your phone. Do the three stacked steps take too much
   room?
5. In a class, open Import a Canvas course. The steps show where you are.
6. As a parent, open a student. Try all three tabs on a phone.
