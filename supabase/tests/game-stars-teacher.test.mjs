// Game mode, step 3 (docs/game-mode-design.md, GS2): the teacher's side of
// stars and the period race. Read-only apart from the class's settings; no
// student names in the race, and never a ranking of students.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  choiceFor, createAdmin, createAssignment, createCourse, createTeacher, dealCard, enrollStudent, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('game-stars-teacher');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];

// A skill with `count` questions, in a unit (or none), in the class.
async function skill(t, courseId, unitId, title, count = 10) {
  const { id } = await one(t, 'select public.create_objective($1, $2, null, $3, null) as id', [courseId, unitId, title]);
  for (let i = 1; i <= count; i += 1) {
    const { q } = await one(t, `select public.create_question($1, $2, array['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'], 1, 'E') as q`, [id, `${title} ${i}`]);
    await s.as(t, 'select public.activate_question($1)', [q]);
  }
  return id;
}

async function practiceIn(t, courseId, unitId, skills, periodId) {
  const { id } = await one(t, 'select public.create_review($1, $2, $3, null) as id', [courseId, unitId, 'Practice']);
  await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [id, skills]);
  await s.as(t, 'select public.publish_review($1)', [id]);
  return createAssignment(s, t, { reviewId: id, classId: periodId });
}

async function answerN(student, assignmentId, n, correct = true) {
  const { attempt_id: attemptId } = await startAttempt(s, student, assignmentId);
  for (let i = 0; i < n; i += 1) {
    const card = await dealCard(s, student, attemptId);
    await s.as(student, 'select public.submit_response($1, $2)', [card.item_id, await choiceFor(s, card.item_id, correct)]);
  }
}

test('settings: the race switch and the daily goal, for the class teacher only; the goal is what stars use', async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const a = await enrollStudent(s, c.periods[0].code, 'a');
  const save = (uid, settings) => one(uid, 'select public.save_game_settings($1, $2::jsonb) as r', [c.courseId, JSON.stringify(settings)]);

  assert.deepEqual((await save(t, {})).r, { quest: true, race: true, daily_goal: 20 });
  assert.deepEqual((await save(t, { race: false, daily_goal: 5 })).r, { quest: true, race: false, daily_goal: 5 });
  for (const bad of [4, 101, 7.5, '20', null]) await rejects(save(t, { daily_goal: bad }), '22023');
  await rejects(save(t, { race: 'on' }), '22023');
  await rejects(save(a, { daily_goal: 30 }), '42501');
  await rejects(save(other, { daily_goal: 30 }), '42501');
  assert.equal((await one(t, 'select daily_star_goal from public.courses where id = $1', [c.courseId])).daily_star_goal, 5);

  // The goal is what the answer uses: 5 a day.
  const sk = await skill(t, c.courseId, null, 'Moles');
  const practice = await practiceIn(t, c.courseId, null, [sk], c.periods[0].id);
  await answerN(a, practice, 8);
  const [{ n }] = await s.owner("select sum(stars)::int as n from public.star_events where student_id = $1 and kind in ('right', 'comeback')", [a]);
  assert.equal(n, 5);
});

test("Students page and a student's page: practice days and stars, for the class teacher only", async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const a = await enrollStudent(s, c.periods[0].code, 'a');
  const b = await enrollStudent(s, c.periods[0].code, 'b');
  const sk = await skill(t, c.courseId, null, 'Moles');
  const practice = await practiceIn(t, c.courseId, null, [sk], c.periods[0].id);
  await answerN(a, practice, 3);

  const rows = await s.as(t, 'select * from public.class_star_activity($1) order by stars desc', [c.courseId]);
  assert.deepEqual(rows.map((r) => [r.student_id, r.practice_days, r.stars]), [[a, 1, 3], [b, 0, 0]]);
  await rejects(s.as(other, 'select * from public.class_star_activity($1)', [c.courseId]), '42501');
  await rejects(s.as(a, 'select * from public.class_star_activity($1)', [c.courseId]), '42501');

  const weeks = await s.as(t, 'select * from public.student_star_weeks($1, $2)', [c.courseId, a]);
  assert.equal(weeks.length, 4);
  assert.deepEqual(weeks.map((w) => [w.practice_days, w.stars]), [[0, 0], [0, 0], [0, 0], [1, 3]]);
  const ws = weeks.map((w) => new Date(w.week_start).getTime());
  assert.ok(ws.every((v, i) => i === 0 || v - ws[i - 1] === 7 * 86400000), 'four weeks in a row, oldest first');
  await rejects(s.as(other, 'select * from public.student_star_weeks($1, $2)', [c.courseId, a]), '42501');
  await rejects(s.as(a, 'select * from public.student_star_weeks($1, $2)', [c.courseId, a]), '42501');
  const stranger = await enrollStudent(s, (await createCourse(s, other, 'Bio', ['P1'])).periods[0].code, 'z');
  await rejects(s.as(t, 'select * from public.student_star_weeks($1, $2)', [c.courseId, stranger]), '42501');
});

test('the period race: share of the unit at Proficient, periods of 5 or more, 2 periods or none; no names', async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2', 'P3']);
  const [p1, p2, p3] = c.periods;
  const { id: unit } = await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Moles']);
  const sk1 = await skill(t, c.courseId, unit, 'Molar mass');
  const sk2 = await skill(t, c.courseId, unit, 'Conversions');
  // The practice covers one of the unit's two skills: the race counts both.
  const prac1 = await practiceIn(t, c.courseId, unit, [sk1], p1.id);
  const prac2 = await practiceIn(t, c.courseId, unit, [sk1], p2.id);
  await practiceIn(t, c.courseId, unit, [sk1], p3.id);
  const enroll = async (p, n, tag) => {
    const ids = [];
    for (let i = 0; i < n; i += 1) ids.push(await enrollStudent(s, p.code, `${tag}${i}`));
    return ids;
  };
  const in1 = await enroll(p1, 5, 'a');
  const in2 = await enroll(p2, 5, 'b');
  await enroll(p3, 4, 'c');
  // Two P1 students reach Proficient in Molar mass: 2 x 1/2 over 5 = 20%.
  await answerN(in1[0], prac1, 10);
  await answerN(in1[1], prac1, 10);

  const race = async (uid, assignmentId) => (await one(uid, 'select public.period_race($1) as r', [assignmentId])).r;
  const mine = await race(in1[2], prac1);
  assert.deepEqual(mine, {
    unit_title: 'Moles',
    periods: [
      { label: 'P1', pct: 20, mine: true },
      { label: 'P2', pct: 0, mine: false },
    ],
  });
  assert.deepEqual((await race(in2[0], prac2)).periods.map((p) => p.mine), [false, true]);
  assert.doesNotMatch(JSON.stringify(mine), /student|name|stars/, 'no names and no stars in the race');

  // The teacher's class page: the current unit's race.
  assert.equal((await one(t, 'select public.course_period_race($1) as r', [c.courseId])).r, null, 'no current unit');
  await s.as(t, 'select public.set_current_unit($1, $2)', [c.courseId, unit]);
  const teacherRace = (await one(t, 'select public.course_period_race($1) as r', [c.courseId])).r;
  assert.deepEqual(teacherRace.periods.map((p) => [p.label, p.pct]), [['P1', 20], ['P2', 0]]);
  await rejects(s.as(other, 'select public.course_period_race($1)', [c.courseId]), '42501');
  await rejects(s.as(in1[0], 'select public.course_period_race($1)', [c.courseId]), '42501');

  // Only students in the practice's period can ask.
  const outsider = await enrollStudent(s, (await createCourse(s, other, 'Bio', ['P1'])).periods[0].code, 'z');
  await rejects(s.as(outsider, 'select public.period_race($1)', [prac1]), '42501');
  await rejects(s.as(other, 'select public.period_race($1)', [prac1]), '42501');

  // Race off, or the Quest look off: no race.
  await s.as(t, `select public.save_game_settings($1, '{"race": false}')`, [c.courseId]);
  assert.equal(await race(in1[2], prac1), null);
  await s.as(t, `select public.save_game_settings($1, '{"race": true, "quest": false}')`, [c.courseId]);
  assert.equal(await race(in1[2], prac1), null);
  await s.as(t, `select public.save_game_settings($1, '{"quest": true}')`, [c.courseId]);

  // A removed student: P2 drops to 4, so only P1 is left and there's no race.
  await s.as(t, 'select public.remove_student($1, $2)', [p2.id, in2[4]]);
  assert.equal(await race(in1[2], prac1), null);
  assert.equal((await one(t, 'select public.course_period_race($1) as r', [c.courseId])).r, null);
});
