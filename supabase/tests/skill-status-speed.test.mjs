// student_skill_status, fast (20261229130000_mastery_lab_skill_status_speed.sql):
// the same rows as the old definition for every caller, and a filter on the
// student or the class now reaches the tables (no whole-view work).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, practice,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('skill-status-speed');
  admin = await createAdmin(s);
  // The old definition, word for word from the migration that made it, beside the new one.
  const sql = readFileSync(new URL('../migrations/20261210120000_mastery_lab_students.sql', import.meta.url), 'utf8');
  const old = /create view public\.student_skill_status\n([\s\S]*?\n {4}on p\.course_id = an\.course_id and p\.student_id = an\.student_id and p\.objective_id = an\.objective_id;)/.exec(sql);
  assert.ok(old, 'found the old definition');
  await s.owner(`create view public.student_skill_status_old\n${old[1]}`);
  await s.owner('grant select on public.student_skill_status_old to authenticated');
});
after(async () => {
  await s.owner('drop view if exists public.student_skill_status_old');
  await s.close();
});

const COLS = 'course_id, student_id, objective_id, status, answers, last10_answers, last10_correct, last_answered_at';
const ORDER = 'order by course_id, student_id, objective_id';
/** Old and new, as `viewer` (null: the owner, no read rules), with the same filter. */
async function both(viewer, where = 'true', params = []) {
  const run = (view) => (viewer
    ? s.as(viewer, `select ${COLS} from public.${view} where ${where} ${ORDER}`, params)
    : s.owner(`select ${COLS} from public.${view} where ${where} ${ORDER}`, params));
  return { old: await run('student_skill_status_old'), now: await run('student_skill_status') };
}

// Two classes. Chem has periods P1 and P2: Ada answers 12 on skill A (2 wrong,
// then 10 right: proficient) and 3 wrong on B; Bo answers 4 on A in P2;
// Cy answers then is removed. Ada is also in Bio, with answers there.
async function setup() {
  const t = await createTeacher(s, admin);
  const chem = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const bio = await createCourse(s, t, 'Bio', ['P3']);
  const [p1, p2] = chem.periods;
  const ada = await enrollStudent(s, p1.code);
  const bo = await enrollStudent(s, p2.code);
  const cy = await enrollStudent(s, p1.code);
  await s.as(ada, 'select public.join_class($1)', [bio.periods[0].code]);
  const skill = async (course, name) => (await createObjective(s, t, 10, name, course.courseId)).objectiveId;
  const [a, b, g] = [await skill(chem, 'Molar mass'), await skill(chem, 'Mole ratios'), await skill(bio, 'Cells')];
  const assign = async (course, period, obj, name) =>
    createAssignment(s, t, { reviewId: await createPublishedReview(s, t, [obj], name, course.courseId), classId: period.id, mode: 'formative' });
  const a1 = await assign(chem, p1, a, 'A1');
  const b1 = await assign(chem, p1, b, 'B1');
  const a2 = await assign(chem, p2, a, 'A2');
  const g3 = await assign(bio, bio.periods[0], g, 'G3');
  await practice(s, ada, a1, 12, (i) => i >= 2);
  await practice(s, ada, b1, 3, false);
  await practice(s, bo, a2, 4, (i) => i % 2 === 0);
  await practice(s, cy, a1, 2, true);
  await practice(s, ada, g3, 11, true);
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, cy]);
  return { t, chem, bio, ada, bo, cy, a };
}

test('the same rows as before: the owner, each student, their teacher, another teacher', async () => {
  const { t, chem, bio, ada, bo, cy } = await setup();
  // Practicing what was missed on a test counts too since 20270610120000, which the
  // old definition can't know (after-a-score.test.mjs has it): every other student.
  const all = await both(null, 'student_id not in (select student_id from public.missed_practice_cards)');
  assert.ok(all.now.length >= 5, 'rows to compare');
  assert.deepEqual(all.now, all.old);
  for (const student of [ada, bo, cy]) {
    const mine = await both(student, 'student_id = $1', [student]);
    assert.deepEqual(mine.now, mine.old, 'filtered');
    assert.ok(mine.now.length > 0);
    const unfiltered = await both(student);
    assert.deepEqual(unfiltered.now, unfiltered.old, 'unfiltered');
    assert.ok(unfiltered.now.every((r) => r.student_id === student), 'a student sees only their own rows');
  }
  for (const course of [chem, bio]) {
    const cls = await both(t, 'course_id = $1', [course.courseId]);
    assert.deepEqual(cls.now, cls.old);
    assert.ok(cls.now.length > 0);
  }
  const one = await both(t, 'course_id = $1 and student_id = $2', [chem.courseId, ada]);
  assert.deepEqual(one.now, one.old);
  const other = await createTeacher(s, admin);
  assert.deepEqual(await both(other), { old: [], now: [] }, 'another teacher sees nothing');
  // The values themselves (as the old test in students.test.mjs).
  const adaChem = (await both(t, 'course_id = $1 and student_id = $2', [chem.courseId, ada])).now;
  assert.deepEqual(adaChem.map((r) => [r.status, r.answers, r.last10_answers, r.last10_correct]).sort(), [
    ['developing', 3, 3, 0],
    ['proficient', 12, 10, 10],
  ]);
});

test('a filter on the student or the class reaches the answers table (no whole-view work)', async () => {
  const { t, chem, ada } = await setup();
  const plan = async (viewer, view, where) =>
    (await s.as(viewer, `explain (costs off) select * from public.${view} where ${where}`)).map((r) => r['QUERY PLAN']).join('\n');
  const pushed = (text, literal) => text.split('\n').some((line) => line.includes(literal) && !/coalesce/i.test(line));
  const student = `student_id = '${ada}'::uuid`;
  assert.ok(pushed(await plan(ada, 'student_skill_status', student), ada), 'new: the student filter is in the scans');
  assert.ok(!pushed(await plan(ada, 'student_skill_status_old', student), ada), 'old: only on top of the whole view');
  const course = `course_id = '${chem.courseId}'::uuid`;
  assert.ok(pushed(await plan(t, 'student_skill_status', course), chem.courseId), 'new: the class filter is in the scans');
});
