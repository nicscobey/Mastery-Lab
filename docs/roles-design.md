# Roles: teacher, admin and parent (design, draft 2026-12-21)

Nic asked (Dec 21) to clarify teacher vs admin, and to add a **parent** role
that can see how their student is doing, "mimicking the access they would
get in Canvas". Written before any code. Every choice I made without Nic is
in **Decisions for Nic** at the end, with the alternatives.

## 1. What exists today

- Roles live in `public.user_roles` (`app_role`: `student`, `teacher`,
  `admin`). A person can hold several.
- **Student:** signs up, joins periods with a code.
- **Teacher:** needs an invite from an admin (`create_teacher_invite`,
  `redeem_teacher_invite`). Owns classes, periods and everything in them.
- **Admin:** today only invites teachers (`/invite`). Admins are also
  teachers in practice (Nic's account).

## 2. The three roles, clarified

| | Teacher | Admin | Parent |
|---|---|---|---|
| Who | A teacher at the school | The person who runs STEMwise for the school (often also a teacher) | A parent or guardian |
| Gets in by | Invite from an admin | Set up by Nic (by hand for now) | Pairing code from their student |
| Owns | Their own classes and content | Nothing extra | Nothing |
| Sees | Their own classes and students | The school's teachers and the list of classes (not students' work) | Only their linked students, read-only |
| Changes | Their own classes | Invites and removes teachers; the school calendar default; storage limits | Nothing but their own profile and links |

**Admin is a power on top of teacher, not a separate person:** an admin
with no classes sees an Admin page; an admin who teaches also sees their
classes, as now. The Admin page holds what's school-wide: **Teachers**
(invite, see invites waiting, remove), and later **School calendar** and
**Storage**. Admins don't see students' answers or grades in other
teachers' classes (FERPA "need to know"; Canvas admins can, but nothing in
STEMwise needs it yet).

## 3. Parents (modeled on Canvas's Observer)

**On screen they are "observers"** (Nic, Dec 24, 2026): a guardian or a tutor can be one
too. The code, the database and this document still say parent.

Canvas's Observer role, as schools describe it: observers see what their
linked student sees in the course (published content, due dates,
announcements, calendar), and, when linked to a student, that student's
grades and submissions; they **can't submit, take quizzes, or change
anything**, and can't see unpublished content or other students. Schools
can narrow it further. Sources: Canvas Community "What is the Observer
role?", district guides (Haverford, UCPS), UW-Madison and Colorado role
pages.

**A STEMwise parent sees, for each linked student, read-only:**

- **Home:** each class, what's due this week and next (with the student's
  word status: Not started, Done, Late, Missing), and the calendar view the
  student has.
- **Grades:** the class grade and each item's score **once released to the
  student** (the same release rules; never earlier than the student).
- **Skills:** each skill's level (Not started → Developing → Proficient).
- **Feedback:** the teacher's comments and marked-up hand-ins the student
  can see, and lab reports once handed in.
- **Class content:** the units and items the student can see (titles,
  instructions, dates, resources), opening read-only.

**Built Dec 23, 2026** (`docs/class-overview-design.md` §4): each class's Overview,
with the student's word statuses, its syllabus, readings and files. Grades:
built Dec 24, 2026 (`docs/grades-page-design.md`). Still to come: marked-up hand-ins and
lab reports.

**A parent never sees:** answer keys or the questions of an assessment
(only the score, as Canvas's quiz summaries), other students, anything
hidden or unpublished, the live view, unreleased scores, or the teacher's
private notes. **A parent can't:** start practice, take an assessment,
hand in, message, or change a setting.

**Changed Dec 24, 2026:** only the school office invites and links observers, and
students no longer make codes (`docs/observers-design.md`). What follows is how it was.

**Linking (as Canvas pairing codes):** the student opens **Profile ›
Family access › Make a family code** (6 characters, works once, for 7
days; making a new one stops the old one). On screen it's a "family code",
plainer than Canvas's "pairing code". The parent signs up at `/parent` (or signs in), enters the code,
and the student appears. A student sees who is linked and can't remove a
parent themselves (Canvas: only admins unlink); the **teacher** of any of
the student's periods sees "Family: 1 parent linked" on the student's page,
and an **admin** can remove a link. A parent can link several students
(siblings), and a student can have several parents.

## 4. How it's kept safe

- New role `parent`; new tables `parent_links (parent_id, student_id,
  created_at)` and `parent_family_codes (student_id, code_hash, expires_at,
  used_at, used_by)`, built in migrations `20270215120000` (enum values) and
  `20270215120100`. RLS on both: a parent or student reads only links they
  are in; nobody reads the codes table (only a hash is kept, like class
  join codes and teacher invites).
- **Parents never get table access to students' data.** Everything a
  parent sees comes from security definer functions that start with
  "is this caller a parent linked to this student?" and return only the
  released, student-visible fields. If the check can't be made, they
  return nothing (fail closed).
- Every parent function is tested **as a parent** (DB tests): linked vs
  not linked, a hidden item, an unreleased score, an archived class, a
  student removed from a period (the parent no longer sees that period),
  an expired or used code, a code guessed for someone else.
- Family codes: 6 characters from 32 letters and digits without look-alikes
  (about a billion), one use, 7 days, and the same guessing limit as class
  codes (5 wrong in 15 minutes, 20 a day), counted in the same log.
- A parent's role is added when their first code works; signing up as a
  parent is just signing up, then entering the code.

## 5. Build order

1. **Roles clarified:** the Admin page (Teachers: invite, waiting invites,
   remove), the nav shows Admin only to admins. No change to what teachers
   can do.
2. **Parent foundation:** migration (role, links, codes, functions), the
   student's Family access section, the parent sign-up / link page, DB
   tests as parent.
3. **Parent Home:** linked students, each with classes, due soon and
   statuses, released scores, skill levels.
4. **Parent item pages and feedback** (read-only item page, hand-in
   feedback, lab report).
5. **Teacher and admin views of links** (on the student's page; admin can
   remove).

Steps 1–3 are tonight's goal if time allows; none of it goes live without
Nic's "deploy".

## Decisions for Nic

1. **Parent access = what the student sees, read-only, plus released
   scores and feedback** (Canvas's linked observer). *Alternative:* a
   narrower "grades and due dates only" view like some districts' setting.
2. **Linking by a student's pairing code** (Canvas's way). *Alternatives:*
   the teacher invites the parent by email (more work for teachers); the
   school uploads a parent list (needs a roster import).
3. **Only admins remove a link** (Canvas). *Alternative:* the student can
   remove one (kinder to older students; risky for a parent's oversight).
4. **Admins don't see students' work in other teachers' classes.**
   *Alternative:* read-only access to every class (Canvas admins).
5. **Parents see scores only when the student does**, never earlier.
6. **No messaging for parents yet** (Canvas lets observers message
   teachers). It's on the roadmap.
