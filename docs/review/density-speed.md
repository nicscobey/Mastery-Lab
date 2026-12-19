# density-speed: the density lab runs as smoothly as titration

Queue D1. Branch `density-speed`, from `game-meter` (not live yet). Not
deployed. **No database change.** Density stays Coming soon.

## What was slow

Two things, both on the "low" graphics setting that slower computers get:

1. **The wash bottle made the graphics card draw the whole room twice.** Its
   plastic used a see-through effect that needs a second picture of everything
   behind it. Titration's bottle never did. On "low" it's now plain frosted
   plastic. It was the only thing on "low" that used the effect.
2. **Salty's small portrait was drawn again every frame.** It shows when his
   face is off screen, which in density is most of the time. It's now drawn
   every other frame.

## Frames a second

On the new Mac (Intel Iris Plus graphics), test server, window 1280 × 800:

| | Before | After |
|---|---|---|
| Density, "low" | 26 to 29 | 50 to 51 |
| Density, Auto (what students get) | 28 to 30 | mostly 39 to 43 |
| Titration, Auto | 45 to 49 | 39 to 45 |
| Spec 41, density (limit 30) | 26 to 27, failed 4 of 4 | 36, passed |
| Spec 41, titration | 41 to 44 | 37 |

Titration's numbers moved with how busy the computer was; nothing it draws in
its opening view changed. Once during an "after" run density dipped to 22 for
about six seconds and came back. I didn't find out why.

## Decisions

1. **No change to how it looks on the two richer settings.** There the glass
   needs the see-through effect anyway.
2. **The portrait change is in the shared shell,** so titration's close-up
   views get it too. The portrait moves at half the rate of the room.
3. **Not done, if a Chromebook still needs more:** smaller shadows on "low", a
   simpler Salty on "low", and starting on "low" for more computers.

## Checks

- Typecheck, lint and production build clean. Unit 427/427. Database suite
  326/326.
- Browser, full run, Chromium and WebKit: 284 passed, 0 failed, 13 skipped on
  purpose (page jumps can't be measured in WebKit). That includes the lab
  pictures from the old Mac, which still match. No reruns needed.

## Before students can open density

Dropped Dec 18, 2026 (Nic): no school Chromebooks will be available, so there is no Chromebook try. The speed bar is spec 41: 30+ frames a second on the Mac.

## Hand test

1. Labs → Density of an unknown metal → Preview,
   Guided. Turn the view by dragging. Does it move smoothly?
2. Watch Salty's small portrait while he talks. Does he look natural?
3. Look at the wash bottle, then use it. Does it still look like a real one?
4. Open titration and click the burette, so the portrait shows. Same question.
