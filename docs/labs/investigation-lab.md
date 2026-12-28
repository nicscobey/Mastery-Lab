# The unlabeled jar (an investigation lab)

The first **investigation**: a lab where the student picks which tests to do,
and has to prove the answer. Id `unlabeled-jar`. Nic chose this over a flat
"case file" on Dec 27, 2026. Code: `lib/labs/investigation/` (chemistry, rules,
score) and `app/ui/labs/investigation/` (screens).

## 1. What the student does
A jar of white powder has lost its label. It's one of six: NaCl, Na₂CO₃,
NaHCO₃, CaCO₃, MgSO₄ or sugar. They have four tests, from six: stir it into
water, test if it conducts, add hydrochloric acid, mix with sodium carbonate,
hold it in a flame, and weigh the gas.

For each test: **predict** what each substance still possible would show, answer
a **quick check**, **do it** on the 3D bench, say **what they saw**, answer another
quick check, and **rule out** what doesn't fit. When one is left, they name
it and write how they know it can't be the last one they ruled out.

Goals: predict from a formula, rule out with evidence, tell two compounds
apart by the mass of a gas, write a proof. About 30 minutes.

## 2. The screen
The bench and a notebook stay side by side (one above the other on a phone).
The notebook has a button for everything on the bench, so the lab works by
keyboard, on a phone, and with no 3D at all.

## 3. The jar
The database draws it (`private.jar_draw`) and keeps it in a table no student can read.
The page never shows its name before the end, but the student's browser is sent it when the
lab opens, because the bench works out there what each test shows (as titration's unknown is).
So a student who opens the browser's developer tools can find it. They'd still have to make the
predictions and write the proof. Sending only what each test shows would make it harder to
find, not impossible: those results name the powder too. A **first jar** is always Na₂CO₃ or NaHCO₃, which only
the mass of the gas can tell apart. A redo is one they haven't had, until
they've had all six.

## 4. Saving
Every action is an event, saved in order as in the other labs. Coming back
plays the events again (`replay`), so the student is where they left off.
The server works the score out from the events, never from what the page says.

## 5. The score, out of 10

| Part | Points |
| --- | --- |
| Predictions right the first time | 5 |
| Ruling out right the first time | 2 |
| Naming the substance | 1 |
| The written proof, read by the teacher | 2, in halves |
| Each test after the fourth | −1 |

A read score keeps counting while a redo waits to be read (it still waits in Needs grading);
the better one counts after that.

Quick checks and misread results are explained and don't cost points.
**There's no grade until a teacher reads the proof.** Until then the student
sees "Handed in · your teacher reads it next", and the lab is in Needs grading.

## 6. Reading a proof
`save_lab_reading` writes the points, the note and the signed score together. A
teacher can change a reading later; two teachers can't write over each other.
`isReadLab` in `lib/labs/read.ts` and `private.lab_is_read` in the database name the labs that
work this way; keep them the same.

## 7. Tests
`lib/labs/investigation/test/`, `supabase/tests/investigation-lab.test.mjs`,
`e2e/89-investigation-lab.spec.ts` (all of it, no 3D, in the cloud) and
`e2e/39-investigation-bench.spec.ts` (the 3D bench, on the Mac).
