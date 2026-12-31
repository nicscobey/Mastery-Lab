// Student view's Test student (docs/student-view-design.md; migration
// 20270228120000): who can open it, what it can't do, that it never counts,
// and Reset. Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent, practice,
} from './lib/fixtures.mjs';

// Every function that reads the class list for itself, each looked at: it
// either asks about one student, or leaves Test students out. A new one must
// do the same (public.test_students) and be added here.
const READS_ENROLLMENTS = [
  'private.act_teacher', 'private.answer_photos_until', 'private.any_given_away', 'private.can_read_assignment', 'private.can_read_finished',
  'private.can_read_post', 'private.can_read_test', 'private.can_see_hand_in', 'private.can_see_video_question_picture',
  'private.can_upload_hand_in', 'private.can_watch_video', 'private.check_semester_grade', 'private.class_grade_of',
  'private.extra_part', 'private.extra_term', 'private.family_can_read', 'private.finalize_student_core',
  'private.hand_in_group', 'private.has_any_class', 'private.has_enrollment', 'private.is_active_student',
  'private.is_course_student', 'private.is_followable', 'private.live_hand_in_phone_code', 'private.lock_my_hand_in',
  'private.lock_student_settings', 'private.may_see_student', 'private.my_item_due_at', 'private.my_missed_attempt',
  'private.my_open_video', 'private.my_pick_period', 'private.note_open_to', 'private.only_observes', 'private.paper_scores_hidden', 'private.period_race_rows',
  'private.practice_available', 'private.proofs_waiting', 'private.record_classes', 'private.require_student_teacher', 'private.shared_student_ids',
  'private.star_extra_credit_rows', 'private.student_due_events', 'private.student_periods', 'private.student_posts',
  'private.teaches_student', 'private.term_left', 'private.test_period_closes_for_all', 'private.test_results_close',
  'private.tg_deadline_changes_before_insert', 'private.tg_groups_follow_enrollment', 'private.tg_who_joins',
  'private.tg_work_assigned', 'public.admin_classes', 'public.admin_grading', 'public.admin_people', 'public.admin_person',
  'public.admin_teachers', 'public.admin_year_classes', 'public.admin_years', 'public.assessment_missed_stats',
  'public.assessment_needs_code', 'public.calendar_feed', 'public.change_who_gets_it', 'public.check_in_papers', 'public.choose_who_next',
  'public.class_post_unseen', 'public.class_star_activity', 'public.closed_units', 'public.dismiss_attention',
  'public.dismiss_hand_in_attention', 'public.dismiss_watch', 'public.extend_student_deadline', 'public.finalize_assignment',
  'public.get_assessment_live', 'public.grading_open', 'public.join_class', 'public.lab_bone_list', 'public.late_work_closed',
  'public.let_student_try_code_again', 'public.mark_video_watched', 'public.move_student_period', 'public.my_class_grade',
  'public.my_class_grades', 'public.my_class_teachers', 'public.my_grades_page', 'public.my_groups', 'public.my_hand_in_group', 'public.my_missed_work',
  'public.my_moved_classes', 'public.my_new_results', 'public.my_no_school_days', 'public.my_score_news', 'public.my_scores',
  'public.my_semester_grades', 'public.my_shared_classes', 'public.my_star_extra_credit', 'public.my_stars',
  'public.my_test_hand_graded', 'public.my_test_skills', 'public.my_upcoming_work', 'public.observed_class_years', 'public.observer_class_grades',
  'public.observer_work', 'public.open_test_student', 'public.papers_to_check_in', 'public.parent_student_view', 'public.period_race',
  'public.record_paper_score', 'public.remove_student', 'public.reset_test_students', 'public.restore_student',
  'public.save_groups', 'public.save_video_progress', 'public.semester_state', 'public.set_dates_for_students',
  'public.set_extra_time', 'public.set_grade_entries', 'public.set_hand_in_student_due', 'public.set_keep_apart',
  'public.set_lab_student_deadline', 'public.set_late_waiver', 'public.set_on_list', 'public.set_score_changes',
  'public.set_video_student_due', 'public.set_video_student_excused', 'public.set_video_student_extra_tries',
  'public.set_who_gets_it', 'public.set_work_excused', 'public.start_assessment_attempt', 'public.start_attempt',
  'public.start_lab_attempt', 'public.student_class_grade', 'public.student_emails', 'public.student_observers',
  'public.student_parents', 'public.student_star_weeks',
  'public.students_waiting_to_get_in', 'public.submit_ways', 'public.teacher_class_posts', 'public.teacher_dated_work', 'public.teacher_day', 'public.test_scores_so_far', 'public.unassign_period',
  'public.work_to_grade',
].sort();

let s;
let admin;
before(async () => {
  s = await Session.open('test-student');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (ms) => new Date(Date.now() + ms).toISOString();
const hour = 3600_000;
const open = async (t, periodId) => (await one(t, 'select public.open_test_student($1) as r', [periodId])).r;
const reset = async (t, periodIds) => (await one(t, 'select public.reset_test_students($1) as r', [periodIds])).r;
const only = async (t, kind, id) => (await one(t, 'select public.only_test_student_started($1, $2) as r', [kind, id])).r;

/** As the teacher, on a page that asks to see the Test student (the app sends this header). */
async function showing(uid, sql, params = []) {
  await s.begin(uid);
  try {
    await s.query("select set_config('request.headers', $1, true)", [JSON.stringify({ 'x-show-test-student': '1' })]);
    const rows = await s.query(sql, params);
    await s.commit();
    return rows;
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

async function addPage(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  await s.as(uid, 'select public.add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
    path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000,
  })]);
  return path;
}

/** A class with a real student in Period 1, and one of everything open there. */
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const ana = await enrollStudent(s, p1.code, 'ana');
  const skill = await createObjective(s, t, 12, 'Moles', c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Moles practice', c.courseId);
  const practiceId = await createAssignment(s, t, { reviewId: review, classId: p1.id });
  const labAct = (await one(t, "select public.add_lab_activity($1, null, 'titration') as id", [c.courseId])).id;
  const labId = (await one(t, 'select public.create_lab_assignment($1, $2, $3, $4, true) as id', [labAct, p1.id, at(-hour), at(24 * hour)])).id;
  const quiz = (await one(t, "select public.create_test($1, null, 'Moles quiz', 'quiz') as id", [c.courseId])).id;
  await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 4)', [quiz, 'Q', ['Right', 'W1', 'W2', 'W3']]);
  await s.as(t, 'select public.publish_test($1)', [quiz]);
  const quizId = (await one(t, "select public.assign_test($1, $2, $3, $4, true, '{}', 'on_submit', false) as id", [quiz, p1.id, at(-hour), at(24 * hour)])).id;
  const work = (await one(t, "select public.new_hand_in($1, null, null, 'Write-up') as id", [c.courseId])).id;
  const handInId = (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [work, p1.id, at(-hour), at(24 * hour)])).id;
  return { t, c, p1, p2, ana, review, practiceId, labAct, labId, quiz, quizId, work, handInId };
}

/** One of everything, done by this student. */
async function doEverything(x, uid) {
  await practice(s, uid, x.practiceId, 12);
  await s.as(uid, "select public.start_lab_attempt('titration', '1.0.0', 'guided'::public.lab_mode, true, $1)", [x.labId]);
  const attempt = (await one(uid, 'select public.start_assessment_attempt($1) as r', [x.quizId])).r.attempt_id;
  await s.as(uid, 'select public.submit_assessment_attempt($1)', [attempt]);
  await addPage(uid, x.handInId);
  await s.as(uid, 'select public.hand_in_work($1)', [x.handInId]);
}

const studentTables = async () =>
  (await s.owner(`select n.nspname || '.' || quote_ident(c.relname) as name, c.relname
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attname = 'student_id' and not a.attisdropped
    where n.nspname in ('public', 'private') and c.relkind = 'r' order by 1`));
const rowsOf = async (uid) => {
  const out = {};
  for (const t of await studentTables()) {
    const n = Number((await s.owner(`select count(*) as n from ${t.name} where student_id = $1`, [uid]))[0].n);
    if (n > 0) out[t.relname] = n;
  }
  return out;
};

// ---------------------------------------------------------------------------

test("only the period's own teacher opens it; one account a period, with a new password each time", async () => {
  const x = await setup();
  const first = await open(x.t, x.p1.id);
  const again = await open(x.t, x.p1.id);
  const other = await open(x.t, x.p2.id);
  assert.equal(first.student_id, again.student_id);
  assert.notEqual(first.password, again.password);
  assert.notEqual(first.student_id, other.student_id);
  const [{ ok, old }] = await s.owner(
    `select encrypted_password = extensions.crypt($2, encrypted_password) as ok, encrypted_password = extensions.crypt($3, encrypted_password) as old
       from auth.users where id = $1`, [first.student_id, again.password, first.password]);
  assert.deepEqual([ok, old], [true, false], 'only the newest password signs in');
  const stranger = await createTeacher(s, admin);
  await rejects(open(stranger, x.p1.id), '42501');
  await rejects(open(x.ana, x.p1.id), '42501');
  await rejects(open(first.student_id, x.p1.id), '42501');
  assert.deepEqual(await s.as(stranger, 'select * from public.test_students'), []);
  assert.deepEqual(await s.as(x.ana, 'select * from public.test_students'), []);
});

test('the account is good for nothing else', async () => {
  const x = await setup();
  const me = (await open(x.t, x.p1.id)).student_id;
  const elsewhere = await createCourse(s, await createTeacher(s, admin), 'Physics', ['P1']);
  await rejects(s.as(me, "select public.update_my_profile('Someone')"), '42501', /Test student/);
  await rejects(s.as(me, 'select public.join_class($1)', [elsewhere.periods[0].code]), '42501', /Test student/);
  await rejects(s.as(admin, 'select public.make_observer_invitations($1)', [JSON.stringify([{ name: 'Someone', students: [me] }])]), '42501');
  await rejects(s.as(me, "select public.accept_observer_invitation('K7MP3XRT')"), '42501');
  await rejects(s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, me]), '42501', /Test student/);
  await rejects(s.as(x.t, 'select public.move_student_period($1, $2, $3)', [x.p1.id, me, x.p2.id]), '42501');
  // The sign-in service (its own database role) can't change the address or password.
  for (const change of ["email = 'someone@example.com'", "encrypted_password = 'x'"]) {
    await s.begin();
    try {
      await s.query('set local role supabase_auth_admin');
      await rejects(s.query(`update auth.users set ${change} where id = $1`, [me]), '42501', /can't be changed/);
    } finally {
      await s.rollback();
    }
  }
});

test('its work is left out of everything the teacher reads, unless the page asks for it', async () => {
  const x = await setup();
  const me = (await open(x.t, x.p1.id)).student_id;
  await doEverything(x, me);
  await doEverything(x, x.ana);
  const lists = [
    'class_enrollments', 'practice_attempts', 'question_responses', 'assignment_progress', 'lab_attempts', 'assessment_attempts', 'hand_in_versions',
    'gradebook_cells', 'lab_gradebook_cells', 'test_gradebook_cells', 'hand_in_gradebook_cells', 'student_skill_status',
  ];
  for (const name of lists) {
    const sql = `select distinct student_id from public.${name}`;
    assert.deepEqual((await s.as(x.t, sql)).map((r) => r.student_id), [x.ana], name);
    assert.deepEqual((await showing(x.t, sql)).map((r) => r.student_id).sort(), [me, x.ana].sort(), `${name}, asked for`);
    const own = (await s.as(me, sql)).map((r) => r.student_id);
    assert.ok(own.every((id) => id === me), `${name}: the Test student sees only its own`);
  }
  assert.ok((await s.as(me, 'select 1 from public.question_responses')).length > 0);
  const [summary] = await s.as(x.t, 'select active_students::int as n from public.class_progress_summary where class_id = $1', [x.p1.id]);
  assert.equal(summary.n, 1);
  const stars = await s.as(x.t, 'select student_id from public.class_star_activity($1)', [x.c.courseId]);
  assert.deepEqual(stars.map((r) => r.student_id), [x.ana]);
  // The header shows a teacher their own Test students only.
  const stranger = await createTeacher(s, admin);
  assert.deepEqual(await showing(stranger, 'select 1 from public.question_responses'), []);
});

test('the live view marks it, and it never keeps an assessment open for the class', async () => {
  const x = await setup();
  const me = (await open(x.t, x.p1.id)).student_id;
  await s.as(me, 'select public.start_assessment_attempt($1)', [x.quizId]);
  const live = (await one(x.t, 'select public.get_assessment_live($1) as r', [x.quiz])).r;
  assert.deepEqual(live.students.map((r) => [r.student_id, r.is_test]).sort(), [[me, true], [x.ana, false]].sort());
  await s.owner("update public.assessment_attempts set deadline_at = now() + interval '9 days' where assignment_id = $1 and student_id = $2", [x.quizId, me]);
  const [{ closes, period }] = await s.owner(
    `select private.test_results_close($1) as closes, aa.closes_at as period from public.assessment_assignments aa where aa.id = $1`, [x.quizId]);
  assert.equal(closes.toISOString(), period.toISOString());
});

test('only it has started: the periods to reset; nothing once a real student starts', async () => {
  const x = await setup();
  assert.deepEqual(await only(x.t, 'test', x.quiz), []);
  const me = (await open(x.t, x.p1.id)).student_id;
  await doEverything(x, me);
  for (const [kind, id] of [['practice', x.review], ['test', x.quiz], ['lab', x.labAct], ['handin', x.work]]) {
    assert.deepEqual(await only(x.t, kind, id), [x.p1.id], kind);
  }
  await s.as(x.ana, 'select public.start_assessment_attempt($1)', [x.quizId]);
  assert.deepEqual(await only(x.t, 'test', x.quiz), []);
  assert.deepEqual(await only(await createTeacher(s, admin), 'practice', x.review), [], "not another teacher's");
});

test('Reset clears everything of one period, returns the photos, and leaves real students alone', async () => {
  const x = await setup();
  const me = (await open(x.t, x.p1.id)).student_id;
  const other = (await open(x.t, x.p2.id)).student_id;
  await doEverything(x, me);
  await doEverything(x, x.ana);
  const before = await rowsOf(x.ana);
  const otherBefore = await rowsOf(other);
  const work = (await one(x.t, 'select public.test_students_of($1) as r', [x.c.courseId])).r.find((r) => r.class_id === x.p1.id).work;
  assert.deepEqual([work.assessments, work.labs, work.practice_answers, work.hand_ins], [1, 1, 12, 1]);

  await rejects(reset(await createTeacher(s, admin), [x.p1.id]), '42501');
  await rejects(reset(x.ana, [x.p1.id]), '42501');
  await rejects(reset(x.t, []), '42501');

  const done = await reset(x.t, [x.p1.id]);
  assert.equal(done.students, 1);
  assert.ok(done.files.length > 0 && done.files.every((f) => f.startsWith(`${me}/`)), 'its photos are listed for removal');
  assert.deepEqual(await rowsOf(me), { class_enrollment_events: 1, class_enrollments: 1, test_students: 1 });
  assert.deepEqual(await rowsOf(x.ana), before);
  assert.deepEqual(await rowsOf(other), otherBefore);

  // The teacher may remove those files, and nobody else's.
  const mayRemove = async (uid, name) => {
    await s.begin(uid);
    try {
      return (await s.query('select private.can_remove_hand_in_file($1) as ok', [name]))[0].ok;
    } finally {
      await s.rollback();
    }
  };
  assert.equal(await mayRemove(x.t, done.files[0]), true);
  assert.equal(await mayRemove(x.ana, done.files[0]), false);
  assert.equal(await mayRemove(x.t, `${x.ana}/${x.handInId}/v1/handin-1.pdf`), false);

  // Brand new: every attempt is back.
  await doEverything(x, me);
});

test("a real student's work still can't be deleted, even with the reset flag on", async () => {
  const x = await setup();
  await doEverything(x, x.ana);
  for (const table of ['question_responses', 'practice_attempts', 'assessment_attempts', 'assessment_events', 'lab_attempts', 'class_enrollments']) {
    await s.begin();
    try {
      await s.query("select set_config('mastery_lab.reset_test_student', 'on', true)");
      await assert.rejects(s.query(`delete from public.${table} where student_id = $1`, [x.ana]), (e) => ['55000', '42501'].includes(e.code), table);
    } finally {
      await s.rollback();
    }
  }
});

test('every table with a student_id leaves the Test student out', async () => {
  const covered = new Set((await s.owner(
    "select tablename from pg_policies where schemaname = 'public' and policyname = 'leave_out_test_student' and permissive = 'RESTRICTIVE'")).map((r) => r.tablename));
  const missing = (await studentTables()).filter((t) => t.name.startsWith('public.') && t.relname !== 'test_students' && !covered.has(t.relname));
  assert.deepEqual(missing.map((t) => t.relname), [], 'give the new table the leave_out_test_student rule (20270228120000, part 2)');
});

test('a new function that reads the class list for itself must leave the Test student out', async () => {
  const rows = await s.owner(`select distinct n.nspname || '.' || p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosrc ~ 'class_enrollments'`);
  assert.deepEqual(rows.map((r) => r.name).sort(), READS_ENROLLMENTS);
});
