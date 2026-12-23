// Matching, put in order, sort into groups and click the picture
// (docs/review/question-types.md, part 7): what's kept, what a student is
// sent (never the key), how a quiz scores them, and practice.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let t;
let c;
before(async () => {
  s = await Session.open('placed-answers');
  t = await createTeacher(s, await createAdmin(s));
  c = await createCourse(s, t, 'Chem', ['P1']);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, message) => assert.rejects(promise, (e) => (assert.equal(e.code, '22023', e.message), assert.match(e.message, message), true));
const PICTURE = '11111111-2222-4333-8444-555555555555';
const SPEC = {
  match: { items: ['Sodium', 'Potassium', 'Iron'], answers: ['Na', 'K', 'Fe'], extra: ['Po'] },
  order: { items: ['Mass', 'Volume', 'Divide', 'Round'], top: 'First', bottom: 'Last' },
  sort: { groups: [{ name: 'Physical', items: ['Ice melting', 'Paper tearing'] }, { name: 'Chemical', items: ['Iron rusting', 'Wood burning'] }], extra: [] },
  click: {
    picture: PICTURE, every: false,
    areas: [
      { shape: 'box', x: 10, y: 10, w: 20, h: 20, label: 'Halogens' },
      { shape: 'oval', x: 50, y: 50, w: 20, h: 10 },
      { shape: 'outline', points: [[80, 80], [100, 80], [100, 100]] },
    ],
  },
};
const RIGHT = {
  match: { put: ['Na', 'K', 'Fe'] },
  order: { order: ['Mass', 'Volume', 'Divide', 'Round'] },
  sort: { in: { 'Ice melting': 0, 'Paper tearing': 0, 'Iron rusting': 1, 'Wood burning': 1 } },
  click: { pins: [[15, 15]] },
};
const clean = async (type, spec) => (await s.owner('select private.valid_question_spec($1, $2::jsonb) as v', [type, JSON.stringify(spec)]))[0].v;
const check = async (type, given, spec = SPEC[type]) => {
  const v = await clean(type, spec);
  const [r] = await s.owner('select c.* from private.check_placed($1, $2::jsonb, private.valid_placed($1, $2::jsonb, $3::jsonb)) c', [type, JSON.stringify(v), JSON.stringify(given)]);
  return [r.is_correct, r.right_count, r.total, r.marks];
};

test('what a teacher sets is checked and tidied', async () => {
  assert.deepEqual(await clean('match', { ...SPEC.match, items: [' Sodium ', 'Potassium', 'Iron'], junk: 1 }), SPEC.match);
  await rejects(clean('match', { items: ['a', 'b'], answers: ['1'], extra: [] }), /2 to 30 of the matches/);
  await rejects(clean('match', { items: ['a', 'a'], answers: ['1', '2'] }), /two of the items are the same/);
  await rejects(clean('match', { items: ['a', 'b'], answers: ['1', '2'], extra: ['2'] }), /also a right answer/);
  await rejects(clean('match', { items: ['a', 'b'], answers: ['1', '1'] }), /2 different answers/);
  await rejects(clean('order', { items: ['a', ''] }), /can't be empty/);
  await rejects(clean('sort', { groups: [{ name: 'A', items: ['x', 'y'] }] }), /2 to 8 groups/);
  await rejects(clean('sort', { groups: [{ name: 'A', items: ['x'] }, { name: 'B', items: ['x'] }] }), /only one group/);
  await rejects(clean('click', { areas: SPEC.click.areas }), /add the picture/);
  await rejects(clean('click', { picture: PICTURE, areas: [] }), /1 to 20 right areas/);
  for (const area of [{ shape: 'box', x: 90, y: 0, w: 20, h: 5 }, { shape: 'outline', points: [[0, 0], [1, 1]] }, { shape: 'outline', points: [[0, 0], [1, 1], [200, 3]] }, { shape: 'star' }]) {
    await rejects(clean('click', { picture: PICTURE, areas: [area] }), /draw it again/);
  }
});

test('marks: each part, exactly right or not', async () => {
  for (const type of Object.keys(SPEC)) assert.equal((await check(type, RIGHT[type]))[0], true, type);
  assert.deepEqual(await check('match', { put: ['Na', 'Fe', null] }), [false, 1, 3, [true, false, false]]);
  assert.deepEqual(await check('order', { order: ['Volume', 'Mass', 'Divide', 'Round'] }), [false, 2, 4, [false, false, true, true]]);
  assert.deepEqual((await check('sort', { in: { 'Ice melting': 0, 'Paper tearing': 1 } })).slice(0, 3), [false, 1, 4]);
  // An item that fits no group: right when left out, and one off when it's put in one.
  const loose = { ...SPEC.sort, extra: ['Water'] };
  assert.equal((await check('sort', RIGHT.sort, loose))[0], true);
  assert.deepEqual((await check('sort', { in: { ...RIGHT.sort.in, Water: 0 } }, loose)).slice(0, 3), [false, 3, 4]);
  // Clicks: a box, inside and outside an oval's curve, inside and outside an outline.
  for (const [pin, ok] of [[[30, 30], true], [[31, 30], false], [[60, 55], true], [[51, 51], false], [[95, 85], true], [[82, 95], false]]) {
    assert.equal((await check('click', { pins: [pin] }))[0], ok, String(pin));
  }
  const every = { ...SPEC.click, every: true };
  assert.deepEqual(await check('click', { pins: [[15, 15], [60, 55], [95, 85]] }, every), [true, 3, 3, [true, true, true]]);
  assert.deepEqual((await check('click', { pins: [[15, 15], [16, 16], [95, 85]] }, every)).slice(0, 3), [false, 2, 3]);
});

test('an answer that isn\'t one of the choices is refused', async () => {
  for (const [type, given] of [
    ['match', { put: ['Na', 'K'] }], ['match', { put: ['Na', 'K', 'Zz'] }], ['order', { order: ['Mass', 'Mass', 'Divide', 'Round'] }],
    ['sort', { in: { 'Ice melting': 2 } }], ['sort', { in: { Nope: 0 } }], ['click', { pins: [[15, 15], [16, 16]] }], ['click', { pins: [[15, 101]] }], ['click', { pins: ['x'] }],
  ]) await rejects(check(type, given), /can't be read/);
});

async function quiz(parts = true) {
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId]);
  const q = {};
  for (const type of Object.keys(SPEC)) {
    q[type] = (await one(t, 'select public.create_test_spec_question($1, null, $2, $3, $4::jsonb, null, 4) as id', [testId, type, `Do ${type}`, JSON.stringify(SPEC[type])])).id;
    if (!parts) await s.as(t, 'select public.set_question_part_points($1, false)', [q[type]]);
  }
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: placed } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'manual', true) as id", [testId, c.periods[0].id]);
  await s.owner('update public.assessment_assignments set show_answers = true, attempts_allowed = 1 where id = $1', [placed]);
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  const { r } = await one(kid, 'select public.start_assessment_attempt($1) as r', [placed]);
  const give = (type, given) => one(kid, 'select public.save_assessment_given_answer($1, $2, $3::jsonb, false) as r', [r.attempt_id, q[type], given && JSON.stringify(given)]);
  const finish = async () => {
    await s.as(kid, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
    await s.owner('update public.assessment_assignments set results_released_at = now() where id = $1', [placed]);
    return (await one(kid, 'select public.get_assessment_result($1) as r', [r.attempt_id])).r;
  };
  return { q, testId, placed, paper: Object.fromEntries(r.paper.map((x) => [x.answer_type, x])), give, finish };
}

test('a quiz: mixed up, no key on the page, and partial points', async () => {
  const z = await quiz();
  assert.deepEqual(z.paper.match.ask.items, SPEC.match.items);
  assert.deepEqual([...z.paper.match.ask.answers].sort(), ['Fe', 'K', 'Na', 'Po']);
  assert.equal(z.paper.match.ask.again, false);
  assert.notDeepEqual(z.paper.order.ask.items, SPEC.order.items);
  assert.deepEqual([...z.paper.order.ask.items].sort(), [...SPEC.order.items].sort());
  assert.deepEqual(Object.keys(z.paper.sort.ask).sort(), ['groups', 'items', 'loose']);
  assert.deepEqual(z.paper.click.ask, { picture: PICTURE, pins: 1 });

  await z.give('match', { put: ['Na', 'K', null] });
  await z.give('order', { order: ['Volume', 'Mass', 'Divide', 'Round'] });
  await z.give('sort', RIGHT.sort);
  await z.give('click', { pins: [[40, 40]] });
  const r = await z.finish();
  const of = Object.fromEntries(r.answers.map((a) => [a.answer_type, a]));
  assert.deepEqual([of.match.earned, of.order.earned, of.sort.earned, of.click.earned], [2.67, 2, 4, 0]);
  assert.equal(Number(r.points_earned), 8.67);
  assert.deepEqual(of.match.placed.marks, [true, true, false]);
  assert.deepEqual(of.match.placed.key.answers, SPEC.match.answers);
  assert.equal(of.click.placed.key.areas.length, 3);
});

test('a quiz with partial points off, and nothing answered', async () => {
  const z = await quiz(false);
  await z.give('match', { put: ['Na', 'K', null] });
  await z.give('order', RIGHT.order);
  await z.give('click', RIGHT.click);
  await z.give('click', null);
  const r = await z.finish();
  assert.deepEqual(Object.fromEntries(r.answers.map((a) => [a.answer_type, a.earned])), { match: 0, order: 4, sort: 0, click: 0 });
  // The teacher's results count who answered each: the sort was left out, and the pin taken back.
  const stats = await s.as(t, 'select question_id, on_paper, answered, right_count from public.assessment_item_stats where assessment_assignment_id = $1', [z.placed]);
  const row = Object.fromEntries(stats.map((x) => [Object.keys(z.q).find((k) => z.q[k] === x.question_id), [x.on_paper, x.answered, x.right_count]]));
  assert.deepEqual(row, { match: [1, 1, 0], order: [1, 1, 1], sort: [1, 0, 0], click: [1, 0, 0] });
});

test('an answer used by two items can be used again', async () => {
  const [{ a }] = await s.owner("select private.placed_ask('match', $1::jsonb, 'x') as a", [JSON.stringify(await clean('match', { items: ['a', 'b', 'c'], answers: ['1', '1', '2'] }))]);
  assert.equal(a.again, true);
  assert.deepEqual([...a.answers].sort(), ['1', '2']);
});

test('practice asks them, checks a whole answer, and shows the marks looking back', async () => {
  const { objectiveId } = await createObjective(s, t, 0, 'Placing', c.courseId);
  for (const type of Object.keys(SPEC)) {
    for (let i = 0; i < 3; i += 1) {
      const { q } = await one(t, 'select public.create_spec_question($1, $2, $3, $4::jsonb, null) as q', [objectiveId, type, `${type} ${i}`, JSON.stringify(SPEC[type])]);
      await s.as(t, 'select public.activate_question($1)', [q]);
    }
  }
  const reviewId = await createPublishedReview(s, t, [objectiveId], 'P', c.courseId);
  const assignmentId = await createAssignment(s, t, { reviewId, classId: c.periods[0].id });
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  const { r: a } = await one(kid, 'select public.start_attempt($1) as r', [assignmentId]);
  const seen = new Set();
  for (let i = 0; i < 12; i += 1) {
    const { r: card } = await one(kid, 'select public.next_card($1) as r', [a.attempt_id]);
    const type = card.answer_type;
    assert.ok(card.ask && !JSON.stringify(card.ask).includes('areas'), type);
    const submit = (given) => one(kid, 'select public.submit_given_response($1, $2::jsonb) as r', [card.item_id, JSON.stringify(given)]);
    if (type === 'match') await rejects(submit({ put: ['Na', null, 'Fe'] }), /finish your answer/);
    if (type === 'sort') await rejects(submit({ in: { 'Ice melting': 0 } }), /finish your answer/);
    const right = seen.has(type);
    const wrong = { match: { put: ['Po', 'K', 'Fe'] }, order: { order: ['Round', 'Volume', 'Divide', 'Mass'] }, sort: { in: { ...RIGHT.sort.in, 'Ice melting': 1 } }, click: { pins: [[0, 0]] } };
    const { r } = await submit(right ? RIGHT[type] : wrong[type]);
    assert.equal(r.is_correct, right, type);
    assert.equal(r.placed.correct, right);
    seen.add(type);
  }
  assert.equal(seen.size, 4);
  const [row] = await s.owner('select private.attempt_payload($1, false) as p', [a.attempt_id]);
  const back = row.p.items.find((x) => x.answer_type === 'match' && !x.is_correct);
  assert.deepEqual([back.given.put, back.placed.marks], [['Po', 'K', 'Fe'], [false, true, true]]);
});

test('copies keep the settings; a click question keeps its picture', async () => {
  const { objectiveId } = await createObjective(s, t, 0, 'Copy', c.courseId);
  const { q } = await one(t, "select public.create_spec_question($1, 'click', 'Click one', $2::jsonb, null) as q", [objectiveId, JSON.stringify(SPEC.click)]);
  await s.owner(`insert into storage.objects (bucket_id, name, metadata) values ('question-pictures', $1, '{"size": 100}')`, [`${t}/${PICTURE}.webp`]);
  await rejects(s.as(t, "select public.set_question_pictures($1, '[]')", [q]), /missing/);
  await s.as(t, 'select public.set_question_pictures($1, $2::jsonb)', [q, JSON.stringify([{ id: PICTURE, path: `${t}/${PICTURE}.webp`, width: 100, height: 50, alt: 'Table' }])]);
  const { d } = await one(t, 'select public.duplicate_question($1) as d', [q]);
  const [copy] = await s.owner('select s.spec, p.place from public.question_specs s join public.question_pictures p on p.question_id = s.question_id where s.question_id = $1', [d]);
  assert.equal(copy.place, 'prompt');
  assert.equal(copy.spec.picture, PICTURE);
});
