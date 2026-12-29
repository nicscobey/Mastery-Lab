# The dissection table

One lab for each region of the body, on the shared lab shell. Built so far:
the abs, the upper arm, the forearm, the thigh and the lower leg
(`dissection-abs`, `dissection-arm`, `dissection-forearm`, `dissection-thigh`,
`dissection-leg`), on a male and a female body. The plan for the rest of
a college course is in the Claude Doc "Anatomy lab: plan for a full college
course" (https://claude.ai/artifact/5gwWkescSG8sQXLGjAMeEg).

## What a student does

1. A whole body lies on the table. They can turn, tilt and zoom freely, flip
   it over, and switch between male and female.
2. They go in to the assigned region. The room fades and the region fills
   the screen.
3. They peel the layers back one at a time. Pointing at a part lights it and
   names it. Some layers have a quick check.
4. They can look closer at any muscle (watch it work, see its origin and
   insertion) and practice. Practice isn't scored.
5. Once every layer is open they can start the **lab practical**: 10
   questions, with no labels and no hints. Answers can be changed until they
   hand in. Starting it closes the way back to the layers.
6. They hand in and see the report.

Free play has every region in any order. It isn't saved or scored, and only
teachers reach it, through Preview, as in the other labs.

## Bones

There are four sets of bones (asked for by Nic, Dec 28, 2026):
`dissection-arm-bones` (the shoulder, arm and hand), `dissection-leg-bones`
(the hip, leg and foot), `dissection-trunk-bones` (the spine and chest) and
`dissection-skull-bones` (the skull). A set has the same table, bodies, practice,
practical, score and report. Only the middle differs:

1. Going in, the body turns to an outline and the bones stay solid.
2. Students pick up the bones one at a time, in any order. A bone in the hand
   fills the screen and turns any way. Its key parts are gold, each with its
   name, and the card says what's there. Labels and key parts can be off.
3. Every bone picked up opens the practical: name 3 bones, name 4 gold parts,
   and say what's true of 3 more. The seven parts are all different.

**Levels.** Each part is marked for high school or college with one word in
its file in `regions/` (`level: "college"`). The labs show the high school
ones: 8 bones or groups and 15 parts in the arm, 8 and 18 in the leg, 7 and 14 in the
trunk, 10 and 13 in the skull. The models have the college parts marked too (11, 13, 2 and 2), so changing a level needs no new model.

**Adding a set:** one file in `regions/` made with `boneSet`, its marks as in
`demo/anatomy/bones.mjs`, `leg-bones.mjs`, `trunk-bones.mjs` and `skull-bones.mjs`, its line in `regions.ts` and `labs.ts`, its page in
`lib/library/notes.ts`, and a migration. A label points at its part where it can
really be seen: the packer looks at each bone from 26 sides (`demo/anatomy/sides.mjs`)
and keeps the best spot from each. A part that's hidden from a side has no label there.

## The score (out of 100)

| Area | Points | How |
| --- | --- | --- |
| Dissection | 20 | Shared equally by the layers opened |
| Quick checks | 20 | Shared equally; half on the second try, none after |
| Lab practical | 60 | 6 a question |

- The practical is drawn from the attempt's own id: 4 names, 2 actions, 2
  origins, 2 insertions. Every muscle comes up before any comes up twice. A
  new attempt gets different questions.
- A typed name may have one or two letters wrong, and "muscle" or "bone" at the
  end is fine. A name of 3 or 4 letters ("ulna") may have one wrong; a short form
  ("ED") must be exact. Another part's name is never
  taken as a misspelling, and neither is a word that means something else:
  "abductor" for adductor, "tarsals" for carpals (`names.ts`).
- If a muscle has more than one origin or insertion, any of them counts.
- The server scores what was handed in (`lib/dissection-attempt-actions.ts`).

## Adding a region

1. `lib/labs/dissection/regions/<id>.ts`: layers, muscles, places, labels.
2. Its line in `regions.ts`, and its lab in `labs.ts`.
3. Its models: an entry in `demo/anatomy/regions.mjs`, which writes
   `public/labs/dissection/<id>.bin` and `<id>-f.bin` and `placed.ts`.
4. A migration that adds its id to `private.lab_is_available`.

No screen code changes. `lib/labs/dissection/test` checks every region's
facts fit together.

## The body's skin

Six tones, from very light to very dark, the same six on both bodies (Nic,
Dec 28). Each time the lab is opened one of them is picked, all equally
likely. It stays while the lab is open, on the other body and in every region.
It isn't saved, none is the default, and nothing on the screen names or
mentions it. Models, questions and scores don't depend on it.

- They're in `lib/labs/dissection/skin.ts`. A darker tone gets more soft light
  (`tissue.ts`), so its shape shows as well. If one looks flat, change its
  light, not its color.
- Tests and pictures ask for one with `&tone=1` to `&tone=6`, in development
  and in a teacher's Preview. A student's own lab ignores it.
- The student's own hands aren't drawn in this lab.

## Models and speed

Each file is about 0.6 to 1.1 MB. A student downloads the body and the one
region they open; the other body only if they choose it. Where the models
come from and how they're credited: `docs/labs/anatomy-models.md`.
