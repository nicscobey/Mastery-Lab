# Safari check of the new labs and lessons (Dec 25, 2026)

Branch `claude/project-thread-ecv42b`. Notes only: no app code changed, no
migration, nothing to deploy. The fixes are in the demo lessons, which are
not part of the app yet.

## What was tested

Eight labs (atomic structure, molecules, stoichiometry, mole conversions,
ionic equations, activity series, balancing, gas laws), nine lesson pages
(mole ratios, acids and bases, polarity and IMFs, stoichiometry, mole
conversions, Unit 6, balancing, writing equations, Units 1 to 8) and the
unlabeled jar, each played to the end by script at iPhone, iPad and computer
sizes in Safari's engine (Playwright WebKit).

Voice, the keyboard, saving and loading were also checked on some of these
pages in the real iPhone Safari, in Apple's iPhone simulator. Not checked: a
physical iPhone or iPad, the iPad's on-screen keyboard, and Safari itself on
the Mac.

## Fixed

1. **Lessons: the iPhone keyboard covered the next answer box.** After Check,
   the lesson moves to the next box by itself, and Safari doesn't bring it
   into view. A small script, `keyboard.js`, now does. It is the last script
   on each lesson page.
2. **The unlabeled jar:** choosing "Gives off CO₂" opened the keyboard over
   the grams box. The page now moves the box into view first.
3. **Unit 6, day 2:** long equations in a "That's right" line ran off the
   side of an iPhone. They wrap now, there and in the two newest
   lesson pages.

**When the lessons move into the app, bring `keyboard.js` along.** The labs
don't need it.

## Good to know (nothing changed)

- **Saved place on claude.ai:** when a lesson or lab is opened there, iPhone
  Safari forgets the student's place once Safari is fully closed. This is
  Safari's rule for a page shown inside another site. Opened on its own
  address, the same page kept its place.
- **Esc in the labs:** while a lab is in full screen, Esc closes the notebook
  and also leaves full screen, which returns the student to the start card.
  Their place is saved. The browser does this, so it applies in every
  browser and to the live labs too. `docs/labs/unified-lab-ux.md` says Esc
  is "close or cancel"; the notebook's own close button and N avoid it.
- **3D speed on a Mac:** in Safari's engine the atomic lab ran at 7 to 11
  frames a second on Auto, against 59 in Chrome's, and 45 on Low. Auto drops
  to simpler graphics after about six seconds. This was measured with the
  screen locked, so it needs a look in real Safari before changing anything.
  Phones and iPads start on Low.
- **Printing:** none of these pages has a print button.

## Decisions

- The keyboard fix is one shared file, not a change to each lesson.
- Graphics settings stay as they are until measured in real Safari.

## Hand test

1. On an iPhone, open the acids and bases lesson and go to the pH part.
   Answer step 1 and tap Check. You should see step 2's box above the
   keyboard.
2. On a Mac, open the atomic structure lab in Safari and look around for a
   minute. It should feel smooth after the first few seconds.
