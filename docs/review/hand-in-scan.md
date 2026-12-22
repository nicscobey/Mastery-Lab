# hand-in-scan: the QR code error, and the computer camera waits for a page

Branch `hand-in-scan`, from `main` at `90e5971`. Fixes the two problems from
Nic's hand test on the live site on Dec 21, 2026. **No migration.** Nothing
stored is changed or read differently. Not pushed or deployed.

## 1. The QR code: "Couldn't check this code"

**Cause:** a setting on the live site was wrong, so the check a phone makes
was refused. It wasn't the phone or its Wi-Fi: a made-up code gave the same
message from a computer. Nic corrected the setting on Dec 21, and a made-up
code now says "This code has stopped working", as it should.

**In the code:**

- **A guard:** `next.config.ts` stops a build whose public Supabase key is
  the wrong kind, and says what to do (`lib/supabase/public-key.ts`).
- The phone's message no longer blames the phone's connection, and says to
  use the computer's camera or choose files if it keeps happening. The reason
  goes to the server's log (never the code).

## 2. The computer's camera took pictures of a face

**Cause:** it only checked that the picture was sharp. It never looked for a
page, though the design's outline suggested it did.

**Now:**

- It looks for a sheet of paper about four times a second: bright, nearly
  colorless, four straight sides, all four corners in view, brighter than
  what's around it (`lib/hand-in/page-finder.ts`). It runs on the computer;
  no picture is sent anywhere for this, and there's no new package.
- The page it found is outlined: amber while it's too blurry or dark, green
  when it's good. The status line says what to do: "Looking for a page. Hold
  up one sheet so all four corners show.", "Hold the page closer to the
  camera.", "Page found. Hold still."
- It takes a picture by itself only of a page that's sharp and has been still
  for a second, and **once per page**. Then: "Got it. For another page, take
  this one away and hold up the next."
- The picture is cropped to the page and straightened if it was held at an
  angle.
- Sharpness and brightness are measured on the page, not the room.
- It asks the camera to keep focusing, on cameras that can. Many laptop
  cameras have a fixed focus; there, only distance and light help.
- The preview shows the camera's whole picture. It used to hide the sides of
  a wide one.

## Decisions

1. **The button still works with no page found,** as "Take the whole picture
   anyway", uncropped. White paper on a white desk can't always be found, and
   a student must not be stuck. It never happens by itself.
2. **Phone photos and chosen files aren't cropped.** You asked about the
   computer's camera; a phone photo is already framed by the student.
3. With the photo check Off, it still needs a page, but not a sharp one.

## Checks

- Lint (whole repo) and typecheck: clean.
- Unit tests: 777 passed, 0 failed.
- Database suite: 605 passed, 0 failed.
- The guard: a build with the wrong kind of key stops with the plain message.
- Hand-in browser specs (52 and 53, Chromium and WebKit): 23 passed. The
  first run failed test 2 of spec 53 in both: white paper blended into a
  white shirt behind it. The page finder was fixed (not the test), with unit
  tests added.
- Live site (Dec 21): a made-up QR code says "This code has stopped working".
- The normal build and the full browser suite run on the release branch,
  `release-dec21c`, together with three other branches. Results:
  `docs/review/release-dec21c.md`.

**Not tested:** a real camera with a real person and paper. The tests use
drawn scenes (four skin tones, light and dark shirts, a poster, a window, a
white wall, paper at angles, fingers over the edges, warm and dim light). The
hand test is the real check.

## Can the database go first?

There's no migration. Deploy is code only.

## Hand test

After the deploy, on the live site:

1. On a laptop, open a hand-in and choose **Use this computer's camera**. Sit
   there with no page for 10 seconds. **See:** "Looking for a page…", no
   outline, and no pictures.
2. Hold up a page of handwriting with all four corners showing. **See:** an
   outline that follows the page and turns green, then one picture. Is it
   cropped to just the page, with nothing cut off?
3. Keep holding it for 10 seconds. **See:** no second picture.
4. Take it away and hold up another page. **See:** one more picture.
5. Hold a page at a slant, then far away. **See:** the slanted one comes out
   straight; the far one says to come closer.
6. Try it in front of a white wall, and with a white shirt. Does it still
   find the page?
7. Choose **Use your phone** and scan the QR code. **See:** "Taking photos
   for…". Take a photo. **See:** it shows up on the laptop in a few seconds.
