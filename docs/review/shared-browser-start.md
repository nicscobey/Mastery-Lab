# Start, in a shared browser (in `claude/shared-browser-start-2`)

No database change. Live since Dec 30, 2026 (`07e1f1ff`).

Two students use one computer. The first one's page is still open in a tab when
the second one signs in in another. **Start** on the first page then began the
second student's quiz: their timed attempt was running, the page showed no name,
and the first student's answers were saved in it. It was older than the last
releases, and is fixed since this one. The same happened with:

- **A lesson:** Start, Pick up where you left off, Try six new questions.
- **Practice:** Start practice and Practice again.
- **Practice what you missed:** the next question was dealt to whoever was signed in.
- **Every lab a student can be given:** the titration lab, The unlabeled jar and all the
  dissections. The way in from the lab's page, Resume on Home, and Start in the lab itself.
  Labs that aren't given to students yet and save (density) go through the same check.

Saving afterwards was already refused for another student's attempt. Starting wasn't,
because a start names the work, not the attempt.

## How

As in `shared-browser.md`: the page says whose it is, the server compares that with who is
really signed in, and nothing starts if it's someone else. The page says so
(`app/ui/someone-else.tsx`) and what to do.

A lesson or lab opens at its own address, which is drawn for whoever is signed in by then.
So a student's links to it now carry whose page they were on (`&for=`, the student's
account id; it's the same id teachers' addresses already use, and opens nothing).

"Hand in again" on a receipt was refused already, but only said someone else is signed in.
It now shows the same box, with what to do.

## Decisions

- An address without `&for=` (an old bookmark) opens as before, for whoever is signed in.
- Opening another student's copied address shows the message, with "Open my own lesson".
- A lab that's refused doesn't open unsaved, as it does when the server can't be reached:
  the work would look saved and wouldn't be.
- In a page opened before this goes live, Start may ask for a reload once.

## Hand test

With two made-up students in one period, and a quiz neither has started:

1. As the first, open the quiz's page. Don't press Start.
2. In a second tab, sign out and sign in as the second student.
3. Back in the first tab, press Start. A yellow box says someone else is signed in now,
   so this quiz didn't start.
4. Press Open my own quiz: it's the second student's page, not started.
5. Do the same with a lesson and a lab: press Start or Enter the lab in the first tab.
   The box shows instead.

## Checked (Dec 30)

- `82-shared-start`, ten tests (two for quizzes, two for lessons, practice, practice what you missed, three labs, and the
  way to their own lab), and "Hand in again" added to `85-shared-browser`: 15 of 15 in Chromium and WebKit.
  With the check switched off, all 11 that cover this fail.
- Nearby, Chromium, on a fresh test database: quizzes and tests, practice, lessons, the unlabeled jar, the
  first-version labs, hand-ins, the student pages, News and every 83- and 85- file, 380 of 380 with the new ones.
- Not run: the full suite, and the Mac-only tests of the 3D labs (36, 38, 39).
