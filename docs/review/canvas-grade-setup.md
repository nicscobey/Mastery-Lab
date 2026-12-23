# Canvas import: grade setup and hand-ins (Dec 23)

Branch `claude/canvas-grade-setup`, on top of `claude/student-ready`. Design:
`docs/canvas-grade-setup-design.md`.

- Assignment groups, weights, drop-lowest and the late policy come over.
- Graded assignments become hand-ins with their points, in their category.
- Canvas due dates fill in Due when you assign.
- The review has a new Grade setup card. It's ready as it is; anything can be changed.

## Migration

`20270405120000_mastery_lab_canvas_grade_setup.sql`. Put the **database live
first**: the new code needs its columns, and the old code works with it. It comes
after student-ready's migrations.

## Decisions to look at

1. **Work graded on paper or in class becomes a hand-in too**, so it has a place in
   Grades. One checkbox in the review turns that off.
2. **A class that already has categories or late rules keeps them.**
3. **Groups worth 0% make no category.**
4. **Due dates already past are left blank**, not guessed.
5. **An assessment's points stay the total of its questions.** The report lists
   those that were worth something else in Canvas.

## Checks

Run on this branch, in the cloud:

- Types and lint: clean. Database suite: 734 pass.
- Unit tests: 932 pass. One more, `lib/test/safe-fetch.test.ts` ("too big, not
  found, and no answer"), is cancelled here. This branch doesn't touch that
  file or what it tests; check it on GitHub.
- Browser tests, Chromium, the 14 spec files for the pages this touches: 114 pass.
- **Not run:** WebKit, the full browser suite, the Mac-only specs. Those come
  before any deploy.

## Hand test

1. In an empty class, open Import from Canvas and choose a course file.
2. Grade setup lists your Canvas groups with the right weights, and "Total 100% ✓".
3. The late rules read the way you set them in Canvas.
4. Change a weight: the total changes. Put it back.
5. Open a unit. An assignment says Hand-in; change one to Resource. Click Import.
6. The report lists the grade categories and hand-ins. Click Change it in Class
   settings: the categories, weights and late rules are there.
7. Open a hand-in. Its instructions, points and category are filled in.
8. In Grades, a paper assignment has its column once it's assigned. Type a score.
