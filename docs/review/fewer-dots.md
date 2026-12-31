# fewer-dots: titration and density draw fewer dots on Medium, and build the full picture

Branch `claude/project-thread-l0fwt2`, from `main` (`07e1f1ff`). **Not live yet.**
Nic tried both ways on Dec 31 and said yes to going live once Salty's black
fingertip is fixed (below). No database change, so there's nothing
to put live before the code. Nothing stored changes.

## Different from the other labs (Nic's OK: Dec 31)

Only titration and density do this, and only on Medium. The other labs, and
Low and High, draw as before. If Nic likes it, the other labs can follow: it's
one word (`fewerDots`) on each lab's stage.

## What changed

Most of a frame goes on working out the color of each dot. On Medium these two
labs now draw three quarters of the dots each way (a little over half of them),
shifted by a part of a dot each frame, and build the full-size picture from the
last frames. Most new games do this. It also smooths the edges, so the lab no
longer draws each edge twice.

- `stage/fewer-dots.ts` draws the smaller picture and builds the full one.
- `stage/motion.ts` follows what moves by itself (Salty, the hands, what they
  carry) and glass with its printed scales, so none of them leaves a mark.
- `stage/fewer-dots-step.tsx` puts it in the lab.

**Salty's fingertips (every lab):** each finger ended in a small dark claw. They
were hidden while the fingers curled, and showed as a black tip when Salty
pointed. They're gone: the fingers end in fur.

**To switch it off:** add `?dots=all` to a lab's address, or take `fewerDots`
off the lab's stage. **Fallback:** a browser that can't keep fine enough
pictures draws every dot, as before. So does a headset's browser.

## Speed

Time for one frame on Nic's MacBook Pro (Intel Iris Plus), window 1280 × 800,
each number the middle of four turns taken one after the other:

| | Before | After | |
|---|---|---|---|
| Titration, Chrome, still / turning | 63 / 68 ms | 50 / 50 ms | -21% / -26% |
| Titration, Safari's engine | 64 / 66 ms | 49 / 49 ms | -24% / -26% |
| Density, Chrome | 55 / 59 ms | 47 / 46 ms | -16% / -22% |
| Density, Safari's engine | 58 / 62 ms | 46 / 47 ms | -22% / -25% |

## How it looks

Each way was measured against a very fine picture of the same frozen moment
(four times the dots, four samples each).

- **Scales and the meniscus up close:** as crisp as before or crisper, still
  and turning. The level reads the same.
- **Labels and the computer's screen from the bench, view still:** closer to
  the very fine picture than before.
- **The same, while turning:** a little softer than before, and edges slightly
  rougher. It clears within a few frames of stopping.
- **The burette's scale from the bench** (too small to read there): fainter
  than before for a moment when a bright window frame passes behind it.
- **Filling the burette, the stream into the flask, the wash bottle:** no marks
  left behind. Half-faded hands look smoother than before.

## Decisions

1. **Three quarters each way, not two thirds.** Two thirds was a little faster,
   and small text lost more.
2. **Labels and scales are read finer** than the smaller picture asks for.
   Drawing them separately at full size wasn't needed up close.
3. **More of the newest frame while things move,** for crisper text, at the
   cost of slightly rougher edges while turning.

## Checks

- Typecheck and lint clean. Unit 1,570 passed, 0 failed.
- Mac-only set: 175 passed, 0 failed.
- GitHub: the first run had one failure, in `89-investigation-lab`, which this
  branch doesn't touch. The test made its lab due four days ahead and looked
  for it under "Done this week" on My work, so it failed from Thursday to
  Sunday. The lab is now due this week, and the test checks the same things.
  The full run after that fix ([run](https://github.com/nicscobey/Mastery-Lab/actions/runs/52883168770),
  `1758d879`): 1,466 passed, 0 failed, 24 skipped.
- That first run also failed once in `85-shared-browser` (WebKit), where the test
  looks a moment too early. It passed in the second run, and its fix is on
  `claude/next-fixes`.

These were all before the fingertip change and before `main` (`206f5887`) was
merged in. Since then only typecheck and lint have run.

Still to do: pictures of the pointing finger (titration and density both ways,
and one or two other labs), then the full checks again.

Not checked: a computer other than this Mac.

## Hand test

1. Open titration, Guided, and pick Medium in the Menu. Drag to look around.
   It should move more smoothly than before.
2. Stop, and read the bottle labels and the computer's screen. They should be
   sharp.
3. Click the burette. Read the level. The lines, numbers and the curve of the
   liquid should be sharp.
4. Drag slowly to one side there. The numbers should stay readable.
5. Fill the burette and watch the hand and the bottle. Nothing should trail
   behind them.
6. Open the stopcock and watch the drops, the flask swirling and the color.
7. Open density on Medium. Read the balance, then the cylinder, then pour from
   the wash bottle. The same things should hold.
8. Watch Salty point at something. The end of the finger should be fur, not
   black.
9. Add `?dots=all` to the address to see it as it was, and compare.
