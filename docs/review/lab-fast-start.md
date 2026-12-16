# Review: lab-fast-start (queue L1, faster lab start)

Branch `lab-fast-start`, from `main` (0cd5c6d). Design:
`docs/labs/unified-lab-ux.md`, "Making the labs smoother", changes 1 and 5.
No migrations; nothing changes in the database. Titration's chemistry,
scoring and saved attempts don't change.

## What changed

- **Salty is built in the background, once.** His 3D shape (the plush body
  and paws are sculpted from distance fields) used to be calculated on the
  page when the lab opened, freezing it for seconds. Now a Web Worker builds
  him while the student reads the start card, and the lab uses the result
  when it opens (`app/ui/labs/3d/salty/build.ts`, `build.worker.ts`,
  `load.ts`, `pack.ts`). If a browser can't run the worker, he's built on
  the page as before.
- **Never rebuilt mid-lab.** His shape keeps the detail the lab opened with.
  When a slow computer steps its graphics down (or the student picks a lower
  setting in the Menu), his materials change but his shape isn't
  recalculated. Before, that rebuilt him and froze the lab mid-run.
- **The room downloads during the start card.** The lighting and textures
  start downloading as soon as the start card shows, not when the student
  clicks Guided or Free play.
- **Smaller room files.** On high graphics the room's downloads (lighting
  and textures) go from 5.6 MB to 3.3 MB; on low, from 3.4 MB to 1.7 MB:
  - The lighting (the room's `.hdr`, 1.6 MB) becomes a gain map: an
    ordinary picture plus a picture of how much brighter each part really
    is, 0.1 MB in all, decoded on the graphics card.
  - The textures are re-encoded where the pixels stay within 1/255 on
    average of the originals: the normal maps as WebP (less than half the
    size), the color and roughness maps as better-compressed JPEG. The
    counter's speckle map is noise, which doesn't compress, so it's as it
    was.
  - The originals move to `scripts/labs/source/titration` (not served),
    with the two scripts that make the web versions:
    `scripts/labs/encode-textures.mjs`, `scripts/labs/encode-lighting.mjs`.
- The loading card says "Salty is getting ready…" while he's still being
  built, if the student gets there first.

## Speed, before and after

Production builds of `main` and this branch, side by side on this Mac (M4,
real graphics chip), opening guided titration in a teacher's Preview. Load
time is from clicking Guided to "Start the lab" being ready. A freeze is
the longest time the page couldn't respond (the browser's long tasks),
counted from the moment the page loaded, so the start card is included
(nothing moved there). Medians of 4 runs (3 fresh browsers for the last
row); ranges in brackets.

| Situation | Load time before | after | Longest freeze before | after |
| --- | --- | --- | --- | --- |
| Clicks Guided after 1.5 s, fast network | 14.6 s (8.0–16.4) | **3.4 s** (3.1–9.3) | 6.7 s (4.8–7.3) | **1.4 s** (1.3–2.7) |
| Clicks after 1.5 s, school wifi (20 Mbps) | 18.5 s (13.2–23.0) | **3.6 s** (3.3–8.6) | 6.4 s (4.0–7.7) | **1.3 s** (1.3–2.2) |
| Reads the card 15 s, school wifi | 21.4 s (19.8–25.6) | **7.1 s** (5.9–7.8) | 6.8 s (6.5–7.2) | **1.9 s** (1.7–2.5) |
| First lab ever in a fresh browser | 14.3 s (7.0–17.4) | **8.1 s** (5.8–11.0) | 7.2 s (4.5–7.7) | **2.5 s** (1.6–2.5) |

- Other programs kept this Mac busy during the runs (load average 10–45),
  so every time here is longer than on a quiet computer; before and after
  were run alternately, under the same conditions. An earlier, quieter
  run gave the same picture (for example, 13.3 s → 3.8 s to ready, 6.9 s →
  1.3 s freeze).
- After Start, the longest freeze was 0.1 s before and up to 0.5 s after
  (one run each, while the Mac was busiest). Not noticeable in use, but
  worth a look in L5's speed check.
- A fresh browser compiles the graphics card's programs the first time,
  which is most of what's left in that row.
- What's left in the opening freeze: those programs compiling, and drei's
  rounded boxes (the cabinets) each recalculating their edges. Those are for
  L5's speed check, not this batch.
- Nobody has measured a school Chromebook. On one, the old freeze would be
  several times longer, so the gain should be bigger too.

## Decisions

1. **The lighting is a gain map at quality 92, and the room looks the same
   to me, but it isn't pixel-identical.** Bench screenshots after the
   change are about 0.5–1% darker on average than before, a shift spread
   evenly over the scene. The lossless version of the gain map (0.8 MB) gives the same
   shift, so it comes from decoding a gain map, not from compressing it, and
   the small version costs nothing extra. Two runs of the old lab differ
   from each other by about half as much (Salty's hands move, the window
   shimmers). Before and after, the free-play bench:
   `docs/review/lab-fast-start/bench-before.jpg`,
   `docs/review/lab-fast-start/bench-after.jpg`. Hand test step 2 asks
   you to compare. If you see a difference you don't like, going back to
   the `.hdr` is one line in `lab-canvas.tsx` (the original is kept).
2. **Salty is built for the quality the lab opens with.** If the graphics
   step down, his materials follow but his shape keeps its detail (as the
   design asks). If a student raises the graphics mid-lab, he keeps the
   lower detail until the next visit.
3. **Free play doesn't build Salty at all** (he isn't in it). From a lab
   page that offers both modes, he starts building on the start card in case
   the student picks Guided; it runs in the worker, so it costs nothing
   on the page.
4. **The lighting can't be decoded before the lab opens** (decoding needs
   the lab's renderer, and drei refuses to preload gain maps), so on the
   start card its files are just fetched into the browser's cache. The
   textures go further: they're downloaded and decoded into the same cache
   the room reads.
5. **Files kept outside the served folder:** the original scans and the
   `.hdr` move to `scripts/labs/source/titration` (same files, moved
   with git) so the web versions can be made again; nothing is served from
   there.
6. **Spec number 37**, because `density-lab` (not live) already has 36.

## Checks

All on this branch, with `main` merged in.

- Typecheck, lint and the production build: clean.
- Unit tests: 387 pass, 0 fail.
- Database suite: 311 pass, 0 fail.
- Browser, Chromium, full suite: 182 passed, 16 failed, 46 didn't run
  (55 min), while other programs had the machine at load 20–76. Every
  failure was a timeout or a slow server reply in pages this branch
  doesn't touch.
- Rerun once (Chromium), the 16 failed files: 94 passed, 1 failed, 1
  didn't run. The failure was `31-practice-page` test 4 ("Could not load
  this review's classes", a slow database under load); test 5 waits on it.
- `31-practice-page` alone with the machine quiet: 10 of 10 pass.
- Browser, WebKit (the lab specs): 15 of 15 pass.
- Lab specs (30, 33–35, 37, 38), Chromium: 23 of 23 pass.

## Can the database go first?

There's no database change. Deploying is the code alone.

## Hand test

Only what tests can't judge. As a teacher, **Labs → Acid–base titration**,
Guided, **Preview the lab**.

1. On the start card, read the briefing for a few seconds, then click
   **Guided, with Salty**. The lab should be ready in a few seconds
   (before: about 10–15). The page shouldn't freeze. Try scrolling or
   hovering the loading card while it loads: does it respond?
2. Start the lab. Does the room look the way it did (the light, the
   counter, the floor, the walls, the windows)? Compare
   `docs/review/lab-fast-start/bench-before.jpg` and `bench-after.jpg`
   if you want a side-by-side.
3. Salty: does he look as detailed as before (fur, face, jersey, paws)?
4. Menu → Graphics → **Low**, then **High**. The lab shouldn't freeze for
   seconds, and Salty should stay as he is.
5. If you can, open the lab once on a school Chromebook and say roughly
   how long it took.
