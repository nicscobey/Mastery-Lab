# Teacher Home holds still at weekends, and two steadier tests

**Live since Dec 25, 2026** (`93ff920d`).

Branch `claude/project-thread-en1ulm`, from `main` (`3c00da3a`). No migration,
no change to scores or permissions.

## Teacher Home

**The problem:** at a weekend, "Needs grading" and "Coming up" jumped up
about 350 px just as Home appeared, so a quick click could miss.

**The cause:** the page is first drawn without knowing the teacher's day. For
classes with no bell times, "Today" listed every class, then shrank to "No
classes today." It needed a Saturday or Sunday to show, which is why the
checks only found it on Dec 26 (UTC). The same could happen on a weekday, by
less, when a class has several things due that day.

**The fix:** "Today" now carries the same marker as the other late sections
(`data-drawing`, `docs/review/lost-clicks.md`): what comes after it stays
hidden for the moment until the day is known, then shows once, in place.

## Tests

- **`42-page-jumps`:** new checks open teacher Home on a Saturday (computer and
  phone width) and on a Wednesday, whatever day the tests run. Without the fix
  both Saturday checks fail.
- **`86-admin-classes`, test 1:** reloaded before the chosen teacher was in the
  address. It now waits for it.
- **`86-admin-people`:** the same weak spot, not yet seen to fail. Same change.
- **`95-school-years`:** most of its tests sign in two or three times and could
  pass the one-minute limit on a busy Mac. Every test in the file now has at
  least two minutes. What they check is unchanged.

## Decisions

1. **The side column waits too** ("Needs attention", "Class news"). On a phone
   it's mixed in with the rest, so it would move.
2. **At a weekend the classes still show for that first moment.** Leaving them
   out would blank them on weekdays, when they're right.
3. **If the page never wakes up,** the rest shows after 6 seconds, as elsewhere.

## Checks

- **GitHub's full checks:** every job green. Browser suite, Chromium and
  WebKit: 954 passed, 0 failed, on the second try
  (https://github.com/nicscobey/Mastery-Lab/actions/runs/51886367783).
- **One rerun:** the first try had one failure, `93-quarters` in WebKit ("the
  admin gives one class quarters"). The exam's share went back to 20 right
  after the test typed 30, 46 ms after its last choice, while that was still
  saving. It passed on the rerun. The cause isn't known, and this branch
  doesn't touch that page. If it fails again, treat it as a bug.
- **On the Mac:** the four changed browser specs, Chromium and WebKit: 76
  passed, 0 failed. The slow `95-school-years` test took about 20 seconds on a
  calm Mac, so the run that passed a minute was likely the busy Mac.
- **Not run:** the Mac-only tests (3D labs, photo hand-ins). This branch
  doesn't touch them. They're still needed before a deploy.
- Unit tests: 1,171 passed. Typecheck and lint clean.
- **Database:** nothing to push.

## Hand test

1. Open Home as a teacher. "Today", "Needs grading" and "Coming up" appear
   without anything sliding.
2. On a Saturday or Sunday, reload Home a few times. "Today" says "No classes
   today." (if your classes have no bell times) and what's below doesn't jump.
3. Do the same on a phone.
