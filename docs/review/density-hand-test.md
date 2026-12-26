# Review: density lab, hand test and fixes (Dec 24, 2026)

**Live since Dec 25, 2026** (`d163f52e`): the density lab in a teacher's Preview, and the label
and sleeve fixes in titration too. The percent error answer below is live
since Dec 25 too (`93ff920d`).

Branch `claude/project-thread-lnge41`. No migration. No change to scoring
or to saved attempts. Density stays Coming soon for students.

Claude did the hand test in `docs/review/density-bar.md` on the live site,
in Chrome, as the test teacher: the whole guided lab (copper, 99 / 100),
then free play. No page errors. It could not judge true full screen (Chrome
refuses it to the extension, so the lab filled the tab) or how smooth the
motion feels.

## What was wrong, and what changed

| Seen | Now |
| --- | --- |
| Drying a sample: the hand worked over the balance while the rod slid across the bench by itself | The hand picks up that rod, pats it dry and puts it back in the dish |
| The paper towel was marked as next, but only the thin rod could be clicked | Clicking the towel dries the sample, too |
| Dropping a sample in: the rod could show outside the glass for a moment | It always falls from where the hand let go, even on a slow computer |
| The cut end of the sleeve, with a thin stick behind it, showed as a hand came back (titration too: the hands are shared) | The sleeve fades out until the whole arm is drawn |
| Questions opened partly scrolled, with question 1 out of sight | Each notebook tab opens at its top |
| "0.1 %" was marked for significant figures, but nothing said how many | The percent error box says "to 2 significant figures" |
| Labels stayed after a click: over the pouring, or "Take the weigh boat off" when Tare was next (titration too: the labels are shared) | A label goes when you click and comes back when the pointer moves; none shows for the pointer while a hand works. The keyboard's label always shows |

## Answered: one significant figure in a percent error

Nic, Dec 25, 2026: **yes, full credit when the error is under 1 %.** Built
on top of the eight new labs, and live the same day. No migration.

- This changes scoring, so new attempts get rubric 1.2.0. Attempts already
  started keep 1.1.0, in the score and in Check my answers. Stored scores
  don't change.
- "Under 1 %" is the error worked out from the student's own data. At 1 %
  or more, it still takes 2 or 3 figures.
- The figure must be close on its own: 0.1 % for 0.12 % counts, 1 % for
  0.6 % doesn't.
- The box now says "to 2 significant figures. Under 1 %, one is enough."

## Decisions

- Picking something up keeps its label, since it then says how to put it
  back.
- The hint asks for 2 figures; 3 are still accepted, as before.

## Checks

The percent error change: typecheck and lint clean, unit tests 1284 passed,
0 failed (2 new). Its online run and the 3D lab tests on the Mac passed
(`docs/review/new-labs.md`, Checks).

The hand test fixes:

On 8d921141 (only this file changed after it):

- Online: [run 51741034397](https://github.com/nicscobey/mastery-lab/actions/runs/51741034397),
  every job green, 951 passed, 0 failed.
- Online, on the version that went live (`d163f52e`):
  [run 51746309697](https://github.com/nicscobey/mastery-lab/actions/runs/51746309697),
  every job green, 951 passed, 0 failed.
- On the Mac (the 3D labs, and the photo hand-ins in WebKit): 76 passed,
  0 failed.
- New tests: drying from the towel with the right rod in hand, labels
  after a click, each notebook tab opening at its top.
- The dropped rod was followed frame by frame, by hand, in three runs: it
  falls straight down inside the glass. No automated test covers that.

## Hand test

1. Preview the density lab, guided, in full screen. Measure sample 1, then
   weigh sample 2 and pour the cylinder out. Click the paper towel: the hand
   should dry the rod and put it back in the dish.
2. While the hand pours or empties, nothing should cover the water. Is the
   water easy to see?
3. In free play, drop a sample in: it should fall inside the glass.
4. Open the notebook, scroll down in Calculations, then open Questions:
   question 1 should be at the top.
5. In titration, click a few things: do the labels still help, and does the
   sleeve look right as the hand goes out and comes back?
