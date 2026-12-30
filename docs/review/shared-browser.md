# A page checks who is signed in before it saves (`claude/shared-browser-start-2`)

No database change. Live since Dec 30, 2026 (`07e1f1ff`).

A page checks who is signed in before it saves or starts. The page says whose it is (`me`), and the server compares
that with who is signed in (`lib/whose-page.ts`). `me` is only compared, never used to save. When the check refuses,
the page says so and what to do (`app/ui/someone-else.tsx`).

This part covers saving: handouts, videos, hand-ins and phone photos. Starting: `shared-browser-start.md`.

## Decisions

- A video answer the check refuses isn't sent by itself after Try again: the student presses Check again. Their
  choice is still there.
- A video's place and phone photos accept a page opened before this goes live, until it's reloaded.

## Hand test

As a made-up student: watch part of a video, type on a handout, and hand in a photo. Each saves as usual.

## Checked (Dec 30)

- `85-shared-browser` and `97-made-notes` 6d to 6f, in Chromium and WebKit.
- Nearby, Chromium, on a fresh test database: videos (44, 45, 46, 62), hand-ins (52, 53, 56, 80), quizzes (15 to 17),
  file and paper answers (82) and made notes, 147 of 147 with the new ones.
- Not run: these older files in WebKit, the full suite, the Mac-only tests.
