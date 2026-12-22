# Review: the Units view is set by the teacher

Branch `claude/project-thread-8dsdh4`, from `main` (1fb682b).

Nic, Dec 22: the List / Week by week view on the Units page "should be set
by the teacher, and the course defaults should default to making that the
only available view for students."

## What's built

- **Class settings › Units** already had "Students see units as: List /
  Week by week". Students could always switch away from it. Now the
  teacher's choice is the only view they get.
- **New setting under it: "Let students switch views"**, off by default.
  A line below says what students get now ("Students only see List." or
  "Students start in List and can change to Week by week.").
- **Student class page:** the "View: List | Week by week" switch shows only
  when the class allows it. Otherwise an old link or an address with
  `?view=week` still gives the class's view.

### Database (one migration, adds only)

`20270220120000_mastery_lab_unit_view_switch.sql`:

- `courses.student_unit_view_switch boolean not null default false`.
- `set_student_unit_view_switch(course, allowed)`: security definer,
  `search_path = ''`, teacher role, the caller's own class only. Execute
  granted to authenticated only; no direct update on `courses`.

**The database must go live before the code** (the new pages read the
column), and can: nothing old reads it.

The gradebook branch's migrations (20270219…) are numbered before this one.
Neither needs the other. If this branch goes live first, `db push` will ask
for `--include-all` when the gradebook ones follow.

The migration is **not yet on this Mac's local (hand-test) database**: the
gradebook branch hasn't applied its own there, and one unknown migration
would stop its `supabase migration up`. Before a hand test on this Mac, run
`npx supabase migration up --local` from this branch.

## Decisions (please look)

1. **Existing classes change too.** New columns normally keep today's
   behavior; here the request was a new default, so students in every class
   lose the switch at deploy until a teacher turns it on. No view choice is
   lost: it was never stored for students.
2. **The teacher's own Units tab keeps both views** and still opens in List,
   because typing and exact ordering are done in List.
3. **It's a layout setting, not a lock.** Both views show the same items, so
   the page applies it; nothing hidden depends on it.
4. No restyling: new looks for the Units page are still being chosen.

## Checks

- Typecheck, lint: pass. Unit tests: 800 pass, 0 fail (1 new).
- DB tests for this setting and the catalog: 17 pass, 0 fail (1 new: off for
  a new class; a student, an outsider or another teacher can't change it).
- Browser spec 77 on this Mac, Chromium and WebKit: 9 passed, 0 failed.
- Full cloud checks on the code commit: every job green. "Full suite (cloud,
  without the Mac-only tests): 501 passed, 0 failed, 0 flaky, 18 skipped, 0
  didn't run."
  https://github.com/nicscobey/mastery-lab/actions/runs/51161714131
- Not run: the Mac-only tests (3D labs, photo hand-ins in WebKit). This
  branch doesn't touch them; they're still needed before a deploy.

## Hand test

1. Class settings → **Units**. "Students see units as" is List, "Let
   students switch views" is off, and the line below says "Students only
   see List." Is it clear?
2. As a student in that class: the units are a list, with no View switch.
3. Back in settings, pick **Week by week**. Refresh the student's page: week
   rows, still no switch.
4. Turn on **Let students switch views**. Refresh the student's page: the
   View switch is there and works both ways.
5. Put both settings back.
