# A page checks who is signed in before it starts (`claude/shared-browser-start-2`)

No database change. Live since Dec 30, 2026 (`07e1f1ff`). Goes with `shared-browser.md`, which has how the check works.

A page checks who is signed in before it starts a quiz, a lesson, practice or a lab. A student's links to a lesson or
lab carry whose page they were on (`&for=`, the student's account id, which opens nothing by itself).

"Hand in again" on a receipt shows the same message as the rest when the check refuses.

## Decisions

- An address without `&for=` (an old bookmark) opens as before.
- A lab the check refuses doesn't open unsaved, as it does when the server can't be reached: the work would look
  saved and wouldn't be.
- In a page opened before this goes live, Start may ask for a reload once.

## Hand test

As a made-up student: start a quiz, a lesson, practice and a lab, leave each, and go on with it from Home. Each opens
as usual.

## Checked (Dec 30)

- `85-shared-start` and `85-shared-browser`: 15 of 15 in Chromium and WebKit.
- Nearby, Chromium, on a fresh test database: quizzes and tests, practice, lessons, the unlabeled jar, the
  first-version labs, hand-ins, the student pages, News and every 83- and 85- file, 380 of 380 with the new ones.
- Not run: the full suite, and the Mac-only tests of the 3D labs (36, 38, 39).
