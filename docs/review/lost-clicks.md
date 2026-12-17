# lost-clicks: a quick click no longer misses

Branch `lost-clicks`, from `main`. Not pushed, not deployed.

**The problem:** on a slow computer, a click made just as a page appeared
could do nothing.

**The cause:** the page moved under the pointer. Some sections need the
viewer's browser (its time zone for dates, its permission for alerts), so
they're drawn late and grow. Pressing the mouse button wakes that part of
the page at once; the section grows, the link below it moves, and the
release lands on something else. A recording of 14 slow clicks showed this
in all 6 that were lost (the link moved 312 px between press and release).

**Where it happened** (28 pages and tabs measured):

| Page | What moved | By |
|---|---|---|
| Student Home | My classes, Join a class | 555 px |
| A lab's page in a class | the period's results | 312 px |
| A practice, Periods tab | "Next: Skills" | 721-1,100 px |
| Teacher Profile | Tutorials | 160 px |

**Also the teacher's Overview** (found by the first full test run): dates
showed as "…" until the page woke up, then "(due Dec 3)" wrapped some lines
of a long needs-attention list, 20 px a row, 80-140 px in all. Dates now
hold a blank space of the date's width from the start
(`app/ui/local-time.tsx`), everywhere they're used.

An assessment's Periods tab is built the same way and has the same fix, but
wasn't measured.

**The fix:** while such a section is being drawn, what's below it stays
hidden, then shows once, in its final place. One rule in `app/globals.css`;
the late sections carry a marker (`data-drawing`).

## Results (production build, local, processor slowed 6 times)

| Clicked the moment it showed | Before | After |
|---|---|---|
| Lab page, View report | 10 of 30 lost | 0 of 30 |
| Student Home, a class | 7 of 30 lost | 0 of 30 |

All the measured pages now hold still.

How long things are held back (median): 25-38 ms at normal speed. Slowed 6
times: Home 183 ms, a practice 299 ms, a lab's page 1.2 s.

## Migrations

None.

## Decisions

1. **Hold back, rather than draw the form early.** A date typed before the
   page is awake could be lost without a word.
2. **A safety timer:** if the page never wakes up (its scripts don't
   arrive), everything shows after 6 seconds. Tested.
3. **Not a placeholder of the right height:** the height depends on the
   student's own work and the screen, so it would still jump a little.

## Not explained

Spec 12 "Assign a draft practice" failed once on 2026-12-16 on a busy
machine. It isn't shown to be this problem.

## Checks

- Typecheck, lint, production build clean; unit 425/425. No database change,
  so the database suite wasn't rerun.
- New `e2e/42-page-jumps.both.spec.ts`: ten pages hold still on a slow
  computer (Chromium), and the safety timer (Chromium and WebKit).
- First full browser run (Chromium and WebKit): 270 passed, 4 failed, 4 not
  run because they follow a failure, 9 skipped (page jumps can't be measured
  in WebKit).
  - Overview moved: a real gap, fixed (above). The new test fails without
    the fix and passes with it, also at phone width.
  - Spec 29 "Average": the test's own mistake. It took the see-through
    "✓ Saved" note for a finished save and reloaded too soon. Test fixed.
  - Spec 41, the two frame-rate checks: another program was using the
    graphics chip (97%).
- Second full run, with the fixes: 281 passed, 1 failed, 13 skipped (page jumps can't be measured
  in WebKit).
  - Spec 04 "old + New link": the draft practice was made and opened, but
    the page had already taken `?new=1` off its address when the test
    looked. The same race as on 2026-12-13; nothing to do with this branch.
    The file then passed 3 times out of 3, unchanged.
  - The speed check, with the graphics chip idle: titration 53 and density
    60 frames a second.

## Hand test

On a slow Chromebook if you can:

1. As a student, open **Home**. The homework and My classes should appear
   together, with nothing sliding down. Is the short blank moment fine?
2. Reload, and click a class the moment it shows: it opens the first time.
3. As a teacher, open a lab in a class and click **View report** the moment
   it shows: it opens the first time.
