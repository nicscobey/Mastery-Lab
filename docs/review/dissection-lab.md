# Review: the dissection table (abs, upper arm, forearm, thigh, lower leg)

Branch `claude/project-thread-6dtsej`. Design: `docs/labs/dissection-lab.md`.
**Live since Dec 29, 2026** (release 8, `394838da`).

## Different from titration (needs Nic's OK)

1. **It zooms in until the room fades.** The body starts on the hologram
   table, and a region fills the screen (asked for by Nic, Dec 27).
2. **The view turns freely**, even underneath, and never moves by itself
   except when going in, coming back, or on "Best view" (Nic, Dec 28).
3. **"Whole body" takes the place of "Back to bench"** (same key, B).
4. **A card beside the body takes the place of the notebook.** It has the
   layers, quick checks, practice and the lab practical. On a phone it sits
   under the picture.
5. **No goggles, no gloved hands, no trials.** The gold handle peels a layer.
6. **Nothing refuses a move.** The one limit: the lab practical opens once
   every layer has been peeled, and starting it closes the way back.
7. **The score is mostly the practical** (60 of 100). See the design doc.

8. **Bones are picked up, not peeled**, one at a time and in any order. There
   is no gold handle; the gold patches on a bone are its key parts.

## The body's skin (added Dec 28)

One of six tones, picked when the lab opens, all equally likely, the same on
both bodies. Not saved and not mentioned on the screen. No migration, and no
change to models, questions or scores. To look at one: open a teacher's
Preview and add `&tone=1` (very light) to `&tone=6` (very dark) to the address.

Also fixed:

- From the back of the thigh, the hip cloth had a gap down the middle.
- The rest of the body is cut away when it stands in front of the region. That
  happened before anything was peeled, so bone and muscle showed from the inner
  side of the thigh and the upper arm, and from behind the abs. Now the body
  stays whole from every side until the skin is peeled. After that it's cut away
  as before, on purpose: it's how students see the inner thigh.
- With the body flipped, the upper arm's skin left a hole at the chest: the arms
  turn at the shoulder, and that piece of skin turned stiffly while the skin
  round it stretched. Now it stretches with it until it's peeled, and the body's
  own skin stays just under it until then, so no slit shows where they were cut.
- The arm and forearm open from the front while their skin is on, so the chest
  and hips don't hide them.

## Before students use it

- **Nic checks the muscle facts:** each action, origin and insertion, in
  `lib/labs/dissection/regions/`. They were checked against one university's
  tables, and three abdominal muscles are drawn, not scanned.
- Students only get a region when a teacher assigns it.
- To go live for teachers' Preview only, change `status` in
  `lib/labs/dissection/labs.ts` to `coming_soon` with `preview: true`, and
  leave its ids out of the migrations.

## Migration

`20271214180000_mastery_lab_dissections.sql`:

- adds the five labs to the list of labs that can be added and started;
- a dissection has no hidden value to draw (as for lessons).

Both functions it replaces are built on the investigation lab's
(`20271214170000`), so that migration must be in the database first. Without
it, starting "The unlabeled jar" would fail.

No table, column, grant or stored score changes. **The database can go live
before the code.** Spot check after it:

```sql
select private.lab_is_available('dissection-arm') as open, private.lab_is_available('dissection-heart') as closed;
-- true, false
```

`20271214190000_mastery_lab_arm_bones.sql` (the bones) adds one more lab to the
same list. It goes after `20271214180000`, and can also go before the code:

```sql
select private.lab_is_available('dissection-arm-bones') as open;
-- true
```

`20271214200000_mastery_lab_leg_bones.sql` does the same for the hip and leg, and
goes after it (`dissection-leg-bones`, also true).
`20271214210000_mastery_lab_trunk_bones.sql` does it for the spine and chest
(`dissection-trunk-bones`, also true), and `20271214220000_mastery_lab_skull_bones.sql`
for the skull, last (`dissection-skull-bones`, also true).

## Decisions

- **Bones:** the first set is the shoulder, arm and hand: 8 bones or groups,
  with 15 key parts from the high school course plan. That plan hasn't been
  reviewed, so each part's level is one word to change. 11 college parts are
  marked in the models and not shown.
- The wrist, palm and finger bones are three groups, not 27 single bones.
- **The hip and leg** are a second set, a lab of its own: 8 bones or groups, 18
  key parts, 13 more marked for college. The talus and the calcaneus are parts
  of the tarsals, as in the course plan. The ilium, ischium and pubis are parts
  of the hip bone.
- **The spine and chest** are a third set: 7 bones or groups, 14 key parts. The
  parts of a vertebra are marked on the third lumbar one. The ribs are one group,
  with true, false and floating ribs as its parts.
- The scan has no cartilage for ribs 8 to 10, so it's drawn. The lab says so.
- **The skull** is a fourth set: 10 bones or pairs, 13 key parts, 2 more marked for
  college (the styloid process, and the jaw's coronoid process). The sphenoid,
  ethmoid, zygomatic and nasal bones have only their names. Each of the four main
  seams belongs to one bone in the lab, though it lies between two.
- The sinuses are inside the bone, so a patch on the front shows where they are.
  The small bones inside the nose, the eye sockets and the back of the roof of the
  mouth aren't shown. The lab says so.
- A hole, such as the obturator foramen, is marked with a thin sheet across it,
  so it can be clicked.
- Everyday names count: collarbone, shoulder blade, wrist, finger and ankle bones.
  "Ankle" alone counts for both the tarsals and the talus. "The" can be left out.
- A 3- or 4-letter name (Ulna, Ribs, Axis, Dens, Hip bone) may have one slip, if
  that isn't as close to another name in the lab: "atlas" is never "axis".
- The female body's coccyx looks very different from the male one. It's her own
  scan, unchanged: one whole piece that curves forward, a common shape. His is
  straighter, and joined to the sacrum.
- "Ileum" (part of the gut) isn't taken as a misspelling of "ilium".
- The bones practical is 3 bones, 4 key parts and 3 "What's true of" questions.

- "Abductor longus" is wrong for the adductor longus, though it's one letter
  off: the two words mean opposite movements. Nic can change this.
- Joined with the next release (`claude/next-release`, 4f08e528, then 6a6083b8). A student who
  gets signed out signs in again on the same page, as in the other labs.
- Each region has a page in the teacher library, under Biology, Muscles. Every
  muscle's name finds its region. Biology classes now get suggestions there.
- Her leg muscles are fitted to her body like her arms, and not taken from the
  University of Denver scans: those have no tendons, so students couldn't see
  where the muscles end (`docs/labs/anatomy-models.md`).
- For the thigh, the hip cloth is folded back over the left thigh only. The
  middle, the other leg and the seat stay covered from every side.
- Left out of the legs: the gluteal muscles, the tensor fasciae latae, and the
  small muscles of the foot. The lab says so.
- Two muscles with the same job (semitendinosus and semimembranosus) share one
  choice in "What does it do?", and it's right for both.
- Scoring: lines for layers left closed now add up exactly. With 11 layers,
  rounding each one left 0.2 points to a student who did nothing.
- One lab for each region, so each is assigned and scored by itself.
- Each attempt has its own 10 practical questions. An attempt that's carried
  on has the same ones.
- The body (male or female) is saved with the attempt and doesn't change the
  questions or the score.
- **The answers are in the page.** The lab teaches them, and it has to draw
  the places on the bones, so a student who reads the page's code could find
  them. The score itself is worked out and signed on the server, from what
  was handed in.
- Practice isn't scored. The report shows how many rounds, and the best one.
- Preview’s "Jump to step" panel is folded up on a phone.
- Pictures for the look test (`e2e/40`) wait until Nic has seen the lab.

## Hand test

Open Labs, then "Dissection: the upper arm", then Preview.

1. **Does this feel like the same lab room as titration?** Salty, the table,
   the Menu and the start card should look the same.
2. Read the start card. Is it clear what the lab is about?
3. Drag around the whole body, look underneath, and flip it over. Switch to
   Female and back.
4. Click the upper arm. You should go in close, and the room should fade.
5. Peel the layers with the gold handle, then with the button on the card.
   Point at parts: each lights up with its name. Answer the quick checks.
6. Click the biceps. Try "Watch it work", "Origin and insertion" and "See
   through".
7. Do one round of practice. Are the questions fair for high school?
8. Start the lab practical. No names should show anywhere. Skip one question
   on purpose, then find it again on "Your answers".
9. Hand in and read the report. Is it clear why each point was lost?
10. Go to the thigh, then the lower leg, on both bodies. After the front you
    turn the body over. "Watch it work" on the biceps femoris and the
    gastrocnemius: does the leg move the way you'd teach it?
11. Do steps 4 and 5 again on your phone.
12. Open "Bones: the skull". Pick up the temporal and occipital bones: can you see
    each gold part, and is it where you'd point? Then the other three bone labs.

## Checks so far: the bones (Dec 28, 2026)

Typecheck and lint clean. All 1,476 unit tests passed with all four sets in; after a
last change to views and labels, the dissection and library ones again (43). The
dissection labs' database tests: 5 of 5. Browser tests on this Mac: all 11 of the
dissection labs' own, with a student's whole run on the arm's bones (pick up all 8,
reload, practical, score) and each set in a teacher's Preview. (Earlier counts here
include the sign-in steps.) The skull was also played to a score in the demo.
Looked at on both bodies, at phone width, and once in WebKit. On a phone,
Salty's bubble can cover the tip of a long bone or a name until it's folded.

After the separate retest (it passed), these are fixed: the names above; Salty
speaking of key parts on bones with none; the view's buttons touching the task on a
360 wide phone; names behind those buttons in a window about 1000 wide (looked at on
every bone, both sides, at 1000 and 860); and the bone leaving the view when the window
changes from wide to narrow. All 1,477 unit tests, the 5 database tests, and the
lab's browser tests, now 12, pass.

**Not done:** the full cloud checks, the real Safari app, and Nic's look at the
facts.

## Checks so far: the muscles (Dec 28, 2026)

Typecheck and lint clean. Unit tests all pass, and 54 of 54 related database
tests (run as the student). Browser tests on this Mac, on its graphics card,
after the separate retest's fixes and with `claude/next-release` 6a6083b8
merged in: 11 of 11 (a student's run from start to score, teacher Preview by
keyboard, the thigh on the female body, a model that fails to load, the
progress dots at four widths, phone width).

The library's browser tests (`e2e/97`) pass in Chromium. In WebKit on this Mac
a different one timed out from run to run, on steps this branch doesn't change;
the separate retest passed them. The causes were in the tests, now fixed: Undo
stays 10 seconds; two steps gave a click 1 second when it takes 2 in WebKit here;
and one pressed Add before the next page had come. With those fixed, one test still
ran out of its 150 seconds, a different one each run (7b, then 5e). The cause is
Playwright's recorder ("trace"), not STEMwise: in WebKit on this Mac it slows the
page more with every step, from 45 frames a second to 3. With `--trace off`,
the whole file passed in WebKit, 68 to 71 frames a second from start to end.

After the retest: a name cut short ("vastus medial") and two swapped letters
("solues") count as small slips, and still never as another part's name. On a
phone 360 wide the task fits on one line, so it covers no button. The table's own
browser tests: 12 of 12.

**Not done:** the full cloud checks, and a look in the real Safari app.
