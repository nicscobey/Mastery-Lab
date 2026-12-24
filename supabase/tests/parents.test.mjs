// Parents (docs/roles-design.md §3–4; migrations 20270215120000 and
// 20270215120100): links, and what a linked parent can see. Who makes them:
// observers.test.mjs.
// Every check that limits a parent runs as the parent, and fails closed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver, practice, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('parents');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const link = (parent, student) => linkObserver(s, parent, student);
const view = async (parent, student) => (await one(parent, 'select public.parent_student_view($1) as v', [student])).v;

/** A teacher with a class of one period, a student in it with practice due tomorrow and some answers, and a parent account. */
async function family() {
  const teacher = await createTeacher(s, admin);
  const c = await createCourse(s, teacher, 'Chemistry', ['Period 2']);
  const skill = await createObjective(s, teacher, 10, 'Moles', c.courseId);
  const review = await createPublishedReview(s, teacher, [skill.objectiveId], 'Moles practice', c.courseId);
  const assignment = await createAssignment(s, teacher, { reviewId: review, classId: c.periods[0].id });
  const student = await enrollStudent(s, c.periods[0].code, 'kid');
  await startAttempt(s, student, assignment);
  await practice(s, student, assignment, 3);
  const parent = await createUser(s, 'parent');
  return { teacher, c, skill, assignment, student, parent };
}

test('a student can no longer make a code, and one made before does nothing', async () => {
  const f = await family();
  await rejects(s.as(f.student, 'select public.make_family_code()'), '42501');
  await rejects(s.as(f.parent, "select public.link_family_code('ABCDEF')"), '42501');
});

test('a linked parent sees the classes, what is due and skill levels; nothing about anyone else', async () => {
  const f = await family();
  await link(f.parent, f.student);
  const v = await view(f.parent, f.student);
  assert.deepEqual(v.classes.map((c) => [c.course, c.period]), [['Chemistry', 'Period 2']]);
  assert.match(v.classes[0].teacher, /^teacher-/);
  assert.deepEqual(v.due.map((d) => [d.kind, d.title]), [['practice', 'Moles practice']]);
  assert.deepEqual(v.skills.map((x) => [x.skill, x.status]), [['Moles', 'developing']]);
  // No scores, answers or other students anywhere in it.
  const text = JSON.stringify(v);
  for (const word of ['correct', 'score', 'grade', 'answer', 'is_mastered']) assert.ok(!text.includes(word), word);

  const students = (await one(f.parent, 'select public.my_linked_students() as r')).r;
  assert.deepEqual(students.map((x) => x.id), [f.student]);
});

test('fail closed: not linked, not a parent, or a classmate gets nothing; tables stay shut', async () => {
  const f = await family();
  const classmate = await enrollStudent(s, f.c.periods[0].code, 'classmate');
  await link(f.parent, f.student);
  // Linked to one student, asking about another.
  assert.equal(await view(f.parent, classmate), null);
  // A stranger, a classmate, the teacher (not linked), a null id.
  const stranger = await createUser(s, 'stranger');
  assert.equal(await view(stranger, f.student), null);
  assert.equal(await view(classmate, f.student), null);
  assert.equal(await view(f.teacher, f.student), null);
  assert.equal(await view(f.parent, null), null);
  // A parent role without a link to this student (granted by hand) still sees nothing.
  await s.owner(`insert into public.user_roles (user_id, role) values ($1, 'parent')`, [stranger]);
  assert.equal(await view(stranger, f.student), null);
  assert.deepEqual((await one(stranger, 'select public.my_linked_students() as r')).r, []);

  // As the parent, the student's own tables show nothing.
  for (const table of ['question_responses', 'objective_mastery', 'assignment_progress', 'practice_attempts', 'class_enrollments']) {
    const rows = await s.as(f.parent, `select 1 from public.${table} where student_id = $1`, [f.student]);
    assert.equal(rows.length, 0, table);
  }
  const skills = await s.as(f.parent, 'select 1 from public.student_skill_status where student_id = $1', [f.student]);
  assert.equal(skills.length, 0, 'skill status view');
  // Codes can't be read at all; links only by the people in them.
  await rejects(s.as(f.student, 'select 1 from public.parent_family_codes'), '42501');
  assert.equal((await s.as(f.parent, 'select 1 from public.parent_links')).length, 1);
  assert.equal((await s.as(f.student, 'select 1 from public.parent_links')).length, 1);
  assert.equal((await s.as(classmate, 'select 1 from public.parent_links')).length, 0);
  // Nobody writes the tables directly.
  await rejects(s.as(f.parent, 'insert into public.parent_links (parent_id, student_id) values ($1, $2)', [f.parent, classmate]), '42501');
});

test('what the student can no longer see, the parent can no longer see: a removed period, an archived class, hidden practice', async () => {
  const f = await family();
  await link(f.parent, f.student);
  // Practice that hasn't opened yet doesn't show.
  const later = await createObjective(s, f.teacher, 10, 'Gases', f.c.courseId);
  const review = await createPublishedReview(s, f.teacher, [later.objectiveId], 'Gas laws practice', f.c.courseId);
  await s.as(f.teacher, `select public.create_assignment($1, $2, 'graded', now() + interval '2 days', now() + interval '3 days', 10)`, [review, f.c.periods[0].id]);
  assert.deepEqual((await view(f.parent, f.student)).due.map((d) => d.title), ['Moles practice']);

  // The teacher removes the student from the period: no class, nothing due, no skills.
  await s.as(f.teacher, 'select public.remove_student($1, $2)', [f.c.periods[0].id, f.student]);
  const v = await view(f.parent, f.student);
  assert.deepEqual(v.classes, []);
  assert.deepEqual(v.due, []);
  assert.deepEqual(v.skills, []);
});

test('archived class: gone from the parent view', async () => {
  const teacher = await createTeacher(s, admin);
  const c = await createCourse(s, teacher, 'Biology', ['Period 4']);
  const student = await enrollStudent(s, c.periods[0].code, 'kid');
  const parent = await createUser(s, 'parent');
  await link(parent, student);
  assert.equal((await view(parent, student)).classes.length, 1);
  await s.as(teacher, 'select public.archive_class($1)', [c.periods[0].id]);
  const v = await view(parent, student);
  assert.deepEqual(v.classes, []);
  assert.deepEqual(v.due, []);
});

test('teachers see who is linked to their own students only; only an admin removes a link, and then the parent sees nothing', async () => {
  const f = await family();
  await link(f.parent, f.student);
  const names = (await one(f.teacher, 'select public.student_parents($1) as r', [f.student])).r;
  assert.deepEqual(names.map((p) => p.name.split('-')[0]), ['parent']);
  // Another teacher, the student, the parent: nothing.
  const other = await createTeacher(s, admin);
  assert.equal((await one(other, 'select public.student_parents($1) as r', [f.student])).r, null);
  await rejects(s.as(f.student, 'select public.student_parents($1)', [f.student]), '42501');
  await rejects(s.as(f.parent, 'select public.student_parents($1)', [f.student]), '42501');

  // Removing: the teacher, the student and the parent can't; an admin can.
  for (const who of [f.teacher, f.student, f.parent]) {
    await rejects(s.as(who, 'select public.remove_parent_link($1, $2)', [f.parent, f.student]), '42501');
  }
  await s.as(admin, 'select public.remove_parent_link($1, $2)', [f.parent, f.student]);
  assert.equal(await view(f.parent, f.student), null);
  assert.deepEqual((await one(f.parent, 'select public.my_linked_students() as r')).r, []);
  await rejects(s.as(admin, 'select public.remove_parent_link($1, $2)', [f.parent, f.student]), 'P0002');
  assert.deepEqual((await one(f.teacher, 'select public.student_parents($1) as r', [f.student])).r, []);
});
