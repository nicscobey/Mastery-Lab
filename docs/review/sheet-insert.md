# sheet-insert: click a value on a reference sheet to insert it

Queue batch 1 (`docs/queue.md`); roadmap "Click a value on a reference
sheet to insert it" (item 5 of 2026-12-09). Branch `sheet-insert`, from
`main` at 7a48c09 (builder-3 is live, so nothing else was needed). Not
pushed, not deployed.

## Migrations

None. This is all on the student's screen: the sheets, the calculator and
the windows already exist, and nothing new is stored.

**Can the database go first?** There's nothing to push; only the code
deploys.

## What's built

- **Clickable values.** On the periodic table, each element's box is a
  button that inserts its atomic mass. On the electronegativity sheet,
  each box inserts its value. Hovering shows a light highlight.
  - The value goes in as printed ("22.990", "3.16"). A bracketed mass
    number inserts the number: "[261]" → 261.
  - Boxes without a number aren't clickable: a dash ("–") or a bound
    (Fr's ">0.79").
  - The other three sheets (polyatomic ions, activity series, solubility)
    stay plain.
- **Into the calculator, at its cursor.**
  - If the calculator is closed, a click opens it with the value already
    in the line.
  - Right after =, a value starts a fresh line, like a typed digit
    (TI-84 style).
  - A click moves the typing to the calculator line, so the student can
    type × straight away.
- **"Inserted 22.990"** shows for 3 seconds in the sheet window's footer.
  Screen readers announce it.
- **A drag never inserts.** Pressing on a value and moving more than 6 px
  pans the sheet as before. Two-finger pinch still zooms.
- **Keyboard.**
  - Tab reaches the values once (one stop, not 118).
  - The arrow keys move around the table as it's drawn; Home and End go
    to the ends of a row.
  - Enter or Space inserts. Focus stays on the sheet, so the student can
    insert several values in a row.
  - The sheet pans to keep the focused value on screen.
  - Each value is read as "Magnesium, atomic mass 24.305. Insert into the
    calculator".
  - Arrow keys pan the sheet only when the sheet itself has focus, not a
    value. Alt+arrow still moves the window.
- **Everywhere the tools are:** test sittings, practice, Preview as
  student and the review preview, in full screen too.

Code:
- `lib/reference-sheets/values.ts`: which values, what's inserted, and
  arrow-key movement (unit tests);
- `valueBox` in `app/ui/reference-sheets/sheets.tsx`: where each value's
  box is drawn;
- `app/ui/student-tools/sheet-viewer.tsx`: the buttons over the drawing,
  the note and the keyboard;
- `calculator.tsx`: `CalculatorHandle.insert` and `initialLine`;
- `student-tools.tsx`: the wiring.

## Decisions

1. **Only the calculator for now.** The roadmap says "whichever box the
   student used last: the calculator or the answer box". Every question
   is multiple choice today, so the calculator is the only box. When typed
   answers come, the last-used box can be added in `insertValue`
   (`student-tools.tsx`).
2. **No new teacher setting.** The roadmap suggests "Students can click
   values on reference sheets", on by default. The values only go into the
   calculator, and the teacher already controls the calculator. **With the
   calculator off, the sheets stay plain** (nothing to insert into). That
   avoids a migration and a setting on three pages. If you still want a
   separate switch (calculator on but no clicking), it's a small follow-up.
3. **The whole element box is the button,** not just the number: a bigger
   target, especially zoomed out or on a phone.
4. **The value goes in exactly as printed** (precision and trailing zero
   kept), at the cursor, with nothing added around it. Insert only, never
   calculate: no "×" is added. If the cursor follows a number, the student
   adds the operator, as on a handheld.
5. **A click that opens the calculator focuses it; by keyboard, focus stays
   on the sheet.** Mouse users usually type the next operator; keyboard
   users can keep moving around the table and insert again.
6. **Not built (optional in the roadmap):** logging which values a student
   inserted. It would need a new event kind in the attempt log, an "ask
   first" change to stored attempt logs, so it's left for when you want it.

## Checks

- **Typecheck, lint, build:** pass.
- **Unit:** 341/341 (3 new: `lib/reference-sheets/test/values.test.ts`).
- **DB:** 311/311 (no changes).
- **Browser:** spec 20 in Chromium and WebKit, with a new test ("values
  into the calculator"):
  - click Na, × and Cl gives "22.990×35.453", with the note and the
    focus checked;
  - a drag from K inserts nothing;
  - Na, then →, focuses Mg; Enter inserts 24.305 on a fresh line after
    =, and focus stays on Mg;
  - electronegativity Cl inserts 3.16, and He has no button;
  - polyatomic ions has no values;
  - in full-screen Preview, clicking O inserts 15.999.
- **Full browser suite:**
  - Chromium: 235 passed, 2 failed (04 #26, a navigation timing out; 07,
    "This skill is shared" matched twice). Neither touches the sheets or
    the calculator, and both passed on a rerun (27/27).
  - WebKit (`.both` specs): 15/15.
- **`main` merged:** `main` hasn't moved since this branch started
  (7a48c09), so there was nothing to merge.
- **Not covered by a browser test:** a sheet with the calculator off
  showing no values. No fixture has sheets without the calculator; it's
  one condition in `student-tools.tsx` (`calculator === "off"`).

## Hand test

1. **As a student** (or Preview as student) on an assessment with the
   periodic table and a scientific calculator, open the periodic table.
   Hovering over an element shows a light highlight.
2. Click **Na**. The calculator opens with 22.990, and the sheet's footer
   says "Inserted 22.990" for a moment.
3. Press ×, then click **Cl**. The line reads 22.990×35.453. Press =.
4. Drag the sheet starting on an element. It moves; nothing is inserted.
5. Press Tab until a value is highlighted, then use the arrow keys. The
   highlight moves around the table the way it's drawn, and the sheet
   scrolls to keep it in view. Press Enter: the value goes in.
6. Zoom right out, then in. The highlight still lines up with each box.
7. On a phone-width window, open the periodic table and tap a mass. It
   goes into the calculator.
8. On an assessment with the calculator **off**, the periodic table has no
   highlights and nothing to click.
