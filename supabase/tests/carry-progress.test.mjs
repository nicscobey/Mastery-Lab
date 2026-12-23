// Practice progress follows a student to a new period
// (docs/carry-progress-design.md, migration 20270102120000).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, sleep } from './lib/db.mjs';
import {
  answer, createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher,
  dealCard, enrollStudent, practice, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('carry-progress');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const move = (t, student, from, to) => s.as(t, 'select public.move_student_period($1, $2, $3)', [student, from.id, to.id]);
const progress = async (assignmentId, student) =>
  (await s.owner(
    `select current_pct::float as now, best_pct_before_due::float as best, best_carried as carried, best_achieved_at as at,
            best_response_id is null as no_id
       from public.assignment_progress where assignment_id = $1 and student_id = $2`, [assignmentId, student]))[0];
const levels = async (assignmentId, student) =>
  (await s.as(student, `select distinct_answered as answered, window_correct as correct, is_mastered as proficient
                          from public.student_objective_progress where assignment_id = $1 order by position`, [assignmentId]));
const recent = async (assignmentId, student) =>
  (await s.as(student, 'select is_correct from public.my_recent_answers where assignment_id = $1 order by objective_id, recency', [assignmentId]))
    .map((r) => r.is_correct);
const own = async (assignmentId, student) =>
  (await s.owner('select count(*)::int as n from public.question_responses where assignment_id = $1 and student_id = $2', [assignmentId, student]))[0].n;
const links = (assignmentId, student) =>
  s.owner(`select from_assignment_id as "from", after_response_id::int as after, through_response_id::int as through
             from public.carried_progress where assignment_id = $1 and student_id = $2 order by id`, [assignmentId, student]);
const cell = async (t, assignmentId, student) =>
  (await s.as(t, `select status, grade_pct::float as grade, late_deduction::float as deduction, locked
                    from public.gradebook_cells where assignment_id = $1 and student_id = $2`, [assignmentId, student]))[0];
const finalize = async (t, assignmentId) => (await s.as(t, 'select public.finalize_assignment($1) as r', [assignmentId]))[0].r;
// Everything kept about one practice, to prove a move leaves the old one alone.
const record = (assignmentId, student) =>
  s.owner(
    `select (select jsonb_agg(to_jsonb(x) order by x.id) from public.question_responses x where x.assignment_id = $1 and x.student_id = $2) as answers,
            (select jsonb_agg(to_jsonb(x) order by x.response_id) from public.mastery_snapshots x where x.assignment_id = $1 and x.student_id = $2) as snapshots,
            (select jsonb_agg(to_jsonb(x) order by x.objective_id) from public.objective_mastery x where x.assignment_id = $1 and x.student_id = $2) as levels,
            (select to_jsonb(x) from public.assignment_progress x where x.assignment_id = $1 and x.student_id = $2) as progress`,
    [assignmentId, student]);

// A class with periods P1–P3 and one practice (one skill) in the first two.
async function setup({ questions = 12, due = [86400, 86400], mode = 'graded' } = {}) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2', 'P3']);
  const [p1, p2, p3] = c.periods;
  const { objectiveId } = await createObjective(s, t, questions, 'Moles', c.courseId);
  const reviewId = await createPublishedReview(s, t, [objectiveId], 'Moles practice', c.courseId);
  const a1 = await createAssignment(s, t, { reviewId, classId: p1.id, mode, dueInSeconds: due[0] });
  const a2 = await createAssignment(s, t, { reviewId, classId: p2.id, mode, dueInSeconds: due[1] });
  const student = await enrollStudent(s, p1.code);
  return { t, c, p1, p2, p3, objectiveId, reviewId, a1, a2, student };
}

test('a practice both periods have continues: same answers, level and grade, with the real dates; the old record is untouched', async () => {
  const { t, p1, p2, a1, a2, student } = await setup();
  await practice(s, student, a1, 10, (i) => i !== 0);
  const before = await record(a1, student);
  assert.equal((await levels(a1, student))[0].proficient, true);
  const [{ last }] = await s.owner('select max(answered_at) as last from public.question_responses where assignment_id = $1', [a1]);

  await move(t, student, p1, p2);

  assert.deepEqual(await levels(a2, student), [{ answered: 10, correct: 9, proficient: true }]);
  const p = await progress(a2, student);
  assert.deepEqual([p.now, p.best, p.carried, p.no_id], [100, 100, true, true]);
  assert.deepEqual(p.at, last, 'achieved when it was really done');
  assert.deepEqual(await recent(a2, student), [...Array(9).fill(true), false], 'newest first, like the old one');
  assert.equal(await own(a2, student), 0, 'nothing is copied');
  assert.deepEqual(await record(a1, student), before, 'the old record is exactly as it was');
  const [c] = await s.as(t, 'select status from public.gradebook_cells where assignment_id = $1 and student_id = $2', [a2, student]);
  assert.equal(c.status, 'proficient');
});

test('half there, half here: later answers add to the carried ones', async () => {
  const { t, p1, p2, a1, a2, student } = await setup();
  await practice(s, student, a1, 5, true);
  await move(t, student, p1, p2);
  assert.deepEqual(await levels(a2, student), [{ answered: 5, correct: 5, proficient: false }]);
  await practice(s, student, a2, 5, true);
  assert.deepEqual(await levels(a2, student), [{ answered: 10, correct: 10, proficient: true }]);
  assert.deepEqual(await levels(a1, student), [{ answered: 5, correct: 5, proficient: false }], 'the old period stays at 5');
  const p = await progress(a2, student);
  assert.deepEqual([p.now, p.best, p.carried], [100, 100, false], 'reached with an answer given here');
  assert.deepEqual((await s.owner('select response_seq from public.question_responses where assignment_id = $1 order by 1', [a2])).map((r) => r.response_seq), [1, 2, 3, 4, 5]);
});

test('questions answered in the old period are not dealt again before new ones', async () => {
  const { t, p1, p2, a1, a2, student } = await setup({ questions: 14 });
  await practice(s, student, a1, 8, true);
  const seen = new Set((await s.owner('select question_id from public.question_responses where assignment_id = $1', [a1])).map((r) => r.question_id));
  await move(t, student, p1, p2);
  await practice(s, student, a2, 6, true);
  const dealt = (await s.owner('select question_id from public.question_responses where assignment_id = $1', [a2])).map((r) => r.question_id);
  assert.equal(new Set(dealt).size, 6);
  assert.deepEqual(dealt.filter((q) => seen.has(q)), []);
});

test('the grade: work carried in on time is on time, and the result records it with nothing to check', async () => {
  const { t, p1, p2, a1, a2, student } = await setup({ due: [86400, 6] });
  await practice(s, student, a1, 10, true);
  await move(t, student, p1, p2);
  await practice(s, student, a2, 2, false);
  await sleep(6200);
  assert.deepEqual(await cell(t, a2, student), { status: 'graded', grade: 100, deduction: 0, locked: false });
  const fin = await finalize(t, a2);
  assert.deepEqual([fin.finalized, fin.mismatches], [1, 0]);
  const [r] = await s.owner(
    `select final_pct::float as final, best_carried, carried_response_count as carried, eligible_response_count as own, discrepancy_count as problems
       from public.assignment_results where assignment_id = $1 and student_id = $2`, [a2, student]);
  assert.deepEqual(r, { final: 100, best_carried: true, carried: 10, own: 2, problems: 0 });
});

test('the grade with only carried work (nothing answered in the new period)', async () => {
  const { t, p1, p2, a1, a2, student } = await setup({ due: [86400, 4] });
  await practice(s, student, a1, 3, true);
  await move(t, student, p1, p2);
  await sleep(4200);
  const fin = await finalize(t, a2);
  assert.deepEqual([fin.finalized, fin.mismatches], [1, 0]);
  assert.deepEqual(await cell(t, a2, student), { status: 'graded', grade: 30, deduction: 0, locked: false }, '3 right: 30% on the way to Proficient');
});

test('work done after the new period\'s Due counts as late; with the class policy it loses points; a result already saved is not changed', async () => {
  const { t, c, p1, p2, a1, a2, student } = await setup({ due: [86400, 4] });
  // In P2 while its practice was due, then in P1, where they did the work.
  await move(t, student, p1, p2);
  await move(t, student, p2, p1);
  await sleep(4200);
  await finalize(t, a2);
  const saved = await s.owner('select * from public.assignment_results where assignment_id = $1', [a2]);
  await practice(s, student, a1, 10, true);
  await move(t, student, p1, p2);

  const p = await progress(a2, student);
  assert.deepEqual([p.now, p.best], [100, null], 'none of it was on time here');
  assert.equal((await cell(t, a2, student)).status, 'late');
  const policy = { missing_on: false, missing_percent: 0, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 0 };
  await s.as(t, 'select public.save_late_policy_draft($1, $2::jsonb)', [c.courseId, JSON.stringify(policy)]);
  await s.as(t, 'select public.apply_late_policy($1)', [c.courseId]);
  assert.deepEqual(await cell(t, a2, student), { status: 'late', grade: 90, deduction: 10, locked: false });
  assert.deepEqual(await s.owner('select * from public.assignment_results where assignment_id = $1', [a2]), saved);
});

test('Grade locks: carried work counts if it was done before the lock, not after', async () => {
  const run = async (lockBeforeWork) => {
    const { t, p1, p2, a1, a2, student } = await setup({ due: [86400, 3] });
    await move(t, student, p1, p2);
    await move(t, student, p2, p1);
    await sleep(3200);
    if (lockBeforeWork) await s.owner('update public.assignments set grade_locks_at = clock_timestamp() where id = $1', [a2]);
    await practice(s, student, a1, 10, true);
    if (!lockBeforeWork) await s.owner('update public.assignments set grade_locks_at = clock_timestamp() where id = $1', [a2]);
    await move(t, student, p1, p2);
    const [{ pct }] = await s.as(student, `select private.practice_pct_at_lock(id, $2, grade_locks_at)::float as pct
                                             from public.assignments where id = $1`, [a2, student]);
    assert.deepEqual((await levels(a2, student))[0].proficient, true, 'the level carries either way');
    return { pct, locked: (await cell(t, a2, student)).locked };
  };
  assert.deepEqual(await run(false), { pct: 100, locked: true });
  assert.deepEqual(await run(true), { pct: 0, locked: true });
});

test('moving back, and back again, continues from the newest work; nothing is counted twice', async () => {
  const { t, p1, p2, a1, a2, student } = await setup();
  await practice(s, student, a1, 4, true);
  await move(t, student, p1, p2);
  await practice(s, student, a2, 4, true);
  await move(t, student, p2, p1);
  assert.deepEqual(await levels(a1, student), [{ answered: 8, correct: 8, proficient: false }]);
  await practice(s, student, a1, 2, true);
  assert.deepEqual(await levels(a1, student), [{ answered: 10, correct: 10, proficient: true }]);
  assert.deepEqual(await levels(a2, student), [{ answered: 8, correct: 8, proficient: false }], 'P2 stays as it was left');
  await move(t, student, p1, p2);
  assert.deepEqual(await levels(a2, student), [{ answered: 10, correct: 10, proficient: true }]);
  const l = await links(a2, student);
  assert.equal(l.length, 2);
  assert.deepEqual([l[0].from, l[1].from, l[1].after], [a1, a1, l[0].through], 'the second link starts where the first stopped');
  assert.equal((await s.as(student, 'select count(*)::int as n from public.practice_answers where assignment_id = $1', [a2]))[0].n, 10);
  // Moving with nothing new adds nothing.
  await move(t, student, p2, p1);
  await move(t, student, p1, p2);
  assert.equal((await links(a2, student)).length, 2);
});

test('already started in both: answers are in the order they were really given, so weaker later work can lower the level', async () => {
  const { t, p1, p2, a1, a2, student } = await setup({ questions: 20 });
  await move(t, student, p1, p2);
  await practice(s, student, a2, 10, true);
  assert.equal((await levels(a2, student))[0].proficient, true);
  await s.as(t, 'select public.remove_student($1, $2)', [p2.id, student]);
  await s.as(t, 'select public.restore_student($1, $2)', [p1.id, student]);
  await practice(s, student, a1, 5, false);
  await move(t, student, p1, p2);
  const [after] = await levels(a2, student);
  assert.ok(after.answered >= 10 && after.answered <= 15, 'a question answered in both counts once');
  assert.deepEqual([after.correct, after.proficient], [5, false], 'the 5 newest are wrong');
  const p = await progress(a2, student);
  assert.deepEqual([p.now, p.best, p.carried], [50, 100, false], 'the best score before Due is kept');
});

test('a student who had earlier work from before this existed: no false alarms when the grade is saved', async () => {
  const { t, p1, p2, a1, a2, student } = await setup({ due: [86400, 8], questions: 12 });
  // Removed and added again rather than moved: nothing links P1's work to P2.
  await practice(s, student, a1, 5, true);
  await s.as(t, 'select public.remove_student($1, $2)', [p1.id, student]);
  await s.as(student, 'select public.join_class($1)', [p2.code]);
  await practice(s, student, a2, 5, true);
  assert.equal((await links(a2, student)).length, 0, 'only a move carries');
  await move(t, student, p2, p1);
  await move(t, student, p1, p2);
  const [{ n }] = await s.owner('select count(distinct question_id)::int as n from public.question_responses where student_id = $1', [student]);
  assert.ok(n > 5, 'P1 had some other questions');
  assert.equal((await levels(a2, student))[0].answered, n, 'P1\'s earlier answers count now');
  await practice(s, student, a2, 5, true);
  await sleep(8200);
  const fin = await finalize(t, a2);
  assert.deepEqual([fin.finalized, fin.mismatches], [1, 0]);
  assert.equal((await cell(t, a2, student)).grade, 100);
});

test('three periods: work from the first still counts in the third', async () => {
  const { t, p1, p2, p3, reviewId, a1, a2, student } = await setup();
  const a3 = await createAssignment(s, t, { reviewId, classId: p3.id });
  await practice(s, student, a1, 5, true);
  await move(t, student, p1, p2);
  await practice(s, student, a2, 5, true);
  await move(t, student, p2, p3);
  assert.deepEqual(await levels(a3, student), [{ answered: 10, correct: 10, proficient: true }]);
  assert.deepEqual((await links(a3, student)).map((l) => l.from).sort(), [a1, a2].sort());
});

test('what doesn\'t carry: a practice the new period doesn\'t have, an archived one, a different one on the same skill, an empty one', async () => {
  const { t, c, p1, p2, p3, objectiveId, a1, a2, student } = await setup({ mode: 'formative' });
  const other = await createPublishedReview(s, t, [objectiveId], 'Moles again', c.courseId);
  const b3 = await createAssignment(s, t, { reviewId: other, classId: p3.id });
  await practice(s, student, a1, 3, true);
  await move(t, student, p1, p3);
  assert.equal(await progress(b3, student), undefined, 'another practice on the same skill starts fresh');

  await s.as(t, 'select public.archive_assignment($1)', [a2]);
  await move(t, student, p3, p1);
  await move(t, student, p1, p2);
  assert.equal(await progress(a2, student), undefined, 'archived in the new period');

  const e = await setup();
  await startAttempt(s, e.student, e.a1); // opened, nothing answered
  await move(e.t, e.student, e.p1, e.p2);
  assert.equal(await progress(e.a2, e.student), undefined, 'nothing to carry');
});

test('only the skills the new period\'s practice has', async () => {
  const { t, c, p1, p2, objectiveId, student } = await setup();
  const { objectiveId: second } = await createObjective(s, t, 12, 'Gases', c.courseId);
  const review = await createPublishedReview(s, t, [objectiveId, second], 'Both', c.courseId);
  const b1 = await createAssignment(s, t, { reviewId: review, classId: p1.id });
  const b2 = await createAssignment(s, t, { reviewId: review, classId: p2.id });
  await s.as(t, 'select public.remove_assignment_objective($1, $2)', [b2, second]);
  await practice(s, student, b1, 8, true);
  await move(t, student, p1, p2);
  const [{ n }] = await s.owner('select count(*)::int as n from public.question_responses where assignment_id = $1 and objective_id = $2', [b1, objectiveId]);
  assert.ok(n > 0 && n < 8);
  assert.deepEqual(await levels(b2, student), [{ answered: n, correct: n, proficient: false }]);
});

test('other students, and other classes, are not touched; an ungraded practice carries too', async () => {
  const { t, p1, p2, a1, a2, student } = await setup({ mode: 'formative' });
  const classmate = await enrollStudent(s, p1.code);
  await practice(s, classmate, a1, 3, true);
  await practice(s, student, a1, 10, true);
  const before = await record(a1, classmate);
  await move(t, student, p1, p2);
  assert.deepEqual(await record(a1, classmate), before);
  assert.equal(await progress(a2, classmate), undefined);
  const p = await progress(a2, student);
  assert.deepEqual([p.now, p.best, p.carried], [100, null, false]);
});

test('who can see it: the student and the class\'s teacher; nobody writes, changes or removes it', async () => {
  const { t, p1, p2, a1, a2, student } = await setup();
  const classmate = await enrollStudent(s, p2.code);
  const otherTeacher = await createTeacher(s, admin);
  await practice(s, student, a1, 3, true);
  await move(t, student, p1, p2);
  for (const table of ['carried_progress', 'carried_progress_steps']) {
    const count = async (who) => (await s.as(who, `select count(*)::int as n from public.${table} where assignment_id = $1`, [a2]))[0].n;
    // One link; a step for each answer, as each one raised the score.
    const rows = table === 'carried_progress' ? 1 : 3;
    assert.equal(await count(student), rows, table);
    assert.equal(await count(t), rows, table);
    assert.equal(await count(classmate), 0, table);
    assert.equal(await count(otherTeacher), 0, table);
    await assert.rejects(s.owner(`delete from public.${table} where assignment_id = $1`, [a2]));
    await assert.rejects(s.owner(`update public.${table} set moved_at = now() where assignment_id = $1`, [a2]));
  }
  const answers = async (who) => (await s.as(who, 'select count(*)::int as n from public.practice_answers where assignment_id = $1', [a2]))[0].n;
  assert.deepEqual([await answers(student), await answers(t), await answers(classmate), await answers(otherTeacher)], [3, 3, 0, 0]);
  await assert.rejects(
    s.as(student, `insert into public.carried_progress (assignment_id, student_id, from_assignment_id, through_response_id, moved_at, moved_by)
                   values ($1, $2, $3, 1, now(), $2)`, [a2, student, a1]),
    /permission denied/);
  await assert.rejects(s.as(student, 'select private.carry_progress($1, $2, $3, $1)', [student, p1.id, p2.id]), /permission denied/);
});

test('the question on screen when they were moved is not carried as an answer', async () => {
  const { t, p1, p2, a1, a2, student } = await setup();
  await practice(s, student, a1, 2, true);
  const open = await startAttempt(s, student, a1);
  const card = await dealCard(s, student, open.attempt_id);
  await move(t, student, p1, p2);
  await assert.rejects(answer(s, student, card.item_id, true));
  assert.deepEqual(await levels(a2, student), [{ answered: 2, correct: 2, proficient: false }]);
});
