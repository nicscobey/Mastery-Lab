// End-to-end behaviour through the public RPCs, run as real "authenticated"
// sessions with RLS in force.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session, sleep } from './lib/db.mjs';
import {
  answer, buildCourse, createAdmin, createAssignment, createClass, createPublishedReview, createTeacher,
  createUser, dealCard, enrollStudent, masteryMismatches, practice, responseOrder, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('functional');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

test('sign-up: profile + student role only, metadata ignored; Auth role can fire the trigger', async () => {
  const id = await createUser(s, 'signup');
  const roles = await s.owner('select role from public.user_roles where user_id = $1', [id]);
  assert.deepEqual(roles.map((r) => r.role), ['student']);
  const [{ member }] = await s.owner(`select pg_has_role(current_user, 'supabase_auth_admin', 'MEMBER') as member`);
  if (member) {
    // Insert as supabase_auth_admin, which has no access to schema "private".
    const authId = (await s.owner('select gen_random_uuid() as id'))[0].id;
    await s.begin();
    await s.query('set local role supabase_auth_admin');
    await s.query(`insert into auth.users (id, aud, role, email, email_confirmed_at)
                   values ($1, 'authenticated', 'authenticated', $2, now())`, [authId, `auth-${authId}@mastery.test`]);
    await s.commit();
    const [{ n }] = await s.owner('select count(*)::int as n from public.profiles where id = $1', [authId]);
    assert.equal(n, 1);
  }
});

test('teacher invitations are email-bound and code_hash is never readable', async () => {
  const other = await createUser(s, 'other');
  const target = await createUser(s, 'target');
  const [{ email }] = await s.owner('select email from auth.users where id = $1', [target]);
  const [{ code }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [email]);
  assert.equal((await s.as(other, 'select public.redeem_teacher_invite($1) as r', [code]))[0].r.status, 'invalid');
  assert.equal((await s.as(target, 'select public.redeem_teacher_invite($1) as r', [code]))[0].r.status, 'redeemed');
  await assert.rejects(s.as(admin, 'select code_hash from public.teacher_invitations'), /permission denied/);
  await assert.rejects(s.as(other, `select public.create_teacher_invite('x@y.z')`), /admin role required/);
});

test('cross-teacher isolation, including direct SQL', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const teacher2 = await createTeacher(s, admin);
  const { classId: otherClass } = await createClass(s, teacher2, 'Other');
  assert.equal((await s.as(teacher2, 'select count(*)::int as n from public.questions'))[0].n, 0);
  await assert.rejects(s.as(teacher2, `select public.update_class($1, 'x', null, null)`, [course.classId]), /not found or not permitted/);
  await assert.rejects(
    s.as(teacher2, `select public.create_assignment($1, $2, 'formative', now(), null, 5)`, [course.reviewId, otherClass]),
    /not found or not permitted/,
  );
  await assert.rejects(
    s.owner(`insert into public.assignments (teacher_id, review_id, class_id, mode, opens_at, questions_per_attempt)
             values ($1, $2, $3, 'formative', now(), 5)`, [teacher2, course.reviewId, otherClass]),
    // The same-class check (migration 2 of the redesign) fires before the foreign key.
    /foreign key|its own class/,
  );
  await assert.rejects(s.as(course.teacherId, `update public.classes set name = 'x'`), /permission denied/);
});

test('practice: no answers before submission, interleaved loop, contiguous sequence, consistent mastery', async () => {
  const course = await buildCourse(s, admin, { objectives: 2, questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code.toLowerCase());
  assert.equal((await s.as(student, 'select count(*)::int as n from public.question_answer_keys'))[0].n, 0);
  assert.equal((await s.as(student, 'select count(*)::int as n from public.questions'))[0].n, 0);
  await assert.rejects(s.as(student, `insert into public.classes (teacher_id, name) values ($1, 'x')`, [student]), /permission denied/);

  const session = await startAttempt(s, student, course.assignmentId);
  assert.equal(session.items.length, 0, 'a new session deals no cards');
  const dealt = [];
  for (let i = 0; i < 21; i += 1) {
    const card = await dealCard(s, student, session.attempt_id);
    assert.ok(!('correct_choice_id' in card) && !('explanation' in card), 'a card never carries its answer');
    const again = await dealCard(s, student, session.attempt_id);
    assert.equal(again.item_id, card.item_id, 'next_card returns the open card until it is answered');
    const [row] = await s.owner('select question_id as q, objective_id as o from public.attempt_items where id = $1', [card.item_id]);
    dealt.push(row);
    await answer(s, student, card.item_id, true);
  }
  const first19 = dealt.slice(0, 19);
  assert.equal(new Set(first19.map((d) => d.q)).size, 19, 'never-answered questions come first: 19 distinct');
  assert.ok(first19.every((d, i) => i === 0 || d.o !== first19[i - 1].o), 'objectives alternate (interleaved)');
  // Card 19 completes objective A's 10th question (mastered). Card 20 is a
  // "4th card" with both kinds present, so it comes from mastered A: a repeat
  // spaced at least 5 cards after its last deal. Card 21 is B's 10th.
  const [a1] = dealt;
  assert.equal(dealt[19].o, a1.o, 'card 20 comes from the mastered objective');
  assert.ok(first19.some((d) => d.q === dealt[19].q), 'card 20 is a repeat');
  const lastSeen = first19.map((d) => d.q).lastIndexOf(dealt[19].q);
  assert.ok(19 - lastSeen > 5, 'spacing: at least 5 other cards since it was last dealt');
  assert.notEqual(dealt[20].o, a1.o, 'card 21 returns to the unmastered objective');
  assert.equal(new Set(dealt.map((d) => d.q)).size, 20);
  await s.as(student, 'select public.complete_attempt($1)', [session.attempt_id]);

  const [progress] = await s.as(student, 'select current_pct, best_pct_before_due from public.assignment_progress');
  assert.equal(Number(progress.current_pct), 100);
  assert.equal(Number(progress.best_pct_before_due), 100);
  const order = await responseOrder(s, course.assignmentId, student);
  assert.ok(order.contiguous && order.monotonic && order.seqs.length === 21);
  assert.deepEqual(await masteryMismatches(s, course.assignmentId, student), []);
});

test('pool invariant, frozen questions and append-only history', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  const { itemIds } = await practice(s, student, course.assignmentId, 1, true);
  const q = course.objectives[0].questionIds[0];
  await assert.rejects(s.as(course.teacherId, 'select public.archive_question($1)', [q]), /pool invariant P/);
  await assert.rejects(s.owner(`update public.questions set status = 'archived' where id = $1`, [q]), /pool invariant P/);
  const [{ issued }] = await s.owner(
    'select question_id as issued from public.attempt_items where id = $1', [itemIds[0]]);
  await assert.rejects(s.owner(`update public.questions set prompt = 'x' where id = $1`, [issued]), /frozen/);
  await assert.rejects(s.owner(`update public.question_choices set body = 'x' where question_id = $1`, [issued]), /frozen/);
  await assert.rejects(s.owner('delete from public.question_responses where student_id = $1', [student]), /append-only/);
  await assert.rejects(s.as(course.teacherId, 'select public.archive_objective($1)', [course.objectives[0].objectiveId]), /live assignment/);
  await assert.rejects(s.as(course.teacherId, 'select public.delete_assignment($1)', [course.assignmentId]), /assignment_has_history/);
});

test('finalization, all-wrong 0% result, overrides, removal and history', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10, dueInSeconds: 15 });
  const good = await enrollStudent(s, course.code);
  const poor = await enrollStudent(s, course.code);
  for (const [student, correct] of [[good, true], [poor, false]]) {
    const { attemptId } = await practice(s, student, course.assignmentId, 10, correct);
    await s.as(student, 'select public.complete_attempt($1)', [attemptId]);
  }
  const early = (await s.as(course.teacherId, 'select public.finalize_assignment($1) as r', [course.assignmentId]))[0].r;
  assert.equal(early.pending, 2);
  await assert.rejects(s.as(course.teacherId, 'select public.archive_assignment($1)', [course.assignmentId]), /every effective deadline/);

  const [{ due_at: dueAt }] = await s.owner('select due_at from public.assignments where id = $1', [course.assignmentId]);
  await sleep(Math.max(0, new Date(dueAt).getTime() - Date.now() + 500));
  const fin = (await s.as(course.teacherId, 'select public.finalize_assignment($1) as r', [course.assignmentId]))[0].r;
  assert.deepEqual([fin.finalized, fin.mismatches], [2, 0]);
  const again = (await s.as(course.teacherId, 'select public.finalize_assignment($1) as r', [course.assignmentId]))[0].r;
  assert.deepEqual([again.finalized, again.already_finalized], [0, 2]);

  const [poorResult] = await s.owner(
    'select final_pct, best_response_seq, eligible_response_count from public.assignment_results where student_id = $1', [poor]);
  assert.equal(Number(poorResult.final_pct), 0);
  assert.equal(poorResult.best_response_seq, 1, 'all-wrong: best response is the first eligible response');
  await assert.rejects(s.owner('update public.assignment_results set final_pct = 50 where student_id = $1', [poor]), /append-only/);

  await s.as(course.teacherId, `select public.override_grade($1, $2, 75, 'IEP accommodation', 'Adjusted after review')`,
    [course.assignmentId, poor]);
  const [grade] = await s.as(poor, 'select final_pct, adjusted_pct, effective_pct, student_explanation, internal_reason from public.student_assignment_grades');
  assert.deepEqual(
    [Number(grade.final_pct), Number(grade.adjusted_pct), Number(grade.effective_pct), grade.student_explanation, grade.internal_reason],
    [0, 75, 75, 'Adjusted after review', null],
  );
  assert.equal((await s.as(poor, 'select count(*)::int as n from public.grade_override_internal_notes'))[0].n, 0);

  const late = await startAttempt(s, poor, course.assignmentId);
  assert.ok((await dealCard(s, poor, late.attempt_id)).item_id, 'practice continues after finalization');
  await s.as(course.teacherId, 'select public.remove_student($1, $2)', [course.classId, poor]);
  assert.equal((await s.as(poor, 'select count(*)::int as n from public.my_grade_history'))[0].n, 1);
  assert.equal((await s.as(poor, 'select count(*)::int as n from public.my_attempt_history'))[0].n, 2);
  const readOnly = (await s.as(poor, 'select public.get_attempt($1) as p', [late.attempt_id]))[0].p;
  assert.ok(readOnly.read_only && readOnly.items.length === 0 && readOnly.unanswered_count > 0);
  await assert.rejects(s.as(poor, 'select public.start_attempt($1)', [course.assignmentId]), /not found or not permitted/);
  assert.equal((await s.as(poor, 'select count(*)::int as n from public.my_assignments'))[0].n, 0);
});

test('extensions, formative rules and duplicate assignment', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await enrollStudent(s, course.code);
  await s.as(course.teacherId, `select public.extend_deadline($1, now() + interval '2 days', 'Snow day')`, [course.assignmentId]);
  await s.as(course.teacherId, `select public.extend_student_deadline($1, $2, now() + interval '5 days', 'Accommodation')`,
    [course.assignmentId, student]);
  const [mine] = await s.as(student, 'select due_at from public.my_assignments where assignment_id = $1', [course.assignmentId]);
  assert.ok(new Date(mine.due_at).getTime() - Date.now() > 4 * 86400e3);
  assert.equal((await s.as(student, 'select count(*)::int as n from public.assignment_deadline_changes'))[0].n, 0);
  await assert.rejects(s.as(course.teacherId, `select public.extend_deadline($1, now() + interval '1 hour', 'x')`, [course.assignmentId]), /later than the current/);
  await assert.rejects(s.owner(`update public.assignments set due_at = due_at + interval '1 day' where id = $1`, [course.assignmentId]), /only through extend_deadline/);
  await assert.rejects(
    s.as(course.teacherId, `select public.create_assignment($1, $2, 'formative', now(), null, 5)`, [course.reviewId, course.classId]),
    /already assigned/,
  );

  const review2 = await createPublishedReview(s, course.teacherId, [course.objectives[0].objectiveId], 'Formative');
  const formative = await createAssignment(s, course.teacherId, { reviewId: review2, classId: course.classId, mode: 'formative' });
  await assert.rejects(s.as(course.teacherId, 'select public.finalize_assignment($1)', [formative]), /never finalized/);
  await assert.rejects(s.as(course.teacherId, `select public.extend_deadline($1, now() + interval '1 day', 'x')`, [formative]), /formative/);
  await s.as(course.teacherId, `select public.set_formative_due_date($1, now() + interval '3 days')`, [formative]);
  await s.as(course.teacherId, `select public.set_formative_due_date($1, now() + interval '1 day')`, [formative]);
  await s.as(course.teacherId, 'select public.delete_assignment($1)', [formative]);
  assert.equal((await s.owner('select count(*)::int as n from public.assignments where id = $1', [formative]))[0].n, 0);
});

test('join-code rate limit: the 6th failure in 15 minutes is refused', async () => {
  const course = await buildCourse(s, admin, { questionsPerObjective: 10 });
  const student = await createUser(s, 'guesser');
  const statuses = [];
  for (let i = 0; i < 6; i += 1) {
    statuses.push((await s.as(student, `select public.join_class('ZZZZZZZZ') as r`))[0].r.status);
  }
  assert.deepEqual(statuses, ['invalid', 'invalid', 'invalid', 'invalid', 'invalid', 'rate_limited']);
  assert.equal((await s.as(student, 'select public.join_class($1) as r', [course.code]))[0].r.status, 'rate_limited');
});
