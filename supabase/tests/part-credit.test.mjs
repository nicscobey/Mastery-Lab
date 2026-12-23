// Part credit for practice (migration 20270401120000,
// docs/part-credit-design.md): 10% for each right answer in a skill's last 10,
// up to 90%, and 100% only for Proficient; a practice is the average of its
// skills; the best score by Due is the grade; stored scores are worked out again.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Session, sleep } from './lib/db.mjs';
import { buildCourse, createAdmin, enrollStudent, masteryMismatches, practice } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('part-credit');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const credit = async (proficient, right) => (await s.owner('select private.skill_credit($1, $2, 10)::float as c', [proficient, right]))[0].c;
const progress = async (assignmentId, student) =>
  (await s.owner('select current_pct::float as now, best_pct_before_due::float as best from public.assignment_progress where assignment_id = $1 and student_id = $2', [assignmentId, student]))[0];
const cell = async (t, assignmentId, student) =>
  (await s.as(t, 'select status, grade_pct::float as grade, current_pct::float as now, skills_proficient as skills from public.gradebook_cells where assignment_id = $1 and student_id = $2', [assignmentId, student]))[0];

test('the rule: 10% each, 90% at most, 100% only when Proficient', async () => {
  assert.deepEqual([await credit(false, 0), await credit(false, 3), await credit(false, 8), await credit(false, 9), await credit(false, 10)], [0, 30, 80, 90, 90]);
  assert.equal(await credit(true, 9), 100);
});

test('one skill: right answers earn credit from the first one, and Proficient makes it 100', async () => {
  const c = await buildCourse(s, admin, { questionsPerObjective: 12 });
  const student = await enrollStudent(s, c.code);
  await practice(s, student, c.assignmentId, 3, true);
  assert.deepEqual(await progress(c.assignmentId, student), { now: 30, best: 30 });
  assert.deepEqual(await cell(c.teacherId, c.assignmentId, student), { status: 'in_progress', grade: null, now: 30, skills: 0 });
  await practice(s, student, c.assignmentId, 6, true);
  assert.equal((await progress(c.assignmentId, student)).now, 90);
  await practice(s, student, c.assignmentId, 1, true);
  assert.deepEqual(await progress(c.assignmentId, student), { now: 100, best: 100 });
  assert.equal((await cell(c.teacherId, c.assignmentId, student)).status, 'proficient');
  assert.deepEqual(await masteryMismatches(s, c.assignmentId, student), []);
});

test('8 of the last 10 is 80%; more wrong answers lower it now but never the best', async () => {
  const c = await buildCourse(s, admin, { questionsPerObjective: 14 });
  const student = await enrollStudent(s, c.code);
  await practice(s, student, c.assignmentId, 10, (i) => i > 1);
  assert.deepEqual(await progress(c.assignmentId, student), { now: 80, best: 80 });
  await practice(s, student, c.assignmentId, 4, false);
  const p = await progress(c.assignmentId, student);
  assert.equal(p.best, 80);
  assert.ok(p.now < 80, String(p.now));
});

test('all wrong is 0%', async () => {
  const c = await buildCourse(s, admin);
  const student = await enrollStudent(s, c.code);
  await practice(s, student, c.assignmentId, 4, false);
  assert.deepEqual(await progress(c.assignmentId, student), { now: 0, best: 0 });
});

test('several skills: the average, and a skill not started is 0', async () => {
  const c = await buildCourse(s, admin, { objectives: 3 });
  const student = await enrollStudent(s, c.code);
  await practice(s, student, c.assignmentId, 1, true);
  assert.deepEqual(await progress(c.assignmentId, student), { now: 3.33, best: 3.33 }, '(10 + 0 + 0) / 3');
});

test('the final grade is the best score by Due, saved with nothing to check', async () => {
  const c = await buildCourse(s, admin, { dueInSeconds: 6 });
  const [student, absent] = [await enrollStudent(s, c.code), await enrollStudent(s, c.code)];
  await practice(s, student, c.assignmentId, 5, (i) => i < 4);
  await sleep(6500);
  assert.deepEqual(await cell(c.teacherId, c.assignmentId, student), { status: 'graded', grade: 40, now: 40, skills: 0 });
  assert.deepEqual([(await cell(c.teacherId, c.assignmentId, absent)).status, (await cell(c.teacherId, c.assignmentId, absent)).grade], ['missing', 0]);
  await s.as(c.teacherId, 'select public.finalize_assignment($1)', [c.assignmentId]);
  const [r] = await s.owner('select final_pct::float as final, objectives_mastered as skills, discrepancy_count as problems from public.assignment_results where assignment_id = $1 and student_id = $2', [c.assignmentId, student]);
  assert.deepEqual(r, { final: 40, skills: 0, problems: 0 });
});

test('stored scores are worked out again, and doing it twice changes nothing', async () => {
  const c = await buildCourse(s, admin, { dueInSeconds: 6 });
  const student = await enrollStudent(s, c.code);
  await practice(s, student, c.assignmentId, 5, (i) => i < 4);
  await sleep(6500);
  await s.as(c.teacherId, 'select public.finalize_assignment($1)', [c.assignmentId]);
  const all = async () =>
    (await s.owner(
      `select (select jsonb_agg(ms.overall_pct order by ms.response_seq) from public.mastery_snapshots ms where ms.assignment_id = $1) as steps,
              (select to_jsonb(p) - 'last_activity_at' from public.assignment_progress p where p.assignment_id = $1) as progress,
              (select to_jsonb(r) from public.assignment_results r where r.assignment_id = $1) as result`,
      [c.assignmentId],
    ))[0];
  const now = await all();
  const sql = fs.readFileSync(new URL('../migrations/20270401120000_mastery_lab_part_credit.sql', import.meta.url), 'utf8');
  const step3 = sql.slice(sql.indexOf('alter table public.mastery_snapshots disable trigger'));
  await s.query(step3);
  assert.deepEqual(await all(), now, 'the same again');
  // As before part credit: 0 until Proficient.
  await s.query('begin');
  for (const [t, g] of [['mastery_snapshots', 'mastery_snapshots_append_only'], ['assignment_results', 'assignment_results_immutable']]) await s.query(`alter table public.${t} disable trigger ${g}`);
  await s.query('update public.mastery_snapshots set overall_pct = 0 where assignment_id = $1', [c.assignmentId]);
  await s.query('update public.assignment_progress set current_pct = 0, best_pct_before_due = 0 where assignment_id = $1', [c.assignmentId]);
  await s.query('update public.assignment_results set final_pct = 0, snapshot_best_pct = 0 where assignment_id = $1', [c.assignmentId]);
  await s.query('commit');
  await s.query(step3);
  assert.equal((await cell(c.teacherId, c.assignmentId, student)).grade, 40);
  assert.deepEqual((await all()).steps, now.steps);
  assert.deepEqual((await all()).result.final_pct, 40);
});
