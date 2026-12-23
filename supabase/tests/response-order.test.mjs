// Regression tests for response-order verification (migration
// 20261201120000). Corrupted histories are created deliberately as the table
// owner by disabling the append-only triggers inside one transaction; the
// RPCs themselves can never produce them.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, sleep } from './lib/db.mjs';
import {
  answer, buildCourse, createAdmin, dealCard, enrollStudent, responseOrder, startAttempt,
} from './lib/fixtures.mjs';

const DUE_IN_SECONDS = 25;
let s;
let course;
let dueAt;
const students = {};
const attempts = {};

async function responseId(student, seq) {
  const [row] = await s.owner(
    'select id from public.question_responses where assignment_id = $1 and student_id = $2 and response_seq = $3',
    [course.assignmentId, student, seq],
  );
  return row.id;
}

// Runs `statements` as the owner with the append-only triggers disabled, then
// re-enables them, all in one transaction.
async function corrupt(statements) {
  await s.begin();
  try {
    await s.query('alter table public.mastery_snapshots disable trigger mastery_snapshots_append_only');
    await s.query('alter table public.question_responses disable trigger question_responses_append_only');
    for (const [sql, params] of statements) {
      await s.query(sql, params);
    }
    await s.query('alter table public.question_responses enable trigger question_responses_append_only');
    await s.query('alter table public.mastery_snapshots enable trigger mastery_snapshots_append_only');
    await s.commit();
  } catch (error) {
    await s.rollback();
    throw error;
  }
}

before(async () => {
  s = await Session.open('response-order');
  const admin = await createAdmin(s);
  course = await buildCourse(s, admin, { dueInSeconds: DUE_IN_SECONDS });
  [{ due_at: dueAt }] = await s.owner('select due_at from public.assignments where id = $1', [course.assignmentId]);

  for (const name of ['valid', 'gap', 'disorder', 'regrade']) {
    students[name] = await enrollStudent(s, course.code, name);
    attempts[name] = await startAttempt(s, students[name], course.assignmentId);
    attempts[name].items = [];
    for (let i = 0; i < 5; i += 1) {
      const card = await dealCard(s, students[name], attempts[name].attempt_id);
      await answer(s, students[name], card.item_id, true);
      attempts[name].items.push(card);
    }
  }
});

after(async () => {
  await s.close();
});

test('normal inserts cannot create a gap, a duplicate or an out-of-order response', async () => {
  const student = students.valid;
  // A sixth card, dealt but not answered through the RPC.
  const item = await dealCard(s, student, attempts.valid.attempt_id);
  const [{ question_id: questionId, objective_id: objectiveId, choice }] = await s.owner(
    `select ai.question_id, ai.objective_id, k.correct_choice_id as choice
       from public.attempt_items ai join public.question_answer_keys k on k.question_id = ai.question_id
      where ai.id = $1`,
    [item.item_id],
  );
  const insert = (seq, answeredAt) => s.owner(
    `insert into public.question_responses (attempt_item_id, attempt_id, assignment_id, student_id,
       objective_id, question_id, selected_choice_id, is_correct, answered_at, response_seq)
     values ($1, $2, $3, $4, $5, $6, $7, true, $8, $9)`,
    [item.item_id, attempts.valid.attempt_id, course.assignmentId, student, objectiveId, questionId, choice, answeredAt, seq],
  );
  await assert.rejects(insert(7, new Date()), /response_seq must be 6/, 'gap rejected');
  await assert.rejects(insert(5, new Date()), /response_seq must be 6/, 'duplicate rejected');
  await assert.rejects(insert(6, new Date(Date.now() - 3600e3)), /answered_at cannot be earlier/, 'out-of-order rejected');
  const order = await responseOrder(s, course.assignmentId, student);
  assert.deepEqual(order.seqs, [1, 2, 3, 4, 5]);
});

test('corrupt histories (as the owner, bypassing the append-only triggers)', async () => {
  // Gap: delete response 3 (and its snapshot).
  const gapId = await responseId(students.gap, 3);
  // Disorder: move response 2 after the deadline, so responses 3-5 are
  // earlier than a previous response and the eligible set is no longer a prefix.
  const disorderId = await responseId(students.disorder, 2);
  // Regrade: flip the stored correctness of response 2.
  const regradeId = await responseId(students.regrade, 2);
  await corrupt([
    ['delete from public.mastery_snapshots where response_id = $1', [gapId]],
    ['delete from public.question_responses where id = $1', [gapId]],
    ['delete from public.mastery_snapshots where response_id = $1', [disorderId]],
    [`update public.question_responses set answered_at = $2::timestamptz + interval '1 hour' where id = $1`, [disorderId, dueAt]],
    ['update public.question_responses set is_correct = false where id = $1', [regradeId]],
  ]);
  assert.deepEqual((await responseOrder(s, course.assignmentId, students.gap)).seqs, [1, 2, 4, 5]);
  assert.equal((await responseOrder(s, course.assignmentId, students.disorder)).monotonic, false);
});

test('finalization records corrupted ordering instead of failing for the class', async () => {
  const wait = new Date(dueAt).getTime() - Date.now() + 500;
  if (wait > 0) await sleep(wait);

  const [{ r }] = await s.as(course.teacherId, 'select public.finalize_assignment($1) as r', [course.assignmentId]);
  assert.equal(r.finalized, 4, JSON.stringify(r));
  assert.equal(r.mismatches, 3, JSON.stringify(r));

  const results = Object.fromEntries(
    (await s.owner(
      `select student_id, eligible_response_count as count, last_eligible_response_seq as last_seq,
              verification_mismatch as mismatch, discrepancy_count, best_response_seq
         from public.assignment_results where assignment_id = $1`,
      [course.assignmentId],
    )).map((row) => [row.student_id, row]),
  );
  const kinds = async (student) => (await s.owner(
    `select kind, response_seq from public.assignment_result_discrepancies d
       left join public.question_responses r on r.id = d.response_id
      where d.assignment_id = $1 and d.student_id = $2 order by d.id`,
    [course.assignmentId, student],
  )).map((d) => `${d.kind}:${d.response_seq ?? '-'}`);

  // Valid history: strict equality, not flagged.
  assert.deepEqual(
    { count: results[students.valid].count, last: results[students.valid].last_seq, mismatch: results[students.valid].mismatch },
    { count: 5, last: 5, mismatch: false },
  );
  assert.deepEqual(await kinds(students.valid), []);

  // Gap: 4 eligible responses, last seq 5, flagged with response_order rows,
  // and with the scores the missing right answer changed.
  assert.deepEqual(
    { count: results[students.gap].count, last: results[students.gap].last_seq, mismatch: results[students.gap].mismatch },
    { count: 4, last: 5, mismatch: true },
  );
  assert.deepEqual(await kinds(students.gap), ['response_order:4', 'response_order:5', 'snapshot_overall:4', 'snapshot_overall:5', 'best_score:-', 'progress_best:-']);

  // Disorder: response 2 is after the deadline; 1,3,4,5 are eligible.
  assert.deepEqual(
    { count: results[students.disorder].count, last: results[students.disorder].last_seq, mismatch: results[students.disorder].mismatch },
    { count: 4, last: 5, mismatch: true },
  );
  assert.deepEqual(await kinds(students.disorder), ['response_order:3', 'response_order:4', 'response_order:5', 'snapshot_overall:3', 'snapshot_overall:4', 'snapshot_overall:5', 'best_score:-', 'progress_best:-']);

  // Regrade: ordering intact (count = last), flagged for the regrade only.
  assert.deepEqual(
    { count: results[students.regrade].count, last: results[students.regrade].last_seq, mismatch: results[students.regrade].mismatch },
    { count: 5, last: 5, mismatch: true },
  );
  assert.deepEqual(await kinds(students.regrade), ['regrade:2']);
});

test('the relaxed check still rejects an unflagged result whose last seq differs from the count', async () => {
  const student = students.valid;
  // to_jsonb keeps full microsecond timestamps (JS Date would truncate them
  // and break the composite foreign keys that include answered_at).
  const [{ result }] = await s.owner(
    'select to_jsonb(ar) as result from public.assignment_results ar where assignment_id = $1 and student_id = $2',
    [course.assignmentId, student],
  );
  await s.begin();
  try {
    await s.query('alter table public.assignment_results disable trigger assignment_results_immutable');
    await s.query('delete from public.assignment_results where assignment_id = $1 and student_id = $2', [course.assignmentId, student]);
    const reinsert = (count, mismatch) => s.query(
      `insert into public.assignment_results
         select (jsonb_populate_record(null::public.assignment_results, $1::jsonb
                  || jsonb_build_object('eligible_response_count', $2::int,
                                        'verification_mismatch', $3::boolean,
                                        'discrepancy_count', case when $3::boolean then 1 else 0 end))).*`,
      [JSON.stringify(result), count, mismatch],
    );
    await s.query('savepoint probe');
    await assert.rejects(reinsert(4, false), /assignment_results_last_seq_is_count/);
    await s.query('rollback to savepoint probe');
    await reinsert(4, true); // allowed only when flagged
  } finally {
    await s.rollback();
  }
});
