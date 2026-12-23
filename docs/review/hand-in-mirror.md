# The computer camera is a mirror

Branch `hand-in-mirror`, from `main` (last merged at `9898dee`). Nic asked for it on Dec 22,
2026, to make holding up a page easier. No migration; code only.

## What changed

The live picture from the computer's camera is turned over, like a mirror, and
the page's outline with it. The picture that's taken and handed in is not
turned over, so the writing reads the right way.

## Decisions

1. **A line under the picture** says writing looks backwards there and will be
   the right way round in the hand-in, so nobody worries about it.
2. **A tablet's back camera isn't mirrored**, when the browser says that's the
   camera in use.
3. **A document camera is mirrored too**: the browser can't tell it from a
   webcam. The picture handed in is still the right way round.

## Checks

The full checks are running on GitHub; results go here when they finish.
The first run had one failure, in a Grades test this branch doesn't touch
(spec 09, points or percent): it left Settings before the save was done. The
test now waits for the save. Spec 53 checks that the screen is a mirror and that the kept picture isn't.

## Hand test

1. Open a hand-in and choose **Use this computer's camera**. Move a page to
   your left. **See:** it moves the way it would in a mirror, and the green
   outline stays on it.
2. Let it take the picture. **See:** the writing in the saved page reads the
   right way round.
