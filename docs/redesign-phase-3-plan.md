# Navigation redesign, phase 3: practice and skills move into the class

Status: **done, live 2026-12-07** (app merged into `main` first, then
migration 3 pushed to the hosted database).
Written 2026-12-06; all 9 decisions approved as recommended the same day
(table at the end). What the build found is under "Built" below.

Background: `docs/navigation-redesign.md` (what teachers see) and
`docs/navigation-redesign-tech.md` (tables, routes, phases). This plan
turns the phase 3 row of the tech doc's build phases into work items.

## Before phase 3 starts

1. **Phase 2 is live** (done 2026-12-06: migration 2 pushed to the hosted
   database, then `redesign-phase-2` merged into `main`).
2. Phase 3 branches from `main` after that merge.

## What phase 2 already did

Phase 2 took some phase 3 items early (decision 1 of the phase 2 plan):

- the skill page at `/classes/[class]/skills/[skill]` with statistics for
  this school year, Share with, Stop sharing and Copy to another class;
- `/question-bank/[skill]` redirects to the skill page;
- the statistics views and `copied_from_id`;
- the practice page offers only its own class's skills and periods
  (found by the browser tests).

The `not null` columns the tech doc lists for phase 3 are also done
already: `classes.course_id` in phase 1, `learning_objectives.course_id`
in phase 2. So **migration 3 is small** (below).

## What phase 3 does

### 1. A practice lives in its class

| New address | Today | What it shows |
|---|---|---|
| `/classes/[class]/practice/[practice]` | `/reviews/[practice]` | Content (title, skills in order), then one row per period with dates and progress, Apply to all periods, Assign to more periods |
| `…/practice/[practice]/edit` | `/reviews/[practice]/edit` | Title and description |
| `…/practice/[practice]/preview` | `/reviews/[practice]/preview` | Try it as a student |
| `…/practice/[practice]/periods/[period]` | `/reviews/[r]/classes/[c]` | One practice in one period |
| `…/periods/[period]/students/[student]` | `/reviews/[r]/classes/[c]/students/[s]` | One student's activity log |
| `/classes/[class]/practice/new` | `/reviews/new` | New practice (class known; unit from `?unit=`) |

The pages are moved, not rewritten. Changes on the way:

- breadcrumb **Class / Unit / Practice**, and the unit shown with a
  **Move to…** menu (the same action as on the Units tab);
- "Add a skill" lists the class's own and shared skills, with a link to
  the skill page to share one from another class;
- teacher wording: practice, skill, period (see §5).

### 2. Skill pages finish moving

| New address | Today |
|---|---|
| `/classes/[class]/skills/new` | `/question-bank/new` |
| `…/skills/[skill]/edit` | `/question-bank/[skill]/edit` |
| `…/skills/[skill]/questions/new` | `/question-bank/[skill]/questions/new` |
| `…/skills/[skill]/questions/[question]/edit` | `/question-bank/[skill]/questions/[q]/edit` |
| `/classes/[class]/skills/import` | `/question-bank/import` |

Because the class is in the address:

- saving returns to the skill page **in the class you came from** (today
  a shared skill edited from its second class lands in its home class);
- the "This skill is shared…" note names only the **other** classes;
- moving a question to another skill offers the skills in this class
  (decision 4);
- Canvas import puts new skills in this class, and lets you choose the
  unit.

### 3. Lists retired, old addresses redirect

The Reviews list and the Question Bank list go. Old addresses become small
redirect pages, kept for at least one school year (tech doc decision 11):

| Old | Goes to |
|---|---|
| `/reviews` | `/classes`; with one open class, its Units tab showing Practice |
| `/question-bank` | `/classes`; with one open class, its Units tab showing Skills |
| `/reviews/[r]…`, `/reviews/[r]/classes/[c]…` | the new practice addresses |
| `/question-bank/[s]/…` (edit, questions) | the new skill addresses, in the skill's home class |
| `/reviews/new`, `/question-bank/new`, `/question-bank/import` | the class choice: the only class, or My Classes with a note "Choose a class first" |
| `/assignments/[id]` (teacher) | the practice-in-a-period page (students unchanged) |

The Units tab learns `?show=practice|skills`, so the two list redirects
land on the right filter.

### 4. Sidebar and Home

- Teacher sidebar: **Home · My Classes** (this school year's open
  classes listed under it) **· Labs · Reports**. Reviews and Question
  Bank leave. Labs stays until labs move into units (phase 7, tech doc
  decision 12).
- "Dashboard" is renamed **Home**. Its class cards link to the class
  Overview; its practice links use the new addresses. The fuller Home
  (due this week, live now) is decision 1.
- Students: no change in phase 3.

### 5. Wording on the moved pages

Teacher screens still say "objective", "review" and "assignment" in
places: the practice page, the skill picker, the question editor, Canvas
import, the dashboard ("3 assignments are live"), and the period forms.
As each page moves:

- objective → **skill**; review → **practice**;
- the noun "assignment" → "given to Period 3", "periods", "live in 3
  periods" (the verb "assign" stays);
- error messages from the database that reach teachers are checked for the
  same words.

Students keep "assignment". Internal names stay.

### 6. Migration 3, and the deploy order

Migration 3 only **drops `create_objective(text, text, text)` and
`create_review(text, text)`**, the old versions migration 2 kept as
wrappers, and `private.default_course(uuid)`, which only those two used.
Nothing else in the database changes.

The order is the **reverse of phase 2**:

1. the app deploys first; it no longer calls the old functions;
2. then you push migration 3.

If the migration went first, the live app's "New skill" and "New practice"
would break until the deploy. The catalog test's function list shrinks by
two.

### 7. Code paths

- `lib/paths.ts` gets `practicePath`, `practicePeriodPath`, `skillEditPath`
  and so on, and every link and `revalidatePath` uses them. The search for
  `"/reviews`, `` `/reviews ``, `"/question-bank` and `/assignments/` should
  find only the redirect stubs when done.
- Server actions revalidate `/classes/[class]` (layout) instead of the old
  list pages.

## Testing

- **Browser tests** (the Playwright suite added in phase 2,
  `npm run test:e2e`): every old address redirects to the right new one;
  practice pages under the class (period rows, add a skill, assign to a
  period, preview); skill edit and question pages return to the class you
  came from; the sidebar; Units `?show=` filters. The seed already has the
  data.
- **DB tests:** the catalog test after migration 3; the existing tests that
  call the old signatures switch to the new ones first (fixtures already
  can).
- **Unit tests** for any new path or label helpers.
- A wording scan of teacher screens for objective, review, assignment and
  the words CLAUDE.md bans.

## Suggested order of work (commits)

1. Paths helpers and the Units `?show=` filter.
2. Practice pages moved (with the period pages and student log), old
   addresses redirecting.
3. Skill edit, question and import pages moved, old addresses redirecting.
4. Lists retired, sidebar and Home rename.
5. Wording pass and browser tests.
6. Migration 3 (shown to you first; pushed only after the app is live).

## Built (2026-12-06)

- **Addresses:** practice at `/classes/[class]/practice/…` (page, edit,
  preview, period, one student's log), skills at
  `/classes/[class]/skills/…` (edit, new question, edit question, import).
  Every old `/reviews/…` and `/question-bank/…` address redirects; teachers
  on `/assignments/[id]` go to the practice's period page. With several
  classes, the old lists and "new" links go to My Classes, which says
  "Choose a class first".
- **Bug found and fixed:** a period's "Add skills" offered skills from the
  teacher's other classes, which the database then refused. It now offers
  only this class's own and shared skills.
- **Migration 3:** `20261209120000_mastery_lab_drop_old_create.sql`,
  approved 2026-12-07; applied to the hosted database on 2026-12-07, after
  the phase 3 app was live.
- **DB tests** no longer call the old signatures (the fixtures pick the
  class themselves), so they pass with or without migration 3. The catalog
  test's function list drops the two duplicates when migration 3 is added.
- **Browser tests:** `e2e/07-phase3.spec.ts` covers the moved pages and the
  redirects; `e2e/04-create.spec.ts` was rewritten for the new "new" links.
- **Not changed:** student pages still say "your teacher assigns a review"
  in one place; students are phase 6.

## Not in phase 3

Students tab, one student, Manage periods (phase 4); Grades tab (5);
student pages (6); labs in units (7); tests (8); Copy a unit, Copy this
class for next year (9).

## Decisions (approved)

All 9 approved as recommended (2026-12-06).

| # | Question | Options | Recommendation |
|---|---|---|---|
| 1 | **Home in phase 3.** Rename only, or build the new Home (needs attention, due this week, live now, class cards) now? | a) rename and fix links now; full Home later, with the student Home in phase 6. b) full Home now | **a.** Phase 3 is already the biggest move of pages. The current dashboard keeps working under the new name. |
| 2 | **Labs in the teacher sidebar** until labs move into units | a) keep "Labs" until phase 7. b) remove now | **a.** Otherwise teachers lose the labs dashboard before its parts have a new place. |
| 3 | **Old period address** `/classes/[period]` | a) keep redirecting to the period page until the Students tab exists (phase 4), then to `Students?period=`. b) Overview `?period=` now | **a.** The period page has the join code and roster, which have no other home until phase 4. |
| 4 | **Moving a question to another skill** | a) only skills in the same class (own and shared). b) any of the teacher's skills | **a.** It matches "content lives in the class", and a question moving into another class's skill would surprise that class's statistics. |
| 5 | **Archived practice and skills on the Units tab** | a) hidden, with "Show archived (N)". b) shown inline with an Archived label (today) | **a.** Units get cluttered over a year; archived items are rarely needed. |
| 6 | **The practice page's unit** | a) breadcrumb plus a Move to… menu on the page. b) breadcrumb only (move on the Units tab) | **a.** Teachers often decide the unit while building the practice. |
| 7 | **Migration 3 timing** | a) push it right after the phase 3 app deploy. b) wait a week | **a**, after one check that no live code calls the old functions (a search of the deployed commit). |
| 8 | **Redirects for `/reviews` and `/question-bank`** with several classes | a) My Classes. b) the most recently opened class | **a.** It's predictable, and "most recent" needs tracking we don't have. |
| 9 | **Copy a practice to another class** (asked for by the split in phase 2) | a) later, with Copy a unit (phase 9). b) now | **a.** Duplicate within the class works today; cross-class copy needs its skills shared or copied, which Copy a unit already has to solve. |
