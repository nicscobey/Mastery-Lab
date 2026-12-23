// Partial points and word banks (docs/review/question-types.md, part 2): a
// question's partial points can be turned off; the right number with its
// units or significant figures off earns the teacher's share on a test; a
// word bank gives every one of its blanks the same list and never says
// which word is whose. Copies keep it all, and an issued question is frozen.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let t;
let c;
before(async () => {
  s = await Session.open('partial-points');
  t = await createTeacher(s, await createAdmin(s));
  c = await createCourse(s, t, 'Chem', ['P1']);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || message.test(e.message)));

const BANK = [
  { kind: 'bank', options: ['ionic', 'covalent'], correct: 1 },
  { kind: 'bank', options: ['polar'], correct: 1 },
];
const number = (extra) => JSON.stringify({ answers: [{ kind: 'exact', written: '0.250' }], sig_figs: 3, unit: 'L', unit_aliases: [], ...extra });

/** A quiz of blanks (word bank), all that apply and number questions, each worth 4; `parts` turns partial points off. */
async function quiz({ parts = true, share = undefined } = {}) {
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  const { id: blanks } = await one(t, "select public.create_test_blanks_question($1, null, 'NaCl is [blank 1]. Water is [blank 2].', $2::jsonb, null, 4) as id", [testId, JSON.stringify(BANK)]);
  const { id: multi } = await one(t, "select public.create_test_choices_question($1, null, 'Noble gases?', array['He','Ne','O','N'], array[1,2], null, 4) as id", [testId]);
  const { id: num } = await one(t, "select public.create_test_number_question($1, null, 'Volume?', $2::jsonb, null, 4) as id", [testId, number(share === undefined ? {} : { part_percent: share })]);
  if (!parts) for (const q of [blanks, multi]) await s.as(t, 'select public.set_question_part_points($1, false)', [q]);
  return { testId, blanks, multi, num };
}

async function sit(q, answers) {
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  await s.as(t, 'select public.publish_test($1)', [q.testId]);
  const { id: aa } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [q.testId, c.periods[0].id]);
  const { r } = await one(kid, 'select public.start_assessment_attempt($1) as r', [aa]);
  const multi = r.paper.find((x) => x.question_id === q.multi);
  const ids = multi.choices.filter((x) => answers.ticks.includes(x.body)).map((x) => x.id);
  await s.as(kid, 'select public.save_assessment_blanks_answer($1, $2, $3::text[], false)', [r.attempt_id, q.blanks, answers.blanks]);
  await s.as(kid, 'select public.save_assessment_choices_answer($1, $2, $3::uuid[], false)', [r.attempt_id, q.multi, ids]);
  await s.as(kid, 'select public.save_assessment_number_answer($1, $2, $3, $4, false)', [r.attempt_id, q.num, ...answers.number]);
  await s.as(kid, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
  const [sc] = await s.owner('select item_results from public.assessment_attempt_scores where attempt_id = $1', [r.attempt_id]);
  const pts = (id) => Number(sc.item_results.find((x) => x.question_id === id).points);
  return { paper: r.paper, points: [pts(q.blanks), pts(q.multi), pts(q.num)] };
}
const HALF = { blanks: ['ionic', 'ionic'], ticks: ['He'], number: ['0.25', 'L'] };

test('partial points: on by default, all or nothing when off, and full points are never lost', async () => {
  assert.deepEqual((await sit(await quiz(), HALF)).points, [2, 2, 0]);
  assert.deepEqual((await sit(await quiz({ parts: false }), HALF)).points, [0, 0, 0]);
  assert.deepEqual((await sit(await quiz({ parts: false }), { blanks: ['ionic', 'polar'], ticks: ['He', 'Ne'], number: ['0.250', 'L'] })).points, [4, 4, 4]);
});

test('the right number with its units or significant figures off earns the share; a wrong number earns nothing', async () => {
  assert.equal((await sit(await quiz({ share: '50' }), HALF)).points[2], 2);
  assert.equal((await sit(await quiz({ share: '25' }), { ...HALF, number: ['0.250', 'g'] })).points[2], 1);
  assert.equal((await sit(await quiz({ share: '50' }), { ...HALF, number: ['0.350', 'L'] })).points[2], 0);
  await rejects(quiz({ share: '101' }), '22023', /0 to 100%/);
});

test('word bank: one list for every blank, with nothing that says which word is whose', async () => {
  const { paper } = await sit(await quiz(), HALF);
  const { blanks } = paper.find((x) => x.answer_type === 'blanks');
  assert.deepEqual(blanks.map((b) => [b.n, b.kind, b.width]), [[1, 'bank', null], [2, 'bank', null]]);
  assert.deepEqual([...blanks[0].options].sort(), ['covalent', 'ionic', 'polar']);
  assert.deepEqual(blanks[0].options, blanks[1].options);
  const make = (list) => one(t, "select public.create_blanks_question(o.id, '[blank 1]', $1::jsonb, null) from (select public.create_objective($2, null, null, 'S', null) as id) o", [JSON.stringify(list), c.courseId]);
  await rejects(make([{ kind: 'bank', options: ['only'], correct: 1 }]), '22023', /at least 2 different words/);
  await rejects(make([{ kind: 'bank', options: ['same', 'same'], correct: 1 }]), '22023', /same option twice/);
});

test('copies keep the settings; only the teacher can change them, and not once students have the question', async () => {
  const q = await quiz({ parts: false, share: '50' });
  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [q.testId]);
  const rows = await s.owner(
    `select qu.answer_type, k.part_points, r.part_percent::float as share
       from public.assessment_items i join public.questions qu on qu.id = i.question_id
       join public.question_answer_keys k on k.question_id = qu.id
       left join public.question_number_rules r on r.question_id = qu.id
      where i.assessment_id = $1 order by qu.answer_type`,
    [copy],
  );
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { answer_type: 'blanks', part_points: false, share: null },
    { answer_type: 'choices', part_points: false, share: null },
    { answer_type: 'number', part_points: true, share: 50 },
  ]);
  const other = await createTeacher(s, await createAdmin(s));
  await rejects(s.as(other, 'select public.set_question_part_points($1, true)', [q.blanks]), '42501');
  await sit(q, HALF);
  await rejects(s.as(t, 'select public.set_question_part_points($1, true)', [q.blanks]), '55000');
});
