# Phone photos: a shake that pauses is blurry too

Branch `hand-in-blur`, from release 14 (`2a961236`). From Nic's hand test on
Dec 24, 2026: a phone photo taken while moving wasn't called blurry. No
migration; code only.

## Cause (likely, not proven: we don't have the photo)

The blur check looks at how steeply pen strokes go from paper to ink. It had
only been tested with smooth, even shakes. When a hand pauses partway, part of
the picture is sharp and the rest is a smear beside it, so the strokes still
look steep. In drawn tests those photos passed, however long the smear was.

## What changed

Photos also get a second look: a sharp page is clean paper just past the
strokes, and a shaken one has a smear or a second copy there. The lower of the
two numbers is the photo's sharpness. The bars (Normal, Relaxed, Off) and
photos already saved are unchanged.

## Decisions

1. **When in doubt, let it through.** A wrong warning stops a student, so a
   photo that's about half sharp and half smeared still passes if it's
   handwriting.
2. **The computer's camera is left alone.** It works, and it already waits for
   a steady page.
3. **Small pictures** (under 1000 pixels) aren't looked at for a smear: their
   writing is too close together to tell.

## Known limits

- Tuned on drawn pictures with a made-up shake, not on real photos.
- Slightly soft small print in bold, or on dark graph paper, can be called
  blurry at Normal. So can a slightly soft page full of closely doubled lines.

## Checks

Unit tests: the new shaken photo is refused at Normal, graph paper isn't, and
every older test photo lands where it did. Spec 53 sends the shaken photo from
the phone. The browser suites haven't run yet.

## Can the database go first?

There's no migration.

## Hand test

1. On your phone, take five sharp photos: pencil, pen, a printed worksheet,
   graph paper, a full page. **See:** none is called blurry.
2. Move the phone while you take a photo, a few times. **See:** "Too blurry to
   read. Take it again." If you can't read it yourself and it gets through,
   keep that photo and send it.
