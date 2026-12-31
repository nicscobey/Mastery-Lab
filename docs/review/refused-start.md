# A refused page is checked in the same way until you're back (`claude/refused-start`)

On `claude/shared-browser-start-2` (07e1f1ff). No database change. Not live. Goes with `shared-browser.md`.

A page checks who is signed in before it saves or starts. Whose page it is, is settled when it opens
(`app/ui/kept-page.tsx`), so everything on it is checked in the same way until the student is back. Leaving the page,
or loading it again, settles it anew. Words typed on a handout stay on the screen meanwhile. It covers quizzes,
practice, labs, practice what you missed (Check answer now says when it's refused), handouts, videos and hand-ins, with
the phone's code.

Also: a teacher or an observer who opens a student's own link to a lab or lesson reads "This link is a student's own,
so this lab opens only for them", with a button to the lab's page, or to Home for an observer.

## For later work

- A student's page that sends with `me` goes inside `KeptPage`. Nothing it sends needs wrapping.
- The quiz page and the labs use `useWhosePage` instead. Never a React key on the quiz page: it would start over in the
  middle of a quiz.

## Hand test

1. As a made-up student, open a lab from its page and copy the address.
2. As a teacher, open that address. It says the link is a student's own, and the button opens the lab's page.
3. As a student: start a quiz and practice, type on a handout, and hand in a photo. Each works as usual.

## Small fixes from the checks of Dec 30

- **Results of a quiz or test whose questions a teacher grades, all of them:** By question and By skill said "Nobody has
  submitted yet" for good. Once someone has submitted, they say there are no numbers because a teacher grades every
  question, and that each student's points are on their paper.
- **Another attempt a teacher gave one student** counts as work to do on the class page too, by Home's rule: the unit no
  longer says "All done", and it's in Up next once it's open. Before that, its row says when attempt 2 opens.
- **A quiz or test handed in** says "closes" with its date until that date has passed, then "closed".

To see them: give a made-up class a quiz with only a typed question and hand one in, then open its results. Give a
student another attempt at a quiz, and open the class as that student.

## Checked (Dec 30)

- A test for each of these: quizzes with practice, a lab from an old bookmark, practice what you missed, "I've watched
  it" with Hand in, the phone's code on a hand-in, handouts, a page left and opened again by its link, and a student's own
  link to a lab. All pass in Chromium; the tests of `82-shared-start` and `85-shared-browser` pass in WebKit too, 22 of 22.
- The tests for the small fixes pass in Chromium.
- Nearby, Chromium, on a fresh test database: 298 passed (student pages, student view, moving around, quizzes, practice,
  videos, hand-ins, handouts, lessons). One density lab test needs 8 minutes in the cloud, over its limit of 6; it passes
  with more. The 9 density lab tests after it weren't run.
- "A video's place" now waits for the save; 10 of 10.
- Unit tests 1,562 pass; 1 safe-fetch test can't finish in the cloud.
- Not run: the full suite, the Mac-only tests of the 3D labs, and the small fixes in WebKit.
