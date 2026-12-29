# Labs that can't save, new attempts, and smaller lab and quiz fixes (Dec 28, 2026)

**Live since Dec 28, `6a6083b8`.** Branch `claude/live-site-fixes-10`, on `claude/live-site-fixes-9`. No migration.

Work that could be lost:

1. **Leave lab said "Your progress is saved" when it wasn't.** It now saves what's waiting
   first, then says what's true: saved, still saving, or "Your latest work isn't saved yet",
   with the button reading Leave anyway. Closing the page then makes the browser ask first.
   A lesson's X does the same: it waits for the last save, and asks if it can't get through.
2. **Signed out during a lab or a lesson**, the page only said "trying again". The box from
   quizzes (live-site-fixes-9) now opens there too: the student signs in on the same page and
   the work saves. "Not now" leaves a note with Sign in beside the Menu. Handing in while
   signed out opens it as well.
3. **"Start a new attempt instead" ended the attempt in progress with one press.** It asks
   first, on the lab's page and on the "Your lab is ready" card. Also, reloading a lab opened
   that way started over yet again; now it comes back to the same attempt.

Smaller:

4. **Titration: "Spot on" while the flask was still colorless.** At exactly neutral (always a
   whole number of drops here) phenolphthalein hasn't turned. Salty now waits for the drop that
   turns it pink. The scoring rules are unchanged: full points are still within 0.20 mL.
5. **Titration: Enter after New trial** pressed New trial again. It's Salty's next line now.
6. **Titration: `\` closes the stopcock** right after using its slider too.
7. **A lesson left partway** still said "Start the lesson" on its page until a reload.
8. **"Clear answer" in a quiz** pushed everything below it down when it appeared. Its place is
   now kept.
9. **Titration, back after a finished pour:** Salty asked for the pour again, and called a right
   final reading a mistake. He now carries on from what comes after it.
10. **Late work in a class with no late policy** showed 0% on the student's Grades page with no
    reason. The row now says "You got 97.5%. Late work counts as 0 here until your teacher
    decides." Observers see it too. No grade changes.
11. **Lessons in a short window:** the button that goes on could be half under the voice bar. It
    now scrolls into view, with the answer above it when both fit.

Left alone: if a signed-in student's lab can't reach the server at the moment it's opened, it still runs unsaved,
with a note saying so (`docs/lab-attempts-design.md`).

Added after the retest:

12. **Closing or reloading a lesson with unsaved work** asked nothing, and the work was lost. The
    browser now asks first, as it does in a lab.
13. **A lab opened after the student's sign-in had ended** said "Loading the 3D lab…" for good.
    The labs' own files (the room's lighting numbers, the gloves) now load without a sign-in, and
    the lab asks the student to sign in, then opens their work. "Not now" runs it unsaved, with the note.
14. **A lesson's last explanation, signed out,** said to check the connection. It asks them to
    sign in, then sends it.

## Checked

`e2e/85-lab-saves.spec.ts` and `e2e/38-lab-saves.spec.ts` (new; the second is the
titration lab's, on the Mac only), `lib/test/attempt-sync.test.ts` (new), and a test in
`lib/labs/titration/test/guide.test.ts` that goes through every possible unknown, with two for coming back after the pour and for late work.

## Hand test

1. As a student, open the titration lab, turn Wi-Fi off, and put the goggles on. Menu > Leave
   lab says the work isn't saved. Turn Wi-Fi on: it changes to saved.
2. Reload the lab. On the "Your lab is ready" card, press "Start a new attempt instead", then
   Keep my attempt, then Carry on: you're where you were.
3. Titrate one drop at a time. Closed while colorless, Salty says nothing; the first pink drop
   gets "Spot on".
4. Start a lesson, press X, and its page offers "Pick up where you left off".
5. In a lesson, turn Wi-Fi off, press a tool, and reload the page: the browser asks before leaving.
