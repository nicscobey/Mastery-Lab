# builder-2: one-page builder steps 5, 6 and 7

Branch `builder-2`, from `main` at e628eae (steps 1–4, live). Not pushed,
not deployed. Design: `docs/one-page-builder-design.md` §6, §7, §8, §16.
Every migration here is applied to the local database only (as a file, with
the scratchpad `apply-sql.mjs`; no reset).

Decisions follow the design's recommendations. Where the design is silent,
the choice made is written under "Decisions" in each step, so you can
change it.

# Step 5: after assigning (assessments)

Status: built. Migration `supabase/migrations/20261223120000_mastery_lab_after_assigning.sql`.

## Migration

- **Additive.** One new function, `public.duplicate_assessment`; nothing
  existing changes. Applied locally (no reset).
- **What it copies:** every item setting, the gradebook category, and the
  questions and random blocks with their points, in order.
  - Questions written "Only on this assessment" are copied into the copy's
    own hidden skill (choices, answer key, explanation).
  - Questions from the class's skills are shared, not copied.
- **What it doesn't copy:** the access code, periods and attempts.
- **Order on hosted:** after `20261222120000`. The live app doesn't call
  it, so the database can go first.

## What's on the page

- **Tabs once assigned:** Periods & results · Questions · Settings, without
  the step numbers a draft has.
- **Periods & results table,** one row per period:
  - where it is: Opens (date), Live now, Open, Closed, Scores released,
    Archived;
  - when it's due;
  - a bar of submitted and in progress, with the counts;
  - its next step as the main button: Edit settings → Open live view →
    Release scores → Results, plus Edit dates.
  - Below: **+ Assign to another period** and **Shift all dates…**.
- **The header's primary slot:** "Live now in Period 3" (red, opens the
  live view), else "Needs attention · N", else Assign… while a period is
  left to assign.
- **More ▾** (assigned only): Duplicate, Archive.
- **Locked Questions card** once students have started: View questions and
  Duplicate to edit. The page-wide "Locked" note gives way to it on this
  tab and stays on the others.
- **The period rows below** ("Dates and settings by period") are the same
  editable rows as before. Edit dates and Edit settings jump to them.

## Decisions

1. **Results while it's open.** The design's next step is Results only at
   the end. Teachers also look at results mid-way, so a small "Results"
   link sits in the Students cell whenever there's work and Results isn't
   already the main button.
2. **Stages.**
   - "Live now" means someone is working; an open period with nobody
     working is "Open", with Open live view as a plain button.
   - "Scores released" means released by hand, or "after it closes" once
     nobody can still take it. "Right after they submit" periods say
     "Closed".
   - Release scores is the main button only for "When you release them".
     The row's own "Release results" stays for releasing early.
3. **Several live periods:** "Live now in 2 periods" opens the live view
   for all periods.
4. **Needs attention · N** counts students with a Needs attention flag on
   this assessment (missing, or paused past their close) and links to the
   class page's Needs attention card.
5. **Shift all dates…**
   - Moves every period that hasn't closed by N class meetings when its
     dates follow the school calendar, else N days (1–10).
   - Opens moves only if it hasn't passed; Due and the grade lock move when
     set.
   - Each period is saved with the same checks as editing it; the message
     names any period that couldn't move.
6. **Duplicate.**
   - The copy is "Copy of <title>", at the end of the same unit, with no
     access code: retakes in the room get a new code.
   - A question the original holds out of practice stays held by the
     original only, because a question has one hold.
   - The copy opens with its name selected, like a new draft.
7. **Drafts** keep "Remove from class" as a plain button; More ▾ is for
   assigned assessments.

## Tests

- **DB** (`after-assigning.test.mjs`): settings, category and items copied;
  own questions copied with the right answer and explanation; shared ones
  shared; no code or periods; the copy's questions can change; owner only.
  The catalog test lists the new RPC (158).
- **Unit** (`lib/test/assessment-page.test.ts`): tab order and labels,
  every stage and next step, the students bar, the header slot.
- **Browser** (`e2e/27-after-assigning.spec.ts`):
  - tab order and stages;
  - Live now in the header;
  - Release scores, then Results;
  - Edit dates;
  - the locked card's View questions and Duplicate to edit;
  - More › Duplicate;
  - Shift all dates;
  - phone width.

  Specs 15, 17, 18, 21 and 26 now use the results table for Open live view
  and Results, and the "Periods & results" tab name.
