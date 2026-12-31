# Videos and hand-ins in a shared browser (in `claude/shared-browser-start-2`)

No database change. Live since Dec 30, 2026 (`07e1f1ff`).

Two students use one computer. The first one's page is still open in a tab when
the second one signs in in another. What the first page sent then counted for
the second student. For handouts, see `early-ticks.md`. The other places that had it:

- **Videos:** the place saves by itself, and an answer that couldn't be sent is
  sent again until it arrives. Both went to whoever was signed in, and an
  answer used up one of their tries.
- **"I've watched it"** on a Google Drive video.
- **Hand in** pressed on the first student's page handed in the second one's draft.
  "Hand in again" on the receipt is covered too.
- **Phone photos:** the first student's page picked up the second one's photos, and
  closing its phone panel stopped the second one's code.

## How

The page says whose it is with each of these. The server compares that with who is
really signed in (`lib/whose-page.ts`) and refuses if it's someone else. The page's
word is only ever compared: nothing is saved for the student it names unless
they're the one signed in. The page then says so (`app/ui/someone-else.tsx`, now the
handout's message too), and a video keeps what was watched for **Try again**.

## Decisions

- A video answer that's refused isn't sent by itself after Try again: the student
  presses Check again. Their choice is still there.
- A video's place and phone photos accept a page opened before this went live, until it's reloaded.
- Saving in a quiz, practice, a lab or a lesson, answer photos and adding pages to a
  hand-in needed nothing: the database already refuses another student's. (Corrected
  Dec 30: **starting** a quiz, practice, a lab or a lesson did need it. See
  `shared-browser-start.md`.)

## Hand test

With two made-up students in one period:

1. As the first, open a video and press Start watching. "Your place is saved" shows.
2. In a second tab, sign out and sign in as the second student.
3. Back in the first tab, play and pause. A yellow box says someone else is signed
   in now and nothing on this page is being saved.
4. In the second tab, open the same video: it starts at the beginning.
5. In the first tab, press Open my own page: it's the second student's now.

## Checked (Dec 30)

- `85-shared-browser`, five tests, one for each: 5 of 5 in Chromium and WebKit. With
  the check switched off all five fail, and the test database showed the second
  student had been given all five.
- Nearby, Chromium, on a fresh test database: videos (44, 45, 46, 62), hand-ins (52, 53, 56, 80), quizzes (15 to 17),
  file and paper answers (82) and made notes, 147 of 147 with the new ones.
- Not run: these older files in WebKit, the full suite, the Mac-only tests.
