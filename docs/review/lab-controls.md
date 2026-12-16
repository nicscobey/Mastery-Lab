# Review: lab-controls (queue L3, unified controls)

Branch `lab-controls`, from `lab-shell` (L2, not live yet), so L1–L3 go
live together. Design: `docs/labs/unified-lab-ux.md`, "Titration (live)"
and "The shared lab screen". No migrations; nothing changes in the
database. Titration's chemistry, its scoring code, saved attempts and how
they're read don't change. **One scoring note**: see decision 1.

## What changed

All of these are in the shared shell (`app/ui/labs/shell/`), so density
(L4) and later labs get them too. Titration uses them first.

- **One click does the obvious thing.** Hover labels start with what will
  happen ("Put on the safety goggles", "Add 2 drops of indicator"), not
  the object's name. The indicator no longer needs a first click to zoom
  in.
- **Pick up, then place** (`pick-store.ts`): the first click picks a thing
  up; only the places it can go glow (amber) and can be clicked; the
  next click puts it there; clicking it again puts it back. Tab moves
  only through those while carrying. Titration has nothing that goes in
  two places, so density is the first lab to use it (decision 2).
- **Readings are typed beside the instrument.** At a reading step a small
  box sits beside the meniscus with the right cell already chosen
  ("Trial 1 start"). Type the reading and press Enter; the view goes back
  to the bench. The computer still shows the results table.
- **Salty is shorter.** At most 4 lines before the goggles (was 10) and
  one line per setup step. Each key idea comes at the step that needs it:
  the endpoint at the indicator, equivalence at the first titration, the
  titre at the calculation. The start card holds the full briefing and
  Salty gives its gist instead of reading it out. The old "use the buttons
  at the top" line is gone.
- **Swirling is automatic.** The flask swirls whenever the stopcock is
  open and for 1.5 seconds after it closes. The Swirl button, the S and
  Space keys and Salty's swirl reminders are gone.
- **Bottom controls show only when they work.** The stopcock control
  shows when the burette can be opened; Close only while it's open; New
  trial only when a new trial can start.
- **Hand in appears only when the report is complete**, and asks first:
  "Once it's handed in, you can't change your readings or answers. Your
  report comes straight away."
- **Leave lab** is in the Menu (unchanged from L2) and says your progress
  is saved.
- **"All changes saved"** shows at the top when saving works ("Saved" at
  phone width), "Saving…" while it saves, and "Not saved yet: trying
  again…" if it can't.
- **Repeat hand actions are faster and queue.** Doing the same kind of
  action again plays 1.6 times faster. A click while the hands are busy
  waits its turn instead of being refused (the latest click wins).
- **Phone width.** Salty's panel, the controls and Hand in stack at the
  bottom; the tracker moves under the top bar; "← Back to bench" moves to
  the top left.
- All titration trials are kept, as decided in the design doc.

## Decisions

1. **Scoring: the "Needed another reminder to swirl" deduction can't
   happen any more.** It was given when Salty had to remind a student to
   keep swirling near the endpoint. Swirling is now automatic, so Salty
   never gives that reminder and new attempts can't lose those points.
   The scoring code is unchanged, and attempts already handed in keep
   their scores. Nothing to decide unless you'd like that deduction moved
   to another technique point.
2. **Pick-up-then-place is built in the shell but not used by titration
   yet.** Every titration object has one place to go, so one click still
   does it. Density's samples (beaker → balance → cylinder) use it in L4.
3. **The reading box closes the close-up after recording**, so the next
   step is in view. If the reading is empty or not a number, it says
   "Type the reading first, then press Enter." and keeps the box open.
4. **A click while the hands are busy queues only the latest click.**
   Clicking three things quickly does the last one after the current
   action, not all three, so a student never watches a long chain they
   didn't mean.
5. **The swirl keeps going 1.5 s after the stopcock closes**, long enough
   to mix the last drop, short enough that the color settles quickly.
6. **The hand-in question uses the shell's dialog**, the same as Leave
   lab's, so every lab asks the same way.

## Checks

All on this branch, with `lab-shell` (and so `lab-fast-start` and `main`)
merged in.

- Typecheck, lint and the production build: clean.
- Unit tests: 388 pass, 0 fail.
- Database suite: 311 pass, 0 fail.
- Browser, Chromium, full suite. The first try stopped at sign-in (the
  test server was slow to start right after the database suite) and was
  run again: 229 passed, 8 failed, 11 didn't run (38 min), with the
  machine busy (load up to 13). The failures were all timeouts in pages
  this branch doesn't touch (07, 08, 24, 26, 27, 31). Every lab spec
  passed, including e2e/38's phone-width check.
- Rerun once (Chromium), those 6 files: 52 passed, 1 failed, 11 didn't
  run. The one failure, in `26-assessment-page`, needs a school calendar
  that an earlier spec (not in the rerun) sets up; it passed in the full
  run. So every test passed in at least one of the two runs.
  `31-practice-page` test 4 also fails in full runs on `lab-shell`; see
  its review.
- Browser, WebKit: 15 of 15 pass.

## Can the database go first?

There's no database change.

## Hand test

Open titration as a student (or a teacher's Preview) and choose
**Guided, with Salty**.

1. Salty's opening is short: a hello, then the plan in a line or two,
   then the goggles. Nothing tells you to use buttons at the top.
2. Hover over things on the bench: each label says what will happen
   ("Put on the safety goggles"), and one click does it.
3. Fill the burette and drain to the scale. At "Read the starting
   volume", a box sits beside the meniscus with "Trial 1 start" chosen.
   Type the reading and press Enter: is the box easy to find and read,
   and does it stay clear of the burette scale?
4. Titrate: open the stopcock. The flask swirls on its own, and keeps
   going for a moment after you close it. Does that look natural?
5. Watch the bottom controls: the stopcock control shows only when you can
   open it, Close only while it's open, and there's no Swirl button.
6. Click two things quickly: the second waits for the first, then
   happens. Repeat actions (a second drop) feel quicker.
7. The top shows "All changes saved" while you work (student only, not in
   Preview).
8. Finish the report: **Hand in** appears only once every answer is
   filled in, and asks before handing in.
9. Make the window phone-sized (or open it on a phone): Salty, the
   controls and the tracker all fit with nothing covered or off screen.
