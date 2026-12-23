# hand-in-scan-2: white walls, the blur check, and cropped phone photos

Branch `hand-in-scan-2`, from `main` at `2b143b4` (the grading steps). Fixes what
Nic's hand test found on Dec 22, 2026. **No migration.** Not deployed.

## 1. The computer's camera missed a page in front of white walls

**Cause:** it looked for an area brighter than what's around it. White paper
in front of a white wall is often the same shade or a little darker, so it
blended in. On 216 drawn pictures of a page held up in front of a white wall,
it found 28.

**Now:** when it finds nothing that way, it looks for the page's four straight
edges, however faint, and whichever side is brighter
(`lib/hand-in/page-edges.ts`). What's inside must be one even, nearly
colorless shade with writing on it. On the same 216 pictures it finds 206, and
on 256 pictures of a person with no page it finds none, as before.

## 2. A blurry phone photo got no warning

**Cause:** the check measured the whole photo, and added up how strong every
edge in it was. So:

- anything in focus around the page (a keyboard, a desk) hid a blurry page:
  a very blurry page on a sharp keyboard scored 3,187, and 100 passes;
- a page full of writing passed even when badly shaken (302), because it has
  more edges, while a sharp page of faint pencil scored 559.

We don't have Nic's blurry photo, so this is the likely cause and not a
certain one. **Ruled out:** a browser hiding the photo's real pixels. The
iPhone simulator (iOS 26.1, Safari) gave the same numbers as the Mac. Chrome
on a real iPhone wasn't tested.

**Now:** it measures the page alone, and how quickly each pen stroke goes
from paper to ink, so how much is written and how dark it is don't matter. It
measures in four directions and the worst counts, since a shaken photo is
blurred only one way (`lib/hand-in/sharpness.ts`). On 72 drawn photos (four
kinds of page, two desks, nine amounts of blur or shake):

| | Before | Now |
|---|---:|---:|
| Sharp | 559 to 8,561 | 386 to 404 |
| Slightly soft, still readable | 216 to 5,001 | 104 to 178 |
| Blurry or shaken | 21 to 3,880 | 22 to 63 |

Under 100 is refused at Normal, under 30 at Relaxed.

## 3. Phone photos weren't cropped

They were never meant to be: the last batch cropped only the computer's
camera. **Now** a photo from the phone, "Take photo" or "Choose files" is cut
to the page and straightened. It stays whole when cutting could lose work:
the page runs off the photo, there's writing on paper outside the part that
was found (a box drawn on the page, a second page), or no page is found.

## Decisions

1. **"Crop photos to the page"** is a checkbox, on to start with, on the
   phone and the computer: "Did it cut something off? Turn this off and add
   the photo again." The phone says "cropped to the page" when it did.
2. **The camera needs some writing on the page** to find it by its edges: at
   least a few lines, spread down the page. A blank white panel on a wall
   mustn't be taken by itself. "Take the whole picture anyway" still works.
3. **Saved pages aren't measured again.** The new number is on the same
   scale, so a draft page saved before this keeps its result. Nothing already
   handed in changes.
4. Pages in a PDF still aren't checked or cropped.

## Known limits

- The page, the wall and a white shirt all the same white: sometimes missed.
- A page beside a white door of the same shade: the crop can take in part of
  the door. Nothing on the page is lost.
- A striped shirt in front of a door or tiles, on a grainy camera, was
  sometimes taken for a page.
- All of this was tuned on drawn pictures. No real camera or paper was used,
  so the hand test below is the real check.

## Checks

Live since Dec 22, 2026, from commit `71281e2`. All on that commit:

- [GitHub run 51223162760](https://github.com/nicscobey/Mastery-Lab/actions/runs/51223162760):
  typecheck, lint and build; 869 unit tests; 677 database tests; "Full suite
  (cloud, without the Mac-only tests): 572 passed, 0 failed, 0 flaky,
  19 skipped, 0 didn't run."
- On the Mac: "Mac-only tests: 63 passed, 0 failed, 0 flaky, 0 skipped,
  0 didn't run" (the 3D labs, and specs 52, 53 and 56 in WebKit).

Earlier runs found two bugs, both fixed, each with a unit test: close rows of
dark blue writing hid the page's edges, and a blue poster with white print
was taken for a page.

## Can the database go first?

There's no migration. Deploy is code only.

## Hand test

1. On a laptop with a white wall behind you, open a hand-in and choose **Use
   this computer's camera**. Sit there for 10 seconds with no page. **See:**
   "Looking for a page…" and no pictures.
2. Hold up a page of handwriting, all four corners showing. **See:** a green
   outline on the page, then one picture, cropped to it.
3. Hold up a page with just a few lines on it. Is it found? If not, move it
   so part of it is in front of your shirt.
4. Choose **Use your phone** and take a sharp photo of a page on a desk.
   **See:** "On your computer · cropped to the page". Is the whole page there?
5. Take one while moving the phone. **See:** "Too blurry to read. Take it
   again.", and it stays on the phone.
6. Take several sharp photos: pencil, pen, a printed sheet. **See:** none is
   called blurry. (This matters most: a wrong warning blocks a student.)
7. Turn off **Crop photos to the page** and take one more. **See:** the whole
   photo.
8. Hand in and read the PDF. Is every page straight, whole and readable?
