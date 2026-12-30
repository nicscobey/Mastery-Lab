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

**Bone lists.** A class learns one of three lists (Nic, Dec 28, 2026). Each has
everything in the one before it:

| List | Bones named | Key parts |
| --- | --- | --- |
| Essentials | 30 | 22 |
| Standard (unless the teacher picks another) | 45 | 56 |
| Extended | 55 | 81 |

- Each bone and part says which list it starts on, in its file in `regions/`
  (`on: "standard"` or `"extended"`; Essentials if it says nothing). A class can
  also add or drop single names. Dropping a bone drops its parts.
- Learning, quick checks, practice, the practical and its wrong choices all use
  the list. The other bones stay in place with no name, and can't be picked up.
- A quick check says which names it uses (`uses`). If one isn't on the list, an
  easier question is asked (`easier`), or none.
- The practical asks each thing once. It has 10 questions, with more bones where
  the list has few parts. A very short list has fewer (the skull on Essentials: 9).
  The 60 points are shared by however many there are. If no quick check is left,
  its 20 points go to the practical.
- The wrist bones and the tarsals are named inside their group: the whole bone is
  gold. On Extended the three cuneiforms are named one by one, instead of as a group.
- The list belongs to the class (`courses.bone_list`), for all its periods. An
  attempt keeps the list it was started with (`lab_attempts.bone_list`).
- The database gives every new attempt its list, whatever version of the lab the
  page asks for. Attempts from before there were lists have none. They're read
  with exactly the bones, questions and choices they had; a test holds them to it.

**Picking the list.** A unit with a bone lab has one line at its top, "Bone list:
Standard (45 bones and 56 parts)", with Change for teachers who may change the
class's settings. The picker (`app/ui/bone-list-picker.tsx`) has the three lists,
then every name with a check. A check always means the name is on the list, the
same rule as "Add to class". Before a new list is saved, it says how many bone
labs are assigned, how many students have started, and that their work keeps
the list it was started with. No list picked yet is stored as empty, and works
as Standard.

**Adding one lab.** Before a bone lab is added, a step says which list it will
use (`app/ui/bone-list-step.tsx`). A class with a list keeps it, and there's
nothing to choose. A class without one picks it there, once, and it becomes the
class's list, saved before the lab is added. If someone else picked first,
theirs stays: nothing is added, and the step shows their list. Once it's added,
the message says which list the lab uses, read from the database then, and if the
class's list was changed while the box was open, that too (`used-list.ts`). A teacher who
can't change the class's settings sees the list but can't pick one. The step
takes several classes at once, for the library: it says which list each checked class
uses, and one pick covers the ones with none. From a class, the library's Add opens
this box for a bone lab, though it asks nothing for other labs.

**What follows the list.** Everything a class does with bones must read this one
list, so nothing asks for a name the students weren't given:

| What | Now |
| --- | --- |
| The four bone labs, their practice, practical and score | Follow it |
| A teacher's Preview opened from the class | Follows it |
| The unit's practice, notes, slides and test | Not made yet. Each must read the list when it's made |
| Adding one lab with "+ Add lab" (Units, Materials) | Says which list it will use, or asks once |
| Adding one lab from the library, to one class or several | The same step, under "Where it goes" |
| Adding a whole unit | Not built. It uses the same picker |

On the server, read it with `classBones(courseId)` (`lib/labs/dissection/class-list.ts`,
from the database's `class_bone_list`). It answers the list, whether anyone has
picked one, and what's assigned. `idsOn(list)` (`choose-bones.ts`) gives the names.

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
