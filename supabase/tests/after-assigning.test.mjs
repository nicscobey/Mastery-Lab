// The assessment page after assigning (docs/one-page-builder-design.md §6,
// migration 20261223120000): Duplicate.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('after-assigning');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);

test('duplicate_assessment: a new draft with the settings, category and items; own questions copied, shared ones shared; no code, periods or attempts', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  await s.as(t, `select public.save_gradebook_categories($1, true, '[{"name":"Quizzes","weight":40},{"name":"Tests","weight":60}]'::jsonb)`, [c.courseId]);
  const cats = await s.owner('select id, name from public.gradebook_categories where course_id = $1 order by position', [c.courseId]);
  const skill = await createObjective(s, t, 6, 'Moles', c.courseId);
  const id = (await one(t, 'select public.new_assessment($1, null) as id', [c.courseId])).id;
  await s.as(t, 'select public.save_assessment_settings($1, $2::jsonb)', [id, JSON.stringify({
    title: 'Moles quiz', instructions_html: '<p>Bring a <b>pencil</b>.</p>', time_limit_minutes: 25, shuffle_questions: false,
    one_at_a_time: true, allow_back: false, calculator: 'scientific', reference_sheet_ids: ['periodic-table'],
    results_release: 'manual', show_answers: true, code_lock_after: 4,
  })]);
  const activity = (await s.owner('select id from public.activities where assessment_id = $1', [id]))[0].id;
  await s.as(t, 'select public.set_item_category($1, $2)', [activity, cats[1].id]);
  // An own question, a held question written into the shared skill, a picked one and a random block.
  const own = (await one(t, 'select public.create_test_question($1, null, $2, $3, 2, $4, 3) as id', [id, 'Own question', CHOICES, 'Because'])).id;
  const held = (await one(t, 'select public.create_test_question($1, $2, $3, $4, 1, null, 1) as id', [id, skill.objectiveId, 'Held question', CHOICES])).id;
  const items = [
    { kind: 'question', question_id: own, points: 3 },
    { kind: 'question', question_id: held, points: 1 },
    { kind: 'question', question_id: skill.questionIds[0], points: 2 },
    { kind: 'random', objective_id: skill.objectiveId, count: 2, points: 1 },
  ];
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [id, JSON.stringify(items)]);
  await one(t, 'select public.set_assessment_access_code($1, $2) as c', [id, 'Mole42']);
  const past = new Date(Date.now() - 60_000).toISOString();
  await s.as(t, 'select public.assign_assessment($1, $2, $3, $4, null, $5, null, null, null)', [id, c.periods[0].id, past, new Date(Date.now() + 86_400_000).toISOString(), 'closed']);
  const student = await enrollStudent(s, c.periods[0].code, 'st');
  await s.as(student, 'select public.start_assessment_attempt($1, $2)', [
    (await s.owner('select id from public.assessment_assignments where assessment_id = $1', [id]))[0].id, 'Mole42',
  ]);

  // Students have started, so the original's questions are locked; the copy isn't.
  const copy = (await one(t, 'select public.duplicate_assessment($1) as id', [id])).id;
  assert.notEqual(copy, id);
  const [src, dup] = await Promise.all([id, copy].map(async (x) => (await s.owner('select * from public.assessments where id = $1', [x]))[0]));
  assert.equal(dup.title, 'Copy of Moles quiz');
  assert.equal(dup.status, 'draft');
  for (const k of ['instructions_html', 'time_limit_minutes', 'shuffle_questions', 'shuffle_choices', 'one_at_a_time', 'allow_back',
    'calculator', 'results_release', 'show_answers', 'attempt_counts', 'code_lock_after', 'kind']) {
    assert.deepEqual(dup[k], src[k], k);
  }
  assert.deepEqual(dup.reference_sheet_ids, ['periodic-table']);
  assert.notEqual(dup.test_only_objective_id, src.test_only_objective_id, 'its own hidden skill');
  const [srcAct, dupAct] = await Promise.all([id, copy].map(async (x) => (await s.owner('select * from public.activities where assessment_id = $1', [x]))[0]));
  assert.equal(dupAct.course_id, srcAct.course_id);
  assert.equal(dupAct.unit_id, srcAct.unit_id);
  assert.equal(dupAct.category_id, cats[1].id, 'same gradebook category');
  assert.ok(dupAct.position > srcAct.position, 'at the end of the unit');

  const dupItems = await s.owner('select * from public.assessment_items where assessment_id = $1 order by position', [copy]);
  assert.deepEqual(dupItems.map((i) => [i.kind, Number(i.points), i.draw_count]), [['question', 3, null], ['question', 1, null], ['question', 2, null], ['random', 1, 2]]);
  assert.notEqual(dupItems[0].question_id, own, 'the own question is copied');
  const [copied] = await s.owner('select q.*, k.explanation, (select body from public.question_choices where id = k.correct_choice_id) as right_body from public.questions q join public.question_answer_keys k on k.question_id = q.id where q.id = $1', [dupItems[0].question_id]);
  assert.equal(copied.objective_id, dup.test_only_objective_id);
  assert.equal(copied.prompt, 'Own question');
  assert.equal(copied.copied_from_id, own);
  assert.equal(copied.explanation, 'Because');
  assert.equal(copied.right_body, 'Wrong 1', 'the same choice is right');
  assert.equal((await s.owner('select count(*)::int as n from public.question_choices where question_id = $1', [copied.id]))[0].n, 4);
  assert.equal(dupItems[1].question_id, held, 'shared questions are shared');
  assert.equal(dupItems[2].question_id, skill.questionIds[0]);
  assert.equal(dupItems[3].objective_id, skill.objectiveId);
  // A question has one hold: the original's keeps it out of practice.
  assert.deepEqual(await s.owner('select assessment_id from public.assessment_question_holds where question_id = $1 and released_at is null', [held]), [{ assessment_id: id }]);

  assert.equal((await s.owner('select count(*)::int as n from public.assessment_access_codes where assessment_id = $1', [copy]))[0].n, 0, 'no access code');
  assert.equal((await s.owner('select count(*)::int as n from public.assessment_assignments where assessment_id = $1', [copy]))[0].n, 0, 'no periods');
  // The copy's questions can change.
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [copy, JSON.stringify([{ kind: 'question', question_id: skill.questionIds[1], points: 1 }])]);

  // Only the owner.
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.duplicate_assessment($1)', [id]), '42501');
  await rejects(s.as(student, 'select public.duplicate_assessment($1)', [id]), '42501');
});
