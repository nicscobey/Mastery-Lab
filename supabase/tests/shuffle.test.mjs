// Migration 14: per-question shuffle_choices.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createClass, createPublishedReview, createTeacher, enrollStudent, practice, teacherCourse,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('shuffle');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const CHOICES = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];

// Objective with 10 active 6-choice questions; `fixed` of them keep their order.
async function objectiveWith(teacher, fixed) {
  const [{ id }] = await s.as(teacher, `select public.create_objective($1, null, null, 'Shuffle', null) as id`, [
    await teacherCourse(s, teacher),
  ]);
  const ids = [];
  for (let i = 0; i < 10; i += 1) {
    const shuffle = i >= fixed;
    const [{ q }] = await s.as(
      teacher,
      i % 2 === 0 && shuffle
        // Omit the argument: the default must be "shuffle".
        ? `select public.create_question($1, $2, $3::text[], 1, null) as q`
        : `select public.create_question($1, $2, $3::text[], 1, null, $4) as q`,
      i % 2 === 0 && shuffle ? [id, `Q${i}`, CHOICES] : [id, `Q${i}`, CHOICES, shuffle],
    );
    await s.as(teacher, 'select public.activate_question($1)', [q]);
    ids.push({ id: q, shuffle });
  }
  return { objectiveId: id, questions: ids };
}

test('shuffle_choices defaults to true and is stored as given', async () => {
  const teacher = await createTeacher(s, admin);
  const { questions } = await objectiveWith(teacher, 3);
  const rows = await s.as(teacher, 'select id, shuffle_choices from public.questions where id = any($1::uuid[])', [questions.map((q) => q.id)]);
  const stored = new Map(rows.map((r) => [r.id, r.shuffle_choices]));
  for (const q of questions) assert.equal(stored.get(q.id), q.shuffle, `question ${q.id}`);
});

test('fixed-order questions are issued in authored order; shuffled ones are permuted', async () => {
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher);
  const { objectiveId, questions } = await objectiveWith(teacher, 5);
  const reviewId = await createPublishedReview(s, teacher, [objectiveId]);
  const assignmentId = await createAssignment(s, teacher, { reviewId, classId, mode: 'formative', questionsPerAttempt: 10 });

  let shuffledSeen = 0;
  // Several students, so a shuffled question is very unlikely to keep its order every time.
  for (let n = 0; n < 4; n += 1) {
    const student = await enrollStudent(s, code);
    const { itemIds } = await practice(s, student, assignmentId, 10, true);
    const items = await s.owner(
      `select ai.question_id,
              array(select ch.position from unnest(ai.choice_order) with ordinality o(cid, i)
                    join public.question_choices ch on ch.id = o.cid order by o.i) as positions
         from public.attempt_items ai where ai.id = any($1::uuid[])`,
      [itemIds],
    );
    assert.equal(items.length, 10);
    for (const item of items) {
      const q = questions.find((x) => x.id === item.question_id);
      const inOrder = item.positions.every((p, i) => p === i + 1);
      assert.equal(item.positions.length, 6);
      if (!q.shuffle) assert.ok(inOrder, `fixed question ${q.id} issued as ${item.positions}`);
      else if (!inOrder) shuffledSeen += 1;
    }
  }
  // 5 shuffled questions x 4 students; each stays in order with p = 1/720.
  assert.ok(shuffledSeen >= 15, `only ${shuffledSeen} of 20 shuffled items were permuted`);
});

test('update keeps the setting unless given; duplicate copies it; issued questions are frozen', async () => {
  const teacher = await createTeacher(s, admin);
  const { classId, code } = await createClass(s, teacher);
  const { objectiveId, questions } = await objectiveWith(teacher, 1);
  const fixed = questions[0].id;
  const value = async (id) => (await s.as(teacher, 'select shuffle_choices as v from public.questions where id = $1', [id]))[0].v;

  // Omitted (null) keeps false; explicit true changes it; explicit false changes it back.
  await s.as(teacher, `select public.update_question($1, $2, 'Q0 edited', $3::text[], 2, null)`, [fixed, objectiveId, CHOICES]);
  assert.equal(await value(fixed), false);
  await s.as(teacher, `select public.update_question($1, $2, 'Q0 edited', $3::text[], 2, null, true)`, [fixed, objectiveId, CHOICES]);
  assert.equal(await value(fixed), true);
  await s.as(teacher, `select public.update_question($1, $2, 'Q0 edited', $3::text[], 2, null, false)`, [fixed, objectiveId, CHOICES]);
  assert.equal(await value(fixed), false);

  const [{ copy }] = await s.as(teacher, 'select public.duplicate_question($1) as copy', [fixed]);
  assert.equal(await value(copy), false);

  const reviewId = await createPublishedReview(s, teacher, [objectiveId]);
  const assignmentId = await createAssignment(s, teacher, { reviewId, classId, mode: 'formative', questionsPerAttempt: 10 });
  const student = await enrollStudent(s, code);
  await practice(s, student, assignmentId, 10, true); // deals every question, including the fixed one
  await assert.rejects(
    s.as(teacher, `select public.update_question($1, $2, 'Q0 edited', $3::text[], 2, null, true)`, [fixed, objectiveId, CHOICES]),
    /issued questions cannot be edited/,
  );
  // The freeze trigger is the backstop even for privileged SQL.
  await assert.rejects(s.owner('update public.questions set shuffle_choices = true where id = $1', [fixed]), /has been issued and is frozen/);
});

test('re-created RPCs keep the privilege model', async () => {
  const rows = await s.owner(
    `select p.oid::regprocedure::text as sig,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
            has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
            p.prosecdef as definer
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('create_question', 'update_question', 'duplicate_question')
      order by 1`,
  );
  assert.equal(rows.length, 3, `expected one signature each: ${rows.map((r) => r.sig)}`);
  for (const r of rows) {
    assert.ok(r.auth && !r.anon && r.definer, JSON.stringify(r));
  }
});
