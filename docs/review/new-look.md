# The new look (Nic, Dec 22)

Branch `claude/project-thread-gg6uio`, built on the gradebook
(`claude/project-thread-g6ai23`) and the Units view
(`claude/project-thread-8dsdh4`). Goes live on its own, after those two.
Rules for later screens: `docs/ux-principles.md` §11.

**Appearance only.** Same features, words, links, scores and saving. What
works differently, all chosen with the design:

- "Are you sure?" boxes are the site's own, not the browser's. The browser's
  own "Leave without saving?" box stays: a website can't replace it.
- Phones and tablets have a menu button instead of a row of links; a phone
  held sideways gets one slim bar.
- Practice and assessments have no menu at the side.

## Migrations

None. The code can go live by itself; the dry run should list nothing.

## Decisions to look at

1. **Each period's averages are in its navy bar, above its students**, as in
   the picture. They used to be a row under them. "All periods" is still last.
2. **Status words are never color alone:** Late, Missing and Proficient keep
   their words, and right and wrong answers have a word and a mark.
3. **Colors a teacher picks** (text color, highlight, class colors) are
   unchanged. **Printing** is black on white, with nothing
   pinned over a row, and the **3D labs** keep
   their scenes; only their buttons, pop-ups and menus changed.
4. **Every build now starts from scratch.** While testing, a build reused a
   saved, older copy of the site's colors, so pages came out unstyled. The
   live site saves the same kind of copy between deploys, so `next.config.ts`
   turns it off. A deploy may take a little longer.
5. **On a tablet or small laptop**, a unit's rows show the picture for the
   kind of work without the word beside it, so names aren't squeezed. The
   word is still read out, and shows when you point at the picture.

## Checks

- **Real pages looked at** at 1440, 1024 and 390 wide, and on a phone held
  sideways: 19 teacher pages, 7 student pages, sign-in, the family page
  before a student is linked, a practice question right through to a wrong
  answer, a quiz up to Submit, the + New menu, a class of 62, and a printed
  Grades page.
- **`e2e/88-look.spec.ts`** measures those pages on every run: words stand
  out (4.5 to 1, or 3 to 1 when large), none smaller than 13 px, and nothing
  slides sideways. It also checks that Cancel and Escape change nothing.
- **Not looked at by eye:** the grader, an archived item and an empty class.
  The grader has its own browser tests.
- **The labs:** the bench and the notebook match their saved pictures from
  before the look. The start card has new saved pictures: it is a little wider
  and shorter, because the page around it changed. Its gray words had come
  out too dark on navy, which the pictures caught; they're back as they were.
- **GitHub, all lanes:** every job green on the commit before the start card
  fix (https://github.com/nicscobey/Mastery-Lab/actions/runs/51191166110).
- **Mac-only tests:** the first run failed on the start card pictures and on
  lab speed. Speed was measured again on a quieter Mac, on the same branch:
  titration 41 and density 45 frames a second (30 needed).
- **Both run again on the final commit** before the deploy; it goes live only
  if both are green.
- **Database:** no migrations.

## Hand test: the new look, the gradebook and the Units view together

On the live site, once Vercel shows Ready.

1. Open **Home**, a class, **Units** and **Grades** on your computer. Can you
   tell the page's top, the panels and the rows apart at a glance?
2. In **Units**, open a unit, then **+ Add**, then a **⋯** menu. Is it clear
   which unit, day and item you're in?
3. In a unit's **⋯** menu choose **Delete unit**, then **Cancel**. The box is
   the site's own, and nothing changes.
4. In **Grades**, scroll down and right. The names, the top row and each
   period's name stay put.
5. In **Grades**, click **Status** and check Missing and Late. Is it clear
   what's on, and how to turn it off? Switch one column to **Points**, then
   turn **Group by period** off and on.
6. In **Class settings → Units**, choose what students see, and turn on **Let
   students switch views**. As a student, the switch appears. Put it back.
7. As a student, practice three cards. Are the question, your answer and the
   right answer easy to read? Is Salty the right size?
8. As a student, open an assessment. Can you find the time left and **Submit**?
9. On your phone, upright and then sideways, look at Units, Grades and a
   practice question. Nothing should be cut off.
10. Print a test. It's black on white.
