# A quiz keeps saving when the connection drops (Dec 26, 2026)

**Live since Dec 26, 2026** (`586927c1`).

Branch `claude/quiz-saving`, on top of `claude/live-site-fixes`. No migration, no
scoring change.

## What was wrong

- **A quiz stopped saving for good.** One short Wi-Fi drop (1.5 seconds) as a student
  picked an answer, and that answer and every one after it stayed on "Saving…". Submit
  stayed on "Submitting…". A reload showed 0 answered, with no warning. A server that
  failed or timed out did the same.
- **Submit could hang** when the connection dropped as it was pressed, even with
  everything saved. That also switched off the automatic submit at 0:00.
- **Submit could leave an answer out:** with one still failing to save, it stopped trying
  and handed in without it (found by reading the code).
- **Practice** was replaced by "This page didn't load" when the connection dropped on
  Check answer, and **Hand in** had the same gap.

## What it does now

- Every answer is tried again, about every 2 seconds, until it's saved: after a lost
  connection, a server error, or a server that never replies (given up on after 20
  seconds). After 10 seconds the red "haven't saved yet" line shows, as before.
- **Submit waits for the answers.** If they can't get through, nothing is handed in and it
  says: "Not submitted yet: your last answers haven't saved. Check your connection. We'll
  keep trying to save them; when it says Saved, submit again."
- If the server refuses one answer (it can't be read, for example), Submit says why. A
  second Submit hands in without it, so nobody gets stuck.
- When the time runs out, it keeps trying until the server answers. The deadline is still
  the server's, with its 10 seconds of grace.
- Closing the page sends any answer still waiting one last time.
- Practice and Hand in keep the page, say "Couldn't reach STEMwise. Check your connection,
  then try again.", and the same button works again. If only the reply was lost, practice
  counts the answer once and goes on.

## The others, checked

- **Lessons and labs** already tried again after a lost connection. One gap: a server that
  never replied held up every save after it. They now give up after 20 seconds and retry.
- **Videos, photo uploads and missed-question practice** already catch it and say so.
- **Teachers' pages:** many buttons have the same gap. That goes in the second batch.

## How

Answers and Submit go to a small address of their own (`app/api/test-sitting`, sent by
`lib/test-sitting-send.ts`) instead of Server Actions. Those run one at a time and can't be
given up on, so one that never came back would block everything after it. The checks and the
database functions are the same ones. 20 seconds is longer than the database works on any
request (8), so a save given up on can't land on top of a newer one.

## Checks

In the cloud, in Chromium:

- Types and lint clean; unit tests pass, with a new one for "lost, failed, signed out or
  never answered".
- New browser tests, `e2e/85-lost-connection.spec.ts`: a drop while answering, a server
  that fails and then one that never answers, Submit with an unsaved answer, a drop on
  Submit, a drop in practice, and a practice answer whose reply was lost. Hand in has one
  in `52-photo-hand-in`.
- The four in `85-lost-connection` and the Hand in one fail on the code from before this
  branch.
- Every other quiz, practice and hand-in test file (24): all pass. Lessons too.

Still to run: GitHub's full checks (Safari's engine too) and `--mac-only` on the Mac (the
labs' saving changed by one line).

## Hand test

1. Start a quiz as a made-up student. Turn Wi-Fi off, pick an answer, wait for the red
   line, turn Wi-Fi on. It says "Saved" within a few seconds. Reload: the answer is there.
2. Turn Wi-Fi off, change an answer, press **Submit**, then **Submit now**. It says it isn't
   submitted yet. Is the message clear for a student?
3. In practice, turn Wi-Fi off and press **Check answer**. The question and your choice stay.
