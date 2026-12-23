// The class's Overview page (docs/class-overview-design.md; migration
// 20270425120000): the teacher's contact details and added dates, a student's
// page, and a linked parent's. Everything that limits a student or a parent
// runs as them, and fails closed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, practice, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('class-overview');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const day = (days) => at(days).slice(0, 10);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const mine = async (uid, course) => (await one(uid, 'select public.my_class_overview($1) as r', [course])).r;
const family = async (uid, student, course) => (await one(uid, 'select public.family_class_overview($1, $2) as r', [student, course])).r;
const setup = async (uid, course) => (await one(uid, 'select public.class_overview_setup($1) as r', [course])).r;
const reading = async (uid, student, course, kind, id) => (await one(uid, 'select public.family_reading($1, $2, $3, $4) as r', [student, course, kind, id])).r;
const saveDate = async (uid, unit, days, { id = null, title = 'Lab day', note = '' } = {}) =>
  (await one(uid, 'select public.save_course_date($1, $2, $3, $4, $5::jsonb) as id', [unit, id, title, note, JSON.stringify(days)])).id;
const saveContact = (uid, course, everywhere, { email = '', room = '', hours = '', url = null, note = '' } = {}) =>
  s.as(uid, 'select public.save_teacher_contact($1, $2, $3, $4, $5, $6, $7)', [course, everywhere, email, room, hours, url, note]);

/** The owner changes rows the app would refuse to (a quiz with no questions, a due date in the past). */
async function triggersOff(tables, change) {
  for (const t of tables) await s.owner(`alter table public.${t} disable trigger user`);
  try {
    await change();
  } finally {
    for (const t of tables) await s.owner(`alter table public.${t} enable trigger user`);
  }
}

async function linkParent(student, label = 'parent') {
  const parent = await createUser(s, label);
  const { r } = await one(student, 'select public.make_family_code() as r');
  assert.equal((await one(parent, 'select public.link_family_code($1) as r', [r.code])).r.status, 'linked');
  return parent;
}

/** A class with two periods and a current unit: two skills, graded and ungraded practice, a quiz on a different day in each period. */
async function classroom() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Honors Chemistry', ['Period 2', 'Period 3']);
  const [p2, p3] = c.periods;
  const unit = (await one(t, "select public.create_unit($1, 'Unit 4: Moles') as id", [c.courseId])).id;
  const later = (await one(t, "select public.create_unit($1, 'Unit 5: Gases') as id", [c.courseId])).id;
  await s.as(t, 'select public.set_current_unit($1, $2)', [c.courseId, unit]);
  const a = await createObjective(s, t, 10, 'Molar mass', c.courseId);
  const b = await createObjective(s, t, 10, 'Percent composition', c.courseId);
  const other = await createObjective(s, t, 10, 'Gas laws', c.courseId);
  const graded = await createPublishedReview(s, t, [a.objectiveId], 'Problem set', c.courseId);
  const study = await createPublishedReview(s, t, [a.objectiveId], 'Learning check', c.courseId);
  // Placed as the Units tab does it.
  await s.owner('update public.learning_objectives set unit_id = $1, position = 1 where id = $2', [unit, a.objectiveId]);
  await s.owner('update public.learning_objectives set unit_id = $1, position = 2 where id = $2', [unit, b.objectiveId]);
  await s.owner('update public.learning_objectives set unit_id = $1, position = 1 where id = $2', [later, other.objectiveId]);
  await s.owner('update public.activities set unit_id = $1, position = 1 where review_id = $2', [unit, graded]);
  await s.owner('update public.activities set unit_id = $1, position = 2 where review_id = $2', [unit, study]);
  const gradedIn2 = await createAssignment(s, t, { reviewId: graded, classId: p2.id });
  const studyIn2 = await createAssignment(s, t, { reviewId: study, classId: p2.id, mode: 'formative' });
  const kid = await enrollStudent(s, p2.code, 'kid');
  const friend = await enrollStudent(s, p3.code, 'friend');
  return { t, courseId: c.courseId, p2, p3, unit, later, a, b, graded, study, gradedIn2, studyIn2, kid, friend };
}

/** A quiz in the unit, open for a day, on its own day in each period. */
async function quiz(x, days) {
  const { id } = await one(x.t, 'select public.new_assessment($1, $2) as id', [x.courseId, x.unit]);
  await triggersOff(['assessments'], async () => {
    await s.owner("update public.assessments set title = 'Moles quiz', kind = 'quiz', status = 'published' where id = $1", [id]);
    for (const [period, n] of days) {
      await s.owner(
        `insert into public.assessment_assignments (teacher_id, assessment_id, class_id, opens_at, closes_at, graded) values ($1, $2, $3, $4, $5, false)`,
        [x.t, id, period, at(n), at(n + 0.5)],
      );
    }
  });
  return id;
}

test('contact details: the account email until they type one; one set for every class, or one class its own', async () => {
  const x = await classroom();
  const second = await createCourse(s, x.t, 'Algebra 2', ['Period 4']);
  const [{ email }] = await s.owner('select email from auth.users where id = $1', [x.t]);
  let c = (await mine(x.kid, x.courseId)).contact;
  assert.deepEqual([c.email, c.room, c.office_hours, c.booking_url, c.note_html], [email, '', '', null, '']);

  await saveContact(x.t, x.courseId, true, { email, room: 'Room 12', hours: 'Tuesdays', url: 'https://calendar.example/me', note: '<p>Hi</p>' });
  assert.equal((await s.owner('select email from public.teacher_contacts where teacher_id = $1', [x.t]))[0].email, null, "the account's own email isn't copied");
  c = (await mine(x.kid, x.courseId)).contact;
  assert.deepEqual([c.email, c.room, c.booking_url], [email, 'Room 12', 'https://calendar.example/me']);
  assert.equal((await setup(x.t, second.courseId)).contact.room, 'Room 12');

  // One class's own; the other keeps the shared ones.
  await saveContact(x.t, second.courseId, false, { email: 'me@school.example', room: 'Room 40' });
  assert.equal((await setup(x.t, second.courseId)).contact.room, 'Room 40');
  assert.equal((await setup(x.t, second.courseId)).everywhere, false);
  const back = await setup(x.t, x.courseId);
  assert.deepEqual([back.contact.room, back.everywhere, back.own_details], ['Room 12', true, ['Algebra 2']]);
  // All classes: replaces both.
  await saveContact(x.t, x.courseId, true, { email: '', room: 'Room 1' });
  assert.equal((await setup(x.t, second.courseId)).contact.room, 'Room 1');
  assert.equal((await mine(x.kid, x.courseId)).contact.email, null, 'an empty email is left off the page');
});

test('contact details: only the class\'s teacher, and only a real address and web address', async () => {
  const x = await classroom();
  const other = await createTeacher(s, admin);
  await rejects(saveContact(other, x.courseId, false, { room: 'Mine' }), '42501');
  await rejects(saveContact(x.kid, x.courseId, false, { room: 'Mine' }), '42501');
  await rejects(saveContact(x.t, x.courseId, null), '22023');
  await rejects(saveContact(x.t, x.courseId, true, { email: 'not an email' }), '22023');
  await rejects(saveContact(x.t, x.courseId, true, { url: 'javascript:alert(1)' }), '22023');
  await rejects(saveContact(x.t, x.courseId, true, { room: 'x'.repeat(81) }), '22023');
});

test('added dates: each student sees only their own period\'s day', async () => {
  const x = await classroom();
  const id = await saveDate(x.t, x.unit, [{ class_id: x.p2.id, on: day(3) }, { class_id: x.p3.id, on: day(4) }], { note: 'Closed-toe shoes' });
  const seen = async (uid) => (await mine(uid, x.courseId)).dates.filter((d) => d.kind === 'added').map((d) => [d.title, d.note, d.on]);
  assert.deepEqual(await seen(x.kid), [['Lab day', 'Closed-toe shoes', day(3)]]);
  assert.deepEqual(await seen(x.friend), [['Lab day', 'Closed-toe shoes', day(4)]]);
  assert.ok(!JSON.stringify(await mine(x.kid, x.courseId)).includes(day(4)));

  // Changed: Period 3 no longer has it.
  await saveDate(x.t, x.unit, [{ class_id: x.p2.id, on: day(5) }], { id, title: 'Lab day, moved' });
  assert.deepEqual(await seen(x.kid), [['Lab day, moved', '', day(5)]]);
  assert.deepEqual(await seen(x.friend), []);
  // Over: gone from the student's page, still on the teacher's.
  await saveDate(x.t, x.unit, [{ class_id: x.p2.id, on: day(-3) }], { id });
  assert.deepEqual(await seen(x.kid), []);
  assert.equal((await setup(x.t, x.courseId)).dates.length, 1);

  await s.as(x.t, 'select public.delete_course_date($1)', [id]);
  assert.equal((await setup(x.t, x.courseId)).dates.length, 0);
});

test('added dates: refused for anyone else, for another class\'s period, and when something is missing', async () => {
  const x = await classroom();
  const y = await classroom();
  const ok = [{ class_id: x.p2.id, on: day(3) }];
  await rejects(saveDate(y.t, x.unit, ok), '42501');
  await rejects(saveDate(x.kid, x.unit, ok), '42501');
  await rejects(saveDate(x.t, x.unit, [{ class_id: y.p2.id, on: day(3) }]), '42501');
  await rejects(saveDate(x.t, x.unit, []), '22023');
  await rejects(saveDate(x.t, x.unit, [...ok, ...ok]), '22023');
  await rejects(saveDate(x.t, x.unit, [{ class_id: x.p2.id, on: '2026-02-31' }]), '22023');
  await rejects(saveDate(x.t, x.unit, [{ class_id: 'x', on: day(1) }]), '22023');
  await rejects(saveDate(x.t, x.unit, ok, { title: '  ' }), '22023');
  const id = await saveDate(x.t, x.unit, ok);
  await rejects(saveDate(x.t, x.later, ok, { id }), '42501');
  await rejects(s.as(y.t, 'select public.delete_course_date($1)', [id]), '42501');
  await rejects(s.as(x.kid, 'select public.delete_course_date($1)', [id]), '42501');
  // The tables are the teacher's own.
  assert.equal((await s.as(x.t, 'select id from public.course_dates')).length, 1);
  for (const who of [x.kid, y.t]) {
    assert.equal((await s.as(who, 'select id from public.course_dates')).length, 0);
    assert.equal((await s.as(who, 'select date_id from public.course_date_periods')).length, 0);
    assert.equal((await s.as(who, 'select id from public.teacher_contacts')).length, 0);
  }
});

test('a student\'s page: the current unit, its quiz on their own day, all its skills, and what to study', async () => {
  const x = await classroom();
  await quiz(x, [[x.p2.id, 2], [x.p3.id, 3]]);
  for (const [title, from, to] of [['Week 1', -2, 2], ['Week 2', 5, 9]]) {
    const { id } = await one(x.t, "select public.new_unit_note($1, $2, null, 'heading', $3, null, null, null, null) as id", [x.courseId, x.unit, title]);
    await s.owner('update public.unit_notes set visible = true, starts_on = $2, ends_on = $3 where id = $1', [id, day(from), day(to)]);
  }
  const { id: guide } = await one(x.t, "select public.new_resource($1, $2, null, 'Study guide') as id", [x.courseId, x.unit]);
  await startAttempt(s, x.kid, x.gradedIn2);
  await practice(s, x.kid, x.gradedIn2, 2);

  let v = await mine(x.kid, x.courseId);
  assert.deepEqual([v.name, v.period, v.unit.title, v.unit.starts_on, v.unit.ends_on], ['Honors Chemistry', 'Period 2', 'Unit 4: Moles', day(-2), day(9)]);
  assert.deepEqual(v.objectives.map((o) => [o.title, o.status]), [['Molar mass', 'developing'], ['Percent composition', 'not_started']]);
  assert.deepEqual(v.dates.map((d) => [d.kind, d.title, d.at.slice(0, 10)]), [['quiz', 'Moles quiz', day(2)]]);
  assert.deepEqual((await mine(x.friend, x.courseId)).dates.map((d) => d.at.slice(0, 10)), [day(3)]);
  // Only the practice that isn't graded, and no draft reading.
  assert.deepEqual(v.study.map((r) => [r.kind, r.id, r.title]), [['practice', x.studyIn2, 'Learning check']]);
  assert.deepEqual((await mine(x.friend, x.courseId)).study, [], "not given to the friend's period");
  await s.as(x.t, 'select public.set_resource_visible($1, true)', [guide]);
  await s.as(x.t, 'select public.set_resource_pinned($1, true)', [guide]);
  v = await mine(x.kid, x.courseId);
  assert.deepEqual(v.study.map((r) => r.title), ['Learning check', 'Study guide']);
  assert.deepEqual(v.pinned.map((r) => r.title), ['Study guide']);
  assert.equal(v.syllabus, false);
});

test('a hidden current unit isn\'t named to students or parents, and its dates and skills stay hidden', async () => {
  const x = await classroom();
  await quiz(x, [[x.p2.id, 2]]);
  await saveDate(x.t, x.unit, [{ class_id: x.p2.id, on: day(3) }]);
  const parent = await linkParent(x.kid);
  await s.owner('update public.units set hidden = true where id = $1', [x.unit]);
  for (const v of [await mine(x.kid, x.courseId), await family(parent, x.kid, x.courseId)]) {
    assert.deepEqual([v.unit, v.dates, v.objectives, v.study], [null, [], [], []]);
    assert.ok(!JSON.stringify(v).includes('Moles'));
  }
  assert.equal((await setup(x.t, x.courseId)).unit.shown, false);
});

test('a student who isn\'t in the class, was removed, or whose period is archived gets nothing', async () => {
  const x = await classroom();
  const y = await classroom();
  assert.equal(await mine(y.kid, x.courseId), null);
  assert.equal(await mine(x.t, x.courseId), null);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p2.id, x.kid]);
  assert.equal(await mine(x.kid, x.courseId), null);
  await rejects(setup(y.t, x.courseId), '42501');
  await rejects(setup(x.friend, x.courseId), '42501');
});

test('a linked parent sees the same page with statuses, never a score; nobody else gets it', async () => {
  const x = await classroom();
  await quiz(x, [[x.p2.id, 2], [x.p3.id, 3]]);
  await startAttempt(s, x.kid, x.gradedIn2);
  await practice(s, x.kid, x.gradedIn2, 2);
  const parent = await linkParent(x.kid);
  const v = await family(parent, x.kid, x.courseId);
  assert.match(v.student, /^kid-/);
  assert.deepEqual(v.dates, (await mine(x.kid, x.courseId)).dates);
  assert.deepEqual(v.objectives, (await mine(x.kid, x.courseId)).objectives);
  assert.deepEqual(
    v.work.filter((w) => !w.upcoming).map((w) => [w.kind, w.title, w.state, w.started]).sort((p, q) => (p[1] < q[1] ? -1 : 1)),
    [['practice', 'Learning check', 'open', false], ['practice', 'Problem set', 'open', true]],
  );
  for (const word of ['score', 'grade', 'percent', 'pct', 'correct']) assert.ok(!JSON.stringify(v).includes(`"${word}`), word);

  assert.equal(await family(parent, x.friend, x.courseId), null, 'another student');
  const elsewhere = await classroom();
  assert.equal(await family(parent, x.kid, elsewhere.courseId), null, 'a class their student is not in');
  assert.equal(await family(x.kid, x.kid, x.courseId), null, 'the student is not their own parent');
  assert.equal(await family(await createUser(s, 'stranger'), x.kid, x.courseId), null);
  await rejects(s.as(parent, 'select private.student_work($1, $2::uuid[])', [x.kid, [x.p2.id]]), '42501');

  // Unlinked: nothing any more.
  await s.owner('delete from public.parent_links where parent_id = $1', [parent]);
  assert.equal(await family(parent, x.kid, x.courseId), null);
});

test('missing work: past due and not started; counted for the class list; excused work isn\'t', async () => {
  const x = await classroom();
  const parent = await linkParent(x.kid);
  const count = async () => (await one(parent, 'select public.parent_student_view($1) as v', [x.kid])).v.classes.map((c) => c.missing);
  const problemSet = async () => (await family(parent, x.kid, x.courseId)).work.find((w) => w.title === 'Problem set');
  assert.deepEqual(await count(), [0]);
  await triggersOff(['assignments'], async () => {
    await s.owner("update public.assignments set opens_at = now() - interval '3 days', due_at = now() - interval '1 day', original_due_at = now() - interval '1 day' where id = $1", [x.gradedIn2]);
  });
  assert.deepEqual(await count(), [1]);
  assert.deepEqual([(await problemSet()).state, (await problemSet()).started], ['past_due', false]);
  const [{ id: activity }] = await s.owner('select id from public.activities where review_id = $1', [x.graded]);
  await s.as(x.t, 'select public.set_work_excused($1, $2, true)', [activity, x.kid]);
  assert.deepEqual(await count(), [0]);
  assert.equal((await problemSet()).excused, true);
});

test('a parent\'s status for each kind of work is what the student\'s own page says', async () => {
  const x = await classroom();
  const parent = await linkParent(x.kid);
  const { id: lab } = await one(x.t, "select public.add_lab_activity($1, $2, 'titration') as id", [x.courseId, x.unit]);
  await s.as(x.t, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '2 days', true)", [lab, x.p2.id]);
  const { id: hand } = await one(x.t, "select public.new_hand_in($1, $2, null, 'Write-up') as id", [x.courseId, x.unit]);
  await s.as(x.t, "select public.assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '2 days')", [hand, x.p2.id]);
  const v = await family(parent, x.kid, x.courseId);
  assert.deepEqual(v.work.map((w) => w.kind).sort(), ['handin', 'lab', 'practice', 'practice']);
  assert.ok(v.work.every((w) => w.state === 'open' && !w.started));
  const own = await s.as(x.kid, 'select lab_assignment_id as id, effective_due_at as due from public.my_lab_assignments union all select hand_in_assignment_id, effective_due_at from public.my_hand_ins');
  for (const o of own) assert.equal(new Date(v.work.find((w) => w.id === o.id).due_at).getTime(), new Date(o.due).getTime());
  assert.deepEqual(v.dates.map((d) => [d.kind, d.lab_id]), [['lab', 'titration']]);
});

test('a parent reads the shown syllabus, resources and files of their student\'s class, and the files inside; nothing else', async () => {
  const x = await classroom();
  const parent = await linkParent(x.kid);
  const stranger = await linkParent((await classroom()).kid, 'elsewhere');
  const syllabus = async (uid) => (await one(uid, 'select public.family_syllabus($1, $2) as r', [x.kid, x.courseId])).r;
  await s.as(x.t, "select public.save_syllabus($1, '<p>Bring a pencil.</p>', 'Bring a pencil.')", [x.courseId]);
  assert.equal(await syllabus(parent), null, 'a draft');
  await s.as(x.t, 'select public.set_syllabus_options($1, true, null, null, null)', [x.courseId]);
  assert.deepEqual(await syllabus(parent), (await one(x.kid, 'select public.syllabus_of($1) as r', [x.courseId])).r, 'just what the student reads');
  assert.equal(await syllabus(stranger), null);
  await rejects(s.as(parent, 'select public.syllabus_of($1)', [x.courseId]), '42501');

  const { id: guide } = await one(x.t, "select public.new_resource($1, $2, null, 'Study guide') as id", [x.courseId, x.unit]);
  const sees = async (uid) => (await s.as(uid, "select private.can_see_content_item('resource', $1) as ok", [guide]))[0].ok;
  assert.equal(await reading(parent, x.kid, x.courseId, 'resource', guide), null, 'a draft');
  assert.equal(await sees(parent), false);
  await s.as(x.t, 'select public.set_resource_visible($1, true)', [guide]);
  assert.equal((await reading(parent, x.kid, x.courseId, 'resource', guide)).title, 'Study guide');
  assert.equal(await sees(parent), true);
  assert.equal(await sees(stranger), false);
  assert.equal(await reading(stranger, x.kid, x.courseId, 'resource', guide), null);
  assert.equal(await reading(parent, x.friend, x.courseId, 'resource', guide), null);
  assert.equal(await reading(parent, x.kid, x.courseId, 'assessment', guide), null);
  // The table itself stays shut, and so do questions and answers.
  assert.equal((await s.as(parent, 'select id from public.resources')).length, 0);
  assert.equal((await s.as(parent, "select private.can_see_content_item('review', $1) as ok", [x.graded]))[0].ok, false);
  // Hidden unit, or removed from the class: shut again.
  await s.owner('update public.units set hidden = true where id = $1', [x.unit]);
  assert.equal(await reading(parent, x.kid, x.courseId, 'resource', guide), null);
  assert.equal(await sees(parent), false);
  await s.owner('update public.units set hidden = false where id = $1', [x.unit]);
  assert.equal(await sees(parent), true);
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p2.id, x.kid]);
  assert.equal(await sees(parent), false);
  assert.equal(await syllabus(parent), null);
});

test('the teacher\'s tab says which days a period meets on, from the school calendar', async () => {
  const x = await classroom();
  assert.deepEqual((await setup(x.t, x.courseId)).day_of, {});
  const { id: cal } = await one(x.t, "select public.save_school_calendar('2026-27', 'google', 'c_school@group.calendar.google.com', 'America/Los_Angeles') as id");
  await s.as(x.t, 'select public.sync_school_calendar($1, $2::jsonb)', [cal, JSON.stringify([{ date: '2026-12-14', title: 'Day B' }, { date: '2026-12-15', title: 'Day A' }])]);
  const times = async (title, names) => {
    const { id } = await one(x.t, 'select id from public.day_types where school_calendar_id = $1 and title = $2', [cal, title]);
    const rows = names.map((period, i) => ({ period, starts_at: `${9 + i}:00`.padStart(5, '0'), ends_at: `${9 + i}:50`.padStart(5, '0') }));
    await s.as(x.t, 'select public.save_day_type_times($1, $2::jsonb)', [id, JSON.stringify(rows)]);
  };
  await times('Day A', ['Period 2', 'Period 3']);
  for (const p of [['Period 2', x.p2.id], ['Period 3', x.p3.id]]) {
    const { id } = await one(x.t, 'select id from public.school_periods where school_calendar_id = $1 and name = $2', [cal, p[0]]);
    await s.as(x.t, 'select public.link_school_period($1, $2)', [p[1], id]);
  }
  assert.deepEqual((await setup(x.t, x.courseId)).day_of, {}, 'one kind of day: nothing to tell apart');
  // Period 3 meets on both kinds of day.
  await times('Day B', ['Period 3']);
  assert.deepEqual((await setup(x.t, x.courseId)).day_of, { [x.p2.id]: 'Day A' });
});

test('the teacher\'s tab: every period\'s dates together, also while the unit is hidden; dates go with their unit', async () => {
  const x = await classroom();
  await quiz(x, [[x.p2.id, 2], [x.p3.id, 3]]);
  await saveDate(x.t, x.unit, [{ class_id: x.p2.id, on: day(3) }]);
  const v = await setup(x.t, x.courseId);
  assert.deepEqual(v.dates.map((d) => [d.kind, d.days.length]).sort(), [['added', 1], ['quiz', 2]]);
  assert.equal(v.everywhere, null, 'nothing typed yet');
  assert.deepEqual(v.objectives.map((o) => o.title), ['Molar mass', 'Percent composition']);
  assert.deepEqual(v.study.map((o) => o.title), ['Learning check']);
  await s.as(x.t, 'select public.set_current_unit($1, null)', [x.courseId]);
  assert.deepEqual([(await setup(x.t, x.courseId)).unit, (await setup(x.t, x.courseId)).dates], [null, []]);
  // No current unit: a student still gets the class's dates.
  assert.equal((await mine(x.kid, x.courseId)).dates.length, 2);
  await s.as(x.t, 'select public.delete_unit($1)', [x.unit]);
  assert.equal((await s.owner('select count(*)::int as n from public.course_dates where unit_id = $1', [x.unit]))[0].n, 0);
});
