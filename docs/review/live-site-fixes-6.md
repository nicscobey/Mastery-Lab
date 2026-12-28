# Two small fixes from the live site (Dec 27, 2026)

**Live since Dec 27, `853e00e1`.** Branch `claude/live-site-fixes-6`, on main (cc63a395). No migration, no
scoring change.

1. **Materials: archiving a practice together with its skills.** A skill listed above the
   practice failed with "This skill is used by a published practice, so it can't be
   archived", and worked the second time. The practice is archived first now, whatever
   the list's order. Bringing them back goes the other way: the skills first. A skill a
   period is practicing still can't be archived, and the message says so.
2. **See as a student, on work in a hidden unit** opened "This page could not be found" for a
   practice, and the class's Units for other work, with no reason. The teacher's page
   stays, and beside the button it says that the unit is hidden, and to show it first. For
   a unit that shows on a date, that it shows on a later date.

## Checked

`e2e/90-materials.both.spec.ts`, tests 14 and 15. Both fail without the fixes.

## Hand test

1. In Materials press Select, tick a practice that isn't assigned and its skills, then Archive. All of them go,
   with no message about a skill.
2. Put a practice in a hidden unit, open it and press See as a student. It says the unit is
   hidden.
