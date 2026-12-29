# Finding your way: review (Dec 28, 2026)

Branch `claude/wayfinding`, on `claude/library-test-drafts` (c6407c8e). How it works:
`docs/wayfinding-design.md`. No migration, no scoring change, nothing new kept on the server.
**Live since Dec 28, `6a6083b8`.** Nic chose options 1, 2, 3 and 5 on Dec 27, and said yes to going live on Dec 28.

## Decisions I made

1. **The class's name left the page headings.** With the strip above every page it said the same
   thing twice and took a second row. A class's Grades page is now headed "Grades".
2. **Path lines are gone** ("Class / Units / Practice"). The strip and the way back do their job.
   The Unit box and Find stay where they were.
3. **On a student's work, "← Unit 2" is now the page they came from**, such as "← Home". Straight in,
   it's still the unit.
4. **Next and Previous don't add to the way back.** After five students, one press returns to the list.
5. **Grading and quizzes under way have no strip.** The grading bar now names the class, and its way
   back is the page you came from, not always Results.
6. **The menu and tabs start over**, so their pages show no way back.
7. **"Activity log for Lena" is now "Lena's answers: Moles practice"**, so it doesn't look like Lena's
   own page in a browser tab or in Recent.
8. **Recent is kept in the browser and cleared at sign-out**, because the names of pages can be
   students' names and school computers are shared.
9. **Recent leaves out the page you're on**, and lists eight.
10. **A tab left open belongs to whoever is signed in now.** If someone else signs in from another tab,
    the old tab loads whole as theirs on its next page, and keeps nothing under the first person's name.

## Hand test

1. As a teacher, open Home, then See all under Needs attention, then a student, then a piece of
   work. The class's tabs are on every page, and the link at the top says the page before.
2. Press it. You're back at the same place on the page.
3. In Grades choose a period, scroll down, open a student, press Next student twice, then the way
   back. The period is still chosen.
4. Open a hand-in to grade from Home. The bar names the class, and the way back says Home.
5. Open three browser tabs on three students. Each says whose it is.
6. Press Recent in the menu and open something from it.
7. On a phone, open a class. Press the button beside its name for the tabs, and the menu for Recent.
8. Sign out and in as someone else. Recent is empty.
9. As a student, open work from Home and then from Unit work. The way back says which.
10. As an observer, open a class and a score. The student's name stays at the top, the class's tabs under it.
