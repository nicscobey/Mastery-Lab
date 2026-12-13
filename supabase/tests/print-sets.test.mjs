// Step 10 (migration 20261228120000_mastery_lab_print_sets.sql): printing
// assessments: saved print sets with one paper per version, and paper scores.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('print-sets');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];

// A draft quiz: three picked questions (1 point each) and a random block of
// 2 from a 10-question skill (2 points each): 7 points in all.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const skill = await createObjective(s, t, 10, 'Moles', c.courseId);
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 3 quiz', 'quiz') as id", [c.courseId]);
  const own = [];
  for (const prompt of ['Q1', 'Q2', 'Q3']) {
    own.push((await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as id', [testId, prompt, CHOICES])).id);
  }
  const items = [
    ...own.map((id) => ({ kind: 'question', question_id: id, points: 1 })),
    { kind: 'random', objective_id: skill.objectiveId, count: 2, points: 2 },
  ];
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [testId, JSON.stringify(items)]);
  return { t, c, skill, testId, own };
}
const print = (t, testId, mode, count, options = {}) =>
  one(t, 'select public.create_print_set($1, $2, $3, $4::jsonb) as id', [testId, mode, count, JSON.stringify(options)]).then((r) => r.id);
const versions = (t, setId) => s.as(t, 'select number, seed, paper from public.print_versions where set_id = $1 order by number', [setId]);

test('same version: one paper in the teacher order, random block drawn once; options cleaned; drafts can print', async () => {
  const { t, testId, own, skill } = await setup();
  const setId = await print(t, testId, 'same', 25, { points: false, keys: 'one' });
  const [set] = await s.as(t, 'select mode, count, options from public.print_sets where id = $1', [setId]);
  assert.equal(set.mode, 'same');
  assert.equal(set.count, 1, '"same" is one copy, whatever was asked');
  assert.deepEqual(set.options, {
    name_lines: true, instructions: true, points: false, work_space: true, sheets: true, summary: false, keys: 'one',
  });
  const v = await versions(t, setId);
  assert.equal(v.length, 1, 'one version for every copy');
  const paper = v[0].paper;
  assert.equal(paper.length, 5);
  assert.deepEqual(paper.slice(0, 3).map((q) => q.question_id), own, "the teacher's order");
  assert.ok(paper.slice(3).every((q) => skill.questionIds.includes(q.question_id) && Number(q.points) === 2));
  // Choices in the teacher's order (position).
  const [first] = paper;
  const order = (await s.owner('select id from public.question_choices where question_id = $1 order by position', [first.question_id])).map((r) => r.id);
  assert.deepEqual(first.choices, order);
  // Printed questions are issued.
  const issued = await s.owner('select count(*)::int as n from public.questions where id = any($1::uuid[]) and first_issued_at is not null', [
    paper.map((q) => q.question_id),
  ]);
  assert.equal(issued[0].n, 5);
});

test('different versions: one paper per version, each shuffled with its own draw', async () => {
  const { t, testId } = await setup();
  const setId = await print(t, testId, 'versions', 12, { summary: true });
  const v = await versions(t, setId);
  assert.deepEqual(v.map((x) => x.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  for (const x of v) {
    assert.equal(x.paper.length, 5);
    assert.ok(x.seed >= -1 && x.seed <= 1);
    assert.equal(new Set(x.paper.map((q) => q.question_id)).size, 5, 'no question twice');
  }
  const orders = new Set(v.map((x) => x.paper.map((q) => q.question_id).join()));
  assert.ok(orders.size > 1, 'versions differ');
  const choiceOrders = new Set(v.map((x) => x.paper[0].choices.join()));
  assert.ok(choiceOrders.size > 1, 'choices are shuffled');
  const [{ options }] = await s.as(t, 'select options from public.print_sets where id = $1', [setId]);
  assert.equal(options.summary, true);
  assert.equal(options.keys, 'per_version');
});

test('checks: owner only, mode, count, options, an empty assessment; sets cannot be changed', async () => {
  const { t, c, testId } = await setup();
  const other = await createTeacher(s, admin);
  await rejects(print(other, testId, 'same', 1), 'P0002');
  await rejects(print(t, testId, 'shuffled', 1), '22023');
  await rejects(print(t, testId, 'versions', 0), '22023');
  await rejects(print(t, testId, 'versions', 201), '22023');
  await rejects(print(t, testId, 'same', 1, { points: 'yes' }), '22023');
  await rejects(print(t, testId, 'same', 1, { keys: 'none' }), '22023');
  const { id: empty } = await one(t, "select public.create_test($1, null, 'Empty', 'quiz') as id", [c.courseId]);
  await rejects(print(t, empty, 'same', 1), '23514', /add questions/);
  const setId = await print(t, testId, 'same', 1);
  // Teachers read their own sets only, and nobody writes them directly.
  assert.equal((await s.as(other, 'select * from public.print_sets where id = $1', [setId])).length, 0);
  assert.equal((await s.as(other, 'select * from public.print_versions where set_id = $1', [setId])).length, 0);
  await rejects(s.as(t, "update public.print_sets set mode = 'versions' where id = $1", [setId]), '42501');
  await rejects(s.as(t, 'delete from public.print_versions where set_id = $1', [setId]), '42501');
});

test('paper scores: a submitted paper attempt at the typed percent, noted with the version', async () => {
  const { t, c, testId } = await setup();
  const p1 = c.periods[0];
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aaId } = await one(
    t,
    `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false) as id`,
    [testId, p1.id],
  );
  const a = await enrollStudent(s, p1.code, 'a');
  const { id: attemptId } = await one(t, 'select public.record_paper_score($1, $2, $3, $4) as id', [aaId, a, 85.714, 7]);
  const [at] = await s.owner('select status, paper, paper_version, attempt_number from public.assessment_attempts where id = $1', [attemptId]);
  assert.deepEqual(at, { status: 'submitted_by_teacher', paper: true, paper_version: 7, attempt_number: 1 });
  const [sc] = await s.owner('select points_earned::float as e, points_possible::float as p, score_percent::float as pct from public.assessment_attempt_scores where attempt_id = $1', [attemptId]);
  assert.deepEqual(sc, { e: 6, p: 7, pct: 85.71 });
  const [o] = await s.owner('select note, score_percent::float as pct from public.assessment_score_overrides where attempt_id = $1', [attemptId]);
  assert.deepEqual(o, { note: 'Paper, version 7', pct: 85.71 });
  const [cell] = await s.as(t, 'select score_percent::float as score from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aaId, a]);
  assert.equal(cell.score, 85.71, 'the gradebook shows it');

  // Without a version: "Paper".
  const b = await enrollStudent(s, p1.code, 'b');
  const { id: second } = await one(t, 'select public.record_paper_score($1, $2, $3) as id', [aaId, b, 50]);
  assert.equal((await s.owner('select note from public.assessment_score_overrides where attempt_id = $1', [second]))[0].note, 'Paper');

  // Checks.
  await rejects(one(t, 'select public.record_paper_score($1, $2, $3)', [aaId, a, 101]), '22023');
  await rejects(one(t, 'select public.record_paper_score($1, $2, $3, $4)', [aaId, a, 50, 0]), '22023');
  const other = await createTeacher(s, admin);
  await rejects(one(other, 'select public.record_paper_score($1, $2, $3)', [aaId, a, 50]), 'P0002');
  const stranger = await createTeacher(s, admin);
  await rejects(one(t, 'select public.record_paper_score($1, $2, $3)', [aaId, stranger, 50]), 'P0002');
  // Not while the student is sitting it online.
  const st = await enrollStudent(s, p1.code, 'c');
  await s.as(st, 'select public.start_assessment_attempt($1, null)', [aaId]);
  await rejects(one(t, 'select public.record_paper_score($1, $2, $3)', [aaId, st, 50]), '23514', /in progress/);
});

test('a draft question still prints, and stays a draft (never issued); the rest are issued', async () => {
  const { t, testId, own } = await setup();
  await s.owner("update public.questions set status = 'draft' where id = $1", [own[0]]);
  const setId = await print(t, testId, 'versions', 3);
  assert.equal((await versions(t, setId)).length, 3);
  const [draft] = await s.owner('select status, first_issued_at from public.questions where id = $1', [own[0]]);
  assert.deepEqual(draft, { status: 'draft', first_issued_at: null });
  const [{ n }] = await s.owner('select count(*)::int as n from public.questions where id = any($1::uuid[]) and first_issued_at is not null', [own.slice(1)]);
  assert.equal(n, 2);
});

test('paper scores past "attempts allowed" are kept, and count under Highest, Latest and Average', async () => {
  const { t, c, testId } = await setup();
  const p1 = c.periods[0];
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: aaId } = await one(
    t,
    `select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false) as id`,
    [testId, p1.id],
  );
  const st = await enrollStudent(s, p1.code, 'a');
  assert.equal((await s.owner('select attempts_allowed from public.assessment_assignments where id = $1', [aaId]))[0].attempts_allowed, 1);
  const first = (await one(t, 'select public.record_paper_score($1, $2, $3, 1) as id', [aaId, st, 90])).id;
  const second = (await one(t, 'select public.record_paper_score($1, $2, $3, 2) as id', [aaId, st, 60])).id;
  const cell = () =>
    one(t, 'select score_percent::float as score, counted_attempt_id as counted, attempts_used as used from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aaId, st]);
  const rule = (r) => s.as(t, 'select public.set_test_attempt_counts($1, $2)', [testId, r]);
  assert.deepEqual(await cell(), { score: 90, counted: first, used: 2 }, 'Highest: 2 of 1 attempts, the first counts');
  await rule('latest');
  assert.deepEqual(await cell(), { score: 60, counted: second, used: 2 });
  await rule('average');
  assert.equal((await cell()).score, 75, 'Average: both paper scores');
  // A paper score uses an attempt: with the one allowed used, opening it online
  // shows their last (paper) attempt and starts nothing new.
  const [{ r }] = await s.as(st, 'select public.start_assessment_attempt($1, null) as r', [aaId]);
  assert.deepEqual([r.attempt_id, r.status, r.attempts_used, r.attempts_allowed], [second, 'submitted_by_teacher', 2, 1]);
  assert.equal((await s.owner('select count(*)::int as n from public.assessment_attempts where assignment_id = $1 and student_id = $2', [aaId, st]))[0].n, 2);
});
