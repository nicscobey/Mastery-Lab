// Random draws pull whole passage groups (migration
// 20270213120000_mastery_lab_passage_draw.sql; docs/review/passage-draw.md):
// a random block of N draws a passage's questions together, counting as that
// many of the N; every student gets exactly N questions at the block's points;
// N that can't be made exactly is refused before assigning and at the start.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('passage-draw');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const DAY = 86_400_000;

// A teacher, a period and a skill of `count` questions; `groups` are lists of
// indexes that share a passage (in the skill's order).
async function skillWith(count, groups) {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const skill = await createObjective(s, t, count, 'Gases', c.courseId);
  // The skill page's order (oldest first), which a passage's questions keep.
  const qs = (await s.owner('select id from public.questions where objective_id = $1 order by created_at, id', [skill.objectiveId])).map((r) => r.id);
  const passages = [];
  for (const [n, group] of groups.entries()) {
    const [{ id }] = await s.as(t, 'select public.create_passage($1, $2, $3, $4) as id', [skill.objectiveId, `Passage ${n + 1}`, `<p>Text ${n + 1}.</p>`, `Text ${n + 1}.`]);
    for (const i of group) await s.as(t, 'select public.set_question_passage($1, $2)', [qs[i], id]);
    passages.push({ id, questions: group.map((i) => qs[i]) });
  }
  return { t, c, skill: skill.objectiveId, qs, passages };
}

async function assessment(t, c, items, settings = {}) {
  const [{ id }] = await s.as(t, 'select public.new_assessment($1, null) as id', [c.courseId]);
  await s.as(t, 'select public.save_assessment_settings($1, $2::jsonb)', [id, JSON.stringify({ title: 'Gas laws quiz', ...settings })]);
  await s.as(t, 'select public.set_test_items($1, $2::jsonb)', [id, JSON.stringify(items)]);
  return id;
}
const assign = (t, id, c) =>
  s.as(t, 'select public.assign_assessment($1, $2, $3, $4, null, $5, null, null, null)', [
    id, c.periods[0].id, new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + DAY).toISOString(), 'closed',
  ]);
const periodOf = async (id) => (await s.owner('select id from public.assessment_assignments where assessment_id = $1', [id]))[0].id;
async function paperOf(aa, st) {
  return s.owner(
    `select ai.question_id, ai.points, ai.item_id, ai.attempt_id from public.assessment_attempt_items ai
       join public.assessment_attempts at on at.id = ai.attempt_id
      where at.assignment_id = $1 and at.student_id = $2
      order by at.attempt_number desc, ai.position`,
    [aa, st],
  );
}

// Every passage on the paper is there whole: all its questions, together, in their own order.
function assertWholeGroups(order, passages) {
  for (const p of passages) {
    const at = order.indexOf(p.questions[0]);
    const any = p.questions.filter((q) => order.includes(q));
    if (any.length === 0) continue;
    assert.ok(at >= 0, 'a passage on the paper has its first question too');
    assert.deepEqual(order.slice(at, at + p.questions.length), p.questions, 'whole, together and in order');
  }
}

test('as the student: exactly N, whole passage groups, together and in order, at the block\'s points', async () => {
  // Passage A (3), passage B (2), three questions on their own. N = 4 can't be
  // made from singles alone, so every paper has a group.
  const { t, c, skill, qs, passages } = await skillWith(8, [[0, 1, 2], [3, 4]]);
  const id = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 4, points: 2 }]);
  await assign(t, id, c);
  const aa = await periodOf(id);
  const papers = new Set();
  for (let i = 0; i < 10; i += 1) {
    const st = await enrollStudent(s, c.periods[0].code, `drawn${i}`);
    await s.as(st, 'select public.start_assessment_attempt($1, null)', [aa]);
    const paper = await paperOf(aa, st);
    const order = paper.map((r) => r.question_id);
    assert.equal(order.length, 4, 'exactly N');
    assert.equal(new Set(order).size, 4);
    assert.ok(order.every((q) => qs.includes(q)));
    assert.ok(paper.every((r) => Number(r.points) === 2), 'the same points each');
    assertWholeGroups(order, passages);
    assert.ok(passages.some((p) => order.includes(p.questions[0])), 'singles alone can\'t make 4');
    papers.add([...order].sort().join());
    if (i === 0) {
      // The student reads the passages of their own paper's questions only.
      const seen = await s.as(st, 'select question_id, passage_id from public.passages_for_questions($1)', [qs]);
      const onPaper = passages.filter((p) => order.includes(p.questions[0]));
      assert.deepEqual(seen.map((r) => r.question_id).sort(), onPaper.flatMap((p) => p.questions).sort());
    }
    // A second start resumes the same paper (papers already dealt stay as dealt).
    await s.as(st, 'select public.start_assessment_attempt($1, null)', [aa]);
    assert.deepEqual((await paperOf(aa, st)).map((r) => r.question_id), order);
  }
  assert.ok(papers.size > 1, 'still random');
});

test('shuffled: a drawn passage\'s questions stay together in their own order', async () => {
  const { t, c, skill, qs, passages } = await skillWith(9, [[0, 1, 2], [3, 4]]);
  const id = await assessment(t, c, [
    { kind: 'question', question_id: qs[8], points: 1 },
    { kind: 'random', objective_id: skill, count: 6, points: 1 },
  ], { shuffle_questions: true });
  await assign(t, id, c);
  const aa = await periodOf(id);
  const orders = new Set();
  for (let i = 0; i < 8; i += 1) {
    const st = await enrollStudent(s, c.periods[0].code, `mixed${i}`);
    await s.as(st, 'select public.start_assessment_attempt($1, null)', [aa]);
    const order = (await paperOf(aa, st)).map((r) => r.question_id);
    assert.equal(order.length, 7);
    assertWholeGroups(order, passages);
    orders.add(order.join());
  }
  assert.ok(orders.size > 1, 'still shuffled');
});

test('only passages: N that can\'t be made exactly is refused before assigning; a group bigger than N never comes', async () => {
  const { t, c, skill, qs, passages } = await skillWith(6, [[0, 1, 2], [3, 4, 5]]);
  // 4 from groups of 3 and 3: enough questions, but not exactly.
  const four = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 4, points: 1 }]);
  await rejects(assign(t, four, c), '23514', /can't be made from whole passage groups/);
  // 2: both groups are bigger than N.
  const two = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 2, points: 1 }]);
  await rejects(assign(t, two, c), '23514', /can't be made from whole passage groups/);
  // 7: more than the skill has (the old message).
  const seven = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 7, points: 1 }]);
  await rejects(assign(t, seven, c), '23514', /more questions than its skill has/);
  // Printing says the same.
  await rejects(s.as(t, "select public.create_print_set($1, 'same', 1, '{}'::jsonb)", [four]), '23514', /whole passage groups/);

  // 3: exactly one whole group each; 6: both, N exactly filled by groups.
  const three = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 3, points: 1 }]);
  await assign(t, three, c);
  const six = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 6, points: 1 }]);
  await assign(t, six, c);
  const seen = new Set();
  for (let i = 0; i < 8; i += 1) {
    const st = await enrollStudent(s, c.periods[0].code, `groups${i}`);
    await s.as(st, 'select public.start_assessment_attempt($1, null)', [await periodOf(three)]);
    const order = (await paperOf(await periodOf(three), st)).map((r) => r.question_id);
    assert.ok(passages.some((p) => p.questions.join() === order.join()), 'one whole passage, in order');
    seen.add(order.join());
    await s.as(st, 'select public.start_assessment_attempt($1, null)', [await periodOf(six)]);
    const both = (await paperOf(await periodOf(six), st)).map((r) => r.question_id);
    assert.equal(both.length, 6);
    assert.deepEqual([...both].sort(), [...qs].sort());
    assertWholeGroups(both, passages);
  }
  assert.equal(seen.size, 2, 'either passage can come');
});

test('draft and archived questions stay behind; their passage\'s other questions still come together; a one-question passage is one question', async () => {
  // Passage A: 0, 1, 2 (2 is a draft); passage B: 3, 4 (4 archived); passage C: 5 alone.
  const { t, c, skill, qs } = await skillWith(6, [[0, 1, 2], [3, 4], [5]]);
  await s.owner("update public.questions set status = 'draft' where id = $1", [qs[2]]);
  await s.owner("update public.questions set status = 'archived' where id = $1", [qs[4]]);
  // Groups now: A {0, 1}, B {3}, C {5}. 3 must be A plus one of B or C... or B + C + nothing: 2 can't take a part of A.
  const id = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 3, points: 1 }]);
  await assign(t, id, c);
  const aa = await periodOf(id);
  for (let i = 0; i < 6; i += 1) {
    const st = await enrollStudent(s, c.periods[0].code, `status${i}`);
    await s.as(st, 'select public.start_assessment_attempt($1, null)', [aa]);
    const order = (await paperOf(aa, st)).map((r) => r.question_id);
    assert.equal(order.length, 3);
    assert.ok(!order.includes(qs[2]) && !order.includes(qs[4]), 'never a draft or archived question');
    assert.deepEqual(order.slice(order.indexOf(qs[0]), order.indexOf(qs[0]) + 2), [qs[0], qs[1]], 'A comes whole (its active questions)');
  }
});

test('another attempt draws a fresh exact paper; the first paper stays as dealt', async () => {
  const { t, c, skill, passages } = await skillWith(7, [[0, 1, 2], [3, 4]]);
  const id = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 5, points: 1 }]);
  await assign(t, id, c);
  const aa = await periodOf(id);
  const st = await enrollStudent(s, c.periods[0].code, 'again');
  const [{ start }] = await s.as(st, 'select public.start_assessment_attempt($1, null) as start', [aa]);
  const first = (await paperOf(aa, st)).map((r) => r.question_id);
  await s.as(st, 'select public.submit_assessment_attempt($1)', [start.attempt_id]);
  await s.as(t, 'select public.allow_another_attempt($1, $2)', [aa, st]);
  await s.as(st, 'select public.start_assessment_attempt($1, null)', [aa]);
  const rows = await s.owner(
    `select at.attempt_number, ai.question_id from public.assessment_attempt_items ai
       join public.assessment_attempts at on at.id = ai.attempt_id
      where at.assignment_id = $1 and at.student_id = $2 order by at.attempt_number, ai.position`,
    [aa, st],
  );
  const byAttempt = (n) => rows.filter((r) => r.attempt_number === n).map((r) => r.question_id);
  assert.deepEqual(byAttempt(1), first, 'the first paper is unchanged');
  assert.equal(byAttempt(2).length, 5);
  assertWholeGroups(byAttempt(2), passages);
});

test('if the skill changes after assigning so N can\'t be made, the start is refused with the passage message (fails closed)', async () => {
  const { t, c, skill, qs, passages } = await skillWith(4, [[0, 1], [2, 3]]);
  const id = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 2, points: 1 }]);
  await assign(t, id, c);
  // Move a question from the first passage to the second: groups of 1 and 3, so 2 can't be made.
  await s.as(t, 'select public.set_question_passage($1, $2)', [qs[1], passages[1].id]);
  const st = await enrollStudent(s, c.periods[0].code, 'late');
  await rejects(s.as(st, 'select public.start_assessment_attempt($1, null)', [await periodOf(id)]), '23514', /whole passage groups/);
  assert.deepEqual(await paperOf(await periodOf(id), st), [], 'no paper dealt');
});

test('printing: every version draws whole groups, together and in order', async () => {
  const { t, c, skill, qs, passages } = await skillWith(8, [[0, 1, 2], [3, 4]]);
  const id = await assessment(t, c, [{ kind: 'random', objective_id: skill, count: 4, points: 1 }], { shuffle_questions: true });
  const [{ id: setId }] = await s.as(t, "select public.create_print_set($1, 'versions', 6, '{}'::jsonb) as id", [id]);
  const versions = await s.as(t, 'select paper from public.print_versions where set_id = $1 order by number', [setId]);
  assert.equal(versions.length, 6);
  for (const v of versions) {
    const order = v.paper.map((q) => q.question_id);
    assert.equal(order.length, 4);
    assert.ok(order.every((q) => qs.includes(q)));
    assertWholeGroups(order, passages);
  }
  const [{ id: same }] = await s.as(t, "select public.create_print_set($1, 'same', 30, '{}'::jsonb) as id", [id]);
  const one = await s.as(t, 'select paper from public.print_versions where set_id = $1', [same]);
  assert.equal(one.length, 1, 'the same version for everyone');
  assertWholeGroups(one[0].paper.map((q) => q.question_id), passages);
});

test('the draw\'s functions are internal: a teacher or student can\'t call them', async () => {
  const { t, skill } = await skillWith(2, []);
  await rejects(s.as(t, 'select * from private.random_draw(gen_random_uuid(), $1, 1)', [skill]), '42501');
  await rejects(s.as(t, 'select private.passage_draw_fits(array[1], 1)'), '42501');
  const fits = async (sizes, n) => (await s.owner('select private.passage_draw_fits($1::int[], $2) as ok', [sizes, n]))[0].ok;
  assert.equal(await fits([3, 3], 4), false);
  assert.equal(await fits([3, 2, 2], 4), true, 'two 2s, not the 3');
  assert.equal(await fits([3, 1], 4), true);
  assert.equal(await fits([], 1), false);
  assert.equal(await fits([1, 1, 1], 3), true);
});
