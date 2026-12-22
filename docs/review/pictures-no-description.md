# Review: `pictures-no-description`

Two roadmap items from "New ideas (2026-12-19): pictures in questions".
Branch from 6140837 (`canvas-units-import`'s merge of K1–K6 into the units
work, before U6's own changes), so it goes live after both of those lines.
No migration.

## What's built

1. **"Pictures without a description"**, so a teacher can find the pictures
   students using a screen reader can't hear.
   - **On the Units tab**: when the class's skills have such pictures, one
     folded amber line above the units: "10 pictures in 1 skill have no
     description". Opened, it explains why it matters and lists each skill
     with its count, each a link straight to the filtered skill.
   - **On a skill**: an amber chip next to Active / Drafts / Archived,
     "Pictures without a description (N)". It shows only when there are
     some (or the filter is on). On, the list shows only those questions,
     each keeping its usual number, with a line saying what to do. The
     status chips keep the filter, and "✕" turns it off.
   - Archived questions don't count. A picture whose description is only
     spaces counts as having none.
2. **Pictures in the assessment's quick "Write new" form**, as in the
   bank's editor: in the question and in the explanation, each with its
   description. Saving waits while a picture uploads, and says so. The
   pictures are stored before the question's formatting, as the bank does.

## Decisions

1. **No pictures in Write new's answer choices.** The quick form's choices
   are one-line fields. A choice with a picture is still made in the
   bank's editor (from the skill), as before.
2. **The Units notice is folded** and appears only when there's something
   to fix, so it doesn't crowd the page. It shows in every Units view,
   because the Skills chip switches without reloading the page.
3. **A skill link from the notice opens Drafts** when only drafts have
   undescribed pictures, so the list is never empty on arrival.
4. If a Write new question saves but its pictures don't, it says: "The
   question was added, but not its pictures: … Edit the question to add
   them again." The question stays (as the bank's editor does).

## Checks

- Typecheck, lint (changed files): pass.
- Unit tests: 668 of 668 pass (new: `undescribedCount`).
- DB: no change, so the DB suite isn't affected.
- Browser, spec 60 (Chromium): two new tests. Test 3: the Units notice,
  its link, the filtered skill (10 questions), Drafts keeping the filter,
  and turning it off. Test 4: Write new with a described picture; the
  stored picture is checked in the database. Spec 60: 9 of 9 pass (rerun after
  fixing a race in test 3: it now waits for the address after Active).
- Full browser suite (Chromium and WebKit), run once on `roadmap-dec20`
  (U6 with all four roadmap branches merged in): 467 passed, 4 failed,
  0 flaky, 18 skipped (the usual ones), in 2,686 s. None of the four is
  about this work:
  - Spec 18 (the live view) and spec 21 after it: the known "spec 18 under
    heavy load" flake. The database saved Lena's return to full screen at
    once, but the message to the teacher's live view came late, so her row
    still said "Away" after 5 seconds (the page's 20-second refresh catches
    up). Spec 21 needs her to have submitted in spec 18.
  - Spec 41 (lab speed), both labs at 20 frames a second instead of 30:
    the computer was busy (load average 35).
  - Rerun once (specs 18, 21 and 41): 40 passed, 0 failed.

## Hand test

1. In a class whose questions have pictures without descriptions (an
   imported Canvas course has many), open **Units**. Is the amber line
   above the units clear, and not in the way?
2. Open it and click a skill. The skill opens with only those questions.
   Open one and add descriptions.
3. Back on the skill, does the count go down? Click **✕** to see every
   question again.
4. Open an assessment → **Add questions › Write new**. Add a picture to the
   question and describe it; add one to the explanation. Save. Does the
   question show its pictures in the list and when you preview?
5. At phone width, are the chip and the notice readable?
