# Many schools

Several schools use one STEMwise, each with its own admins, teachers, name, color,
calendar and choices. This is how it's built. What was decided, the checks and the
hand test are in `docs/review/many-schools.md`.

Today there is one real school. Everything that was there before belongs to it, and
looks and works the same.

## 1. The words

| Word | What it is |
| --- | --- |
| School | A row in `schools`: name, short name, color, logo, sign-in address, time zone, choices. |
| The school in use | Where someone is working right now. For nearly everyone, their only one. |
| STEMwise staff | Adds and looks after schools. Not a role at a school, and never sees students. |
| Practice school | For trying things. Opens right away and doesn't count as a real school. |

A **district admin**, between a school and STEMwise, isn't built. It waits for a district to ask.

## 2. Who is where

`school_members` says who is at which school, and whether they teach there or are an admin
there. `user_roles` stays as it was: it says someone *can* be a teacher or an admin, and
`school_members` says *where*. So an admin at one school who only teaches at another is only a
teacher there.

- Teachers and admins join by invitation, at the school that invited them.
- Students are at the school of every class they join. So are the people who follow them.
- Office staff and observers' invitations belong to a school.
- While there is one real, open school, everyone who signs up is on its list
  (`private.only_school()`). Being on a list with nothing to do there doesn't count as being
  at the school (`private.active_schools()`).

## 3. What someone sees

- **Teachers and admins** see one school at a time: `private.my_school()`. The "Schools" menu
  changes it, with a full page load, so nothing from the other school stays on screen.
- **Students and observers** see all their classes and students together. There is nothing
  to change. An observer with students at different schools sees the school under each name.
- A teacher's link to a class at their other school says which school it's at, with a button
  to go there (`class_elsewhere`).

**The rule for new work.** A class has a school (`courses.school_id`), and everything in a
class follows it. A new function that answers for "the school" starts from
`private.my_school()`, never from every row. A new table that's about a school, and not about
a class, has a `school_id`. `supabase/tests/schools-isolation*.test.mjs` calls every function with the
ids of another school and fails if one answers, changes something, or says it exists. A new
function is in that test by itself.

Attendance and conduct: a class's records follow the class's school, and a conduct report from
outside class says its school (`conduct_reports.school_id`; it must be given for a student at two
schools). What comes in from Blackbaud has to fill it. An observer sees neither for a school that's
turned off or has observers off; the student still sees theirs. Only the office of a school the student
is at can say who an observer is to them. For a student at two schools, the newest answer counts at both.

## 4. A school's look

Admin › Your school › Name and look. A name, a short name for phones, a logo and one color.

- The color takes the place of navy on every page (`--color-navy`; never write `#003260`
  in the app). It's saved as picked, and made darker on screen until white words stand out
  at least 7 to 1. The browser remembers it, so a page doesn't start out navy.
- Red, green and yellow messages keep their own colors at every school.
- Observers keep STEMwise's navy, since the students they follow can be at different schools.
- The browser makes the logo a PNG of 256 pixels before it's sent.
- A school with no logo and no color keeps STEMwise's S.
- `/at/<address>` is a school's own sign-in page. `/login` works for everyone.

## 5. One calendar for the school

Teachers each keep their own calendar, as before. An admin can set up one for the whole
school, or start from one a teacher made.

Every teacher's calendar then follows it (`school_calendars.from_id`): the same days, day
types and bell times, kept the same by the database. A teacher can still mark a day off for
their own classes, and still says yes before their due times move. When the school stops
having one calendar, each teacher keeps a copy as it was.

## 6. Choices for classes

Late work, how the class did, test questions after a class closes, and stars. For each: what
new classes start with, and "Teachers can change it" or "Same for every class".

- "Teachers can change it" changes nothing in classes that already exist.
- "Same for every class" changes this year's open classes, after showing which ones. Their
  teachers are told in News, and the setting shows as the school's. One Undo, for a day.
- Closed classes and past years never change.
- Late work: "No credit until the teacher changes it" is the same as having no late rule,
  which is how a new class starts today.

Two are for the whole school: whether there are observers, and whether teachers can make
classes. Only admins make classes until an admin changes that.

## 7. STEMwise staff

`/staff`, always in STEMwise's navy. `stemwise_staff` lists them; the first is the oldest
admin when the migration runs. Being staff gives nothing at any school.

Staff see schools, their admins, how many people and classes there are, and the space files
take. **Never a student's name, work or grade.**

- **Add a school** makes an empty one and emails no one. It opens when its signed privacy
  agreement is in and its first admin has joined. Until then no student can be added.
- **Invite an admin** gives a message with a code to send. An admin invited to a second
  school is an admin only there.
- **Turn a school off:** nobody there can sign in, and nothing is deleted. Someone who also
  teaches, studies or works at another school keeps that one.
- **Problems and ideas:** what a school's admin sends on. Staff see the words, never who
  wrote them, their picture, or the ids in the page's address.
- **Record:** every change staff make. No one can edit it.

## 8. Not built

See `docs/roadmap.md`: letting staff look inside a school with an admin's yes, sending a
school everything that's theirs when it leaves, and district admins.
