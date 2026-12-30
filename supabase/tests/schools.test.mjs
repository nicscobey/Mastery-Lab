// Many schools (docs/many-schools-design.md; migrations 20271215120000 to
// 20271217120000). Two full schools side by side: nobody at one can see or
// change anything of the other's, whatever function they call with whatever id.
// The ids themselves: schools-isolation*.test.mjs.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createCourse, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';
import { A, B, staff, s, tag, rejects, call, emailOf, signUp, rename, year, PNG, BONES, CHOICES, openSchools, closeSchools } from './lib/two-schools.mjs';

before(openSchools);
after(closeSchools);

test('everyone is at their own school, and an admin sees only theirs', async () => {
  for (const [me, other] of [[A, B], [B, A]]) {
    const at = await s.owner('select user_id from public.school_members where school_id = $1', [me.school]);
    const ids = at.map((r) => r.user_id);
    for (const p of [me.admin, me.teacher, me.student, me.observer]) assert.ok(ids.includes(p));
    for (const p of [other.admin, other.teacher, other.student, other.observer]) assert.ok(!ids.includes(p));
    const people = JSON.stringify(await call(me.admin, 'admin_people($1, null, 200, 0)', [tag]));
    assert.ok(people.includes(me.word));
    assert.ok(!people.includes(other.word));
    for (const p of [other.teacher, other.student, other.observer]) assert.equal(await call(me.admin, 'admin_person($1)', [p]), null);
    // Straight from the tables, too.
    for (const table of ['profiles', 'user_roles', 'parent_links', 'teacher_invitations', 'school_grading', 'term_dates', 'planned_classes', 'admin_changes', 'course_grading', 'courses', 'classes']) {
      const cols = table === 'teacher_invitations' ? 'id, email, created_by, accepted_by' : '*';
      const rows = JSON.stringify(await s.as(me.admin, `select ${cols} from public.${table}`));
      for (const secret of [other.word, other.admin, other.teacher, other.student, other.observer, other.course.courseId]) assert.ok(!rows.includes(secret), `${table} shows ${secret}`);
    }
  }
});

test('lesson answers stay at their school', async () => {
  for (const [me, other] of [[A, B], [B, A]]) {
    for (const uid of [me.admin, me.teacher, me.both, me.student, me.observer]) {
      assert.deepEqual(await s.as(uid, 'select 1 from public.lesson_answers where attempt_id = $1', [other.attempt]), []);
    }
    const own = await s.as(me.teacher, 'select answer from public.lesson_answers where attempt_id = $1', [me.attempt]);
    assert.deepEqual(own.map((r) => r.answer), [{ given: [me.word] }]);
    await assert.rejects(call(other.student, "answer_lesson_question($1, 2, 'q2.a', '{\"given\": [\"1\"]}')", [me.attempt]), (e) => e.code === '42501');
  }
});

test('attendance, conduct and proofs stay at their school', async () => {
  for (const [me, other] of [[A, B], [B, A]]) {
    assert.equal((await s.owner('select school_id from public.conduct_reports where id = $1', [me.conduct]))[0].school_id, me.school);
    for (const uid of [me.student, me.observer]) {
      const own = await call(uid, 'student_record($1)', [me.student]);
      assert.deepEqual([own.attendance.map((a) => a.reason), own.conduct.map((c) => c.title)], [[`Ill ${me.word}`], [`Hallway ${me.word}`]]);
    }
    for (const uid of [me.admin, me.teacher, me.both, me.student, me.observer]) {
      assert.equal(await call(uid, 'student_record($1)', [other.student]), null);
      assert.deepEqual(await call(uid, 'student_missed_days($1)', [other.student]), []);
    }
    assert.deepEqual((await s.as(me.teacher, 'select attempt_id from public.proofs_to_read($1)', [me.jar])).map((r) => r.attempt_id), [me.proof]);
    assert.deepEqual(await s.as(me.teacher, 'select attempt_id from public.proofs_to_read($1)', [other.jar]), []);
    assert.ok((await s.as(me.teacher, 'select activity_id from public.work_to_grade()')).some((r) => r.activity_id === me.jar));
  }
});

/** A class an admin makes for a teacher at their school. */
async function classFor(admin, teacher, name) {
  const y = await year();
  await call(admin, 'admin_make_classes($1, $2::jsonb)', [y, JSON.stringify([{ name, periods: ['Period 1'], teacher_id: teacher }])]);
  return { courseId: (await s.owner('select id from public.courses where teacher_id = $1 and name = $2', [teacher, name]))[0].id };
}

/** A teacher at both schools. */
async function teachesAtBoth() {
  const id = await createTeacher(s, A.admin);
  await rename(id, `Osei ${tag}`);
  const code = await call(B.admin, 'create_teacher_invite($1)', [await emailOf(id)]);
  assert.equal((await call(id, 'redeem_teacher_invite($1)', [code])).status, 'redeemed');
  return id;
}

test('notes, their answer keys and what a student writes on them stay at their school', async () => {
  const read = (uid, x, part) => call(uid, 'read_made_notes($1, $2)', [x.notes, part]);
  const tables = async (uid) => JSON.stringify(await Promise.all(['note_parts', 'note_slides', 'note_videos', 'note_gives', 'note_waits', 'note_writing', 'unit_notes'].map((t) => s.as(uid, `select * from public.${t}`))));
  for (const [me, other] of [[A, B], [B, A]]) {
    for (const uid of [me.teacher, me.student, me.observer]) assert.equal((await read(uid, me, 'finished')).parts[0].html, `<p>Key ${me.word}</p>`);
    for (const uid of [me.admin, me.teacher, me.both, me.student, me.observer]) {
      for (const part of ['student', 'finished']) assert.equal(await read(uid, other, part), null);
      const seen = await tables(uid);
      for (const secret of [other.word, other.notes, other.slide]) assert.ok(!seen.includes(secret), secret);
    }
    assert.ok((await tables(me.student)).includes(`Mine ${me.word}`));
    for (const uid of [me.teacher, me.observer, me.admin]) assert.ok(!(await tables(uid)).includes(`Mine ${me.word}`), 'what a student wrote is theirs alone');
    await rejects(call(me.student, 'save_my_notes($1, $2::jsonb)', [other.notes, JSON.stringify([{ slide: other.slide, fills: [], written: 'x' }])]), '42501');
    await rejects(call(me.teacher, 'rename_notes($1, $2)', [other.notes, 'x']), '42501');
  }
  // The teacher's own handout and answer key in place of the ones made here.
  const own = (part, source) => call(B.teacher, 'save_notes_part($1, $2, $3::jsonb)', [B.notes, part, JSON.stringify(source)]);
  const ownSeen = async (uid) => (await s.as(uid, "select part from public.note_parts where note_id = $1 and google_id like 'd:own%' order by part", [B.notes])).map((r) => r.part);
  for (const part of ['student', 'finished']) await own(part, { provider: 'docs', google_id: `d:own${part}000000001`, sharing: 'open' });
  // An observer's page asks for what their student can read.
  const family = async (uid) => JSON.stringify(await call(uid, "family_reading($1, $2, 'notes', $3)", [B.student, B.course.courseId, B.notes]).catch((e) => (assert.equal(e.code, '42501'), null)) ?? null).match(/d:own[a-z]+/g) ?? [];
  for (const uid of [B.teacher, B.student]) assert.deepEqual(await ownSeen(uid), ['finished', 'student']);
  assert.deepEqual((await family(B.observer)).sort(), ['d:ownfinished', 'd:ownstudent']);
  assert.deepEqual(await family(A.observer), []);
  for (const uid of [A.admin, A.teacher, A.both, A.student, A.observer]) assert.deepEqual(await ownSeen(uid), []);
  await call(B.admin, 'save_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, observers_on: false })]);
  assert.deepEqual([await ownSeen(B.observer), await family(B.observer)], [[], []]);
  assert.deepEqual(await ownSeen(B.student), ['finished', 'student']);
  await call(B.admin, 'undo_school_choices()');
  for (const part of ['student', 'finished']) await own(part, { provider: 'made' });
  // Observers off: neither the handout nor the answer key, nor its video. The student keeps both.
  const videos = async (uid) => (await s.as(uid, 'select title from public.note_videos where note_id = $1', [B.notes])).length;
  assert.equal(await videos(B.observer), 1);
  await call(B.admin, 'save_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, observers_on: false })]);
  for (const part of ['student', 'finished']) {
    assert.equal(await read(B.observer, B, part), null);
    assert.notEqual(await read(B.student, B, part), null);
  }
  assert.equal(await videos(B.observer), 0);
  assert.notEqual(await read(A.observer, A, 'finished'), null);
  await call(B.admin, 'undo_school_choices()');
  assert.notEqual(await read(B.observer, B, 'finished'), null);
});

test('leaving a quiz, the score so far and bone lists stay at their school', async () => {
  const waiting = async (uid) => (await call(uid, 'students_waiting_to_get_in()')).students.map((x) => x.attempt_id);
  for (const [me, other] of [[A, B], [B, A]]) {
    assert.deepEqual(await waiting(me.teacher), [me.locked.attempt]);
    assert.deepEqual(await waiting(me.both), []);
    for (const uid of [me.teacher, me.both]) {
      assert.deepEqual(await call(uid, 'let_students_back_in($1::uuid[])', [[other.locked.attempt]]).catch((e) => e.code), '42501');
      for (const [fn, id] of [['class_bone_list($1)', other.course.courseId], ['save_bone_list($1, null)', other.course.courseId]]) await rejects(call(uid, fn, [id]), '42501');
      assert.deepEqual(await s.as(uid, 'select * from public.test_scores_so_far($1)', [other.graded.id]).catch((e) => (assert.equal(e.code, '42501'), [])), []);
    }
    for (const [fn, id] of [['open_assessment_attempt($1, gen_random_uuid())', other.locked.attempt], ['lab_bone_list($1)', other.bones], ['my_test_hand_graded($1)', other.graded.given]]) {
      await rejects(call(me.student, fn, [id]), '42501');
    }
    assert.equal(await call(me.student, 'assessment_page_asked($1)', [other.locked.attempt]), null);
    // Each school's own work as it should be.
    assert.deepEqual((await s.as(me.teacher, 'select student_id, possible::int from public.test_scores_so_far($1)', [me.graded.id])), [{ student_id: me.student, possible: 3 }]);
    assert.equal((await call(me.student, 'get_assessment_result($1)', [me.graded.attempt])).so_far.waiting, 1);
    assert.deepEqual(await call(me.student, 'lab_bone_list($1)', [me.bones]), BONES);
    assert.deepEqual((await call(me.teacher, 'class_bone_list($1)', [me.course.courseId])).list, BONES);
  }
  assert.notEqual((await s.owner('select locked_at from public.assessment_attempts where id = $1', [A.locked.attempt]))[0].locked_at, null, 'still locked');
});

test('a teacher at two schools works in one at a time, and changes between them', async () => {
  const osei = await teachesAtBoth();
  const at = async () => (await call(osei, 'my_schools()')).school.id;
  assert.equal(await at(), B.school, 'the school they just joined opens');
  const lake = await classFor(B.admin, osei, `Lake physics ${tag}`);
  await call(osei, 'choose_school($1)', [A.school]);
  assert.equal(await at(), A.school);
  const oak = await classFor(A.admin, osei, `Oak physics ${tag}`);
  const schoolOf = async (id) => (await s.owner('select school_id from public.courses where id = $1', [id]))[0].school_id;
  assert.deepEqual([await schoolOf(lake.courseId), await schoolOf(oak.courseId)], [B.school, A.school]);
  const seen = async () => (await s.as(osei, 'select id from public.courses')).map((r) => r.id);
  assert.deepEqual(await seen(), [oak.courseId]);
  assert.equal((await call(osei, 'class_elsewhere($1)', [lake.courseId])).name, `Lakeside${tag} High School`);
  assert.equal(await call(osei, 'class_elsewhere($1)', [oak.courseId]), null);
  assert.equal(await call(osei, 'class_elsewhere($1)', [B.course.courseId]), null, 'not theirs');
  assert.equal(await call(osei, 'class_access($1)', [lake.courseId]), null, 'out of sight until they change to it');
  await call(osei, 'choose_school($1)', [B.school]);
  assert.deepEqual(await seen(), [lake.courseId]);
  assert.equal((await call(osei, 'class_access($1)', [lake.courseId])).role, 'main');
  const list = (await call(osei, 'my_schools()')).schools;
  assert.equal((await call(osei, 'my_schools()')).staff, false);
  assert.deepEqual(list.map((x) => [x.id, x.teacher, x.admin]).sort(), [[A.school, true, false], [B.school, true, false]].sort());
  assert.deepEqual(await call(osei, 'schools_waiting()'), { [A.school]: 0, [B.school]: 0 });
  assert.equal(await at(), B.school, 'counting doesn’t change where they are');
  // A lab's proof waiting at one is counted and listed there only.
  const jar = (await s.as(osei, "select public.add_lab_activity($1, null, 'unlabeled-jar') as id", [lake.courseId]))[0].id;
  const [period] = await s.as(osei, 'select id from public.classes where course_id = $1', [lake.courseId]);
  const given = (await s.as(osei, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id", [jar, period.id]))[0].id;
  const [{ code }] = await s.owner('select code from public.class_join_codes where class_id = $1', [period.id]);
  const rui = await enrollStudent(s, code, 'rui');
  const { attempt_id: proof } = await call(rui, "start_lab_attempt('unlabeled-jar', '1.0.0', 'guided', false, $1)", [given]);
  await call(rui, "hand_in_lab_attempt($1, 0, gen_random_uuid(), '[]'::jsonb, null, '{}'::jsonb)", [proof]);
  const waiting = async () => [(await s.as(osei, 'select * from public.work_to_grade()')).length, (await s.as(osei, 'select * from public.proofs_to_read($1)', [jar])).length];
  assert.deepEqual(await waiting(), [1, 1]);
  assert.deepEqual(await call(osei, 'schools_waiting()'), { [A.school]: 0, [B.school]: 1 });
  await call(osei, 'choose_school($1)', [A.school]);
  assert.deepEqual(await waiting(), [0, 0]);
  await call(osei, 'choose_school($1)', [B.school]);
  // So is a student who left a quiz and is waiting to get back in.
  const quiz = await call(osei, "create_test($1, null, 'Left', 'quiz')", [lake.courseId]);
  await call(osei, "create_test_question($1, null, 'Pick', array['Right', 'Wrong'], 1, null, 1)", [quiz]);
  await call(osei, 'publish_test($1)', [quiz]);
  const quizGiven = await call(osei, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false)", [quiz, period.id]);
  const { attempt_id: left } = await call(rui, 'start_assessment_attempt($1, null, gen_random_uuid())', [quizGiven]);
  for (const [kind, detail] of [['left', '{"reason": "tab_hidden"}'], ['returned', '{}']]) await call(rui, 'record_assessment_event($1, $2, now(), $3::jsonb)', [left, kind, detail]);
  const stuck = async () => (await call(osei, 'students_waiting_to_get_in()')).students.map((x) => x.attempt_id);
  // And the quiz itself, on Home.
  const onHome = async () => (await s.as(osei, "select title from public.teacher_dated_work() where kind = 'test'")).map((r) => r.title);
  assert.deepEqual([await stuck(), await onHome()], [[left], ['Left']]);
  await call(osei, 'choose_school($1)', [A.school]);
  assert.deepEqual([await stuck(), await onHome()], [[], []]);
  await call(osei, 'choose_school($1)', [B.school]);
  // Copying from one school to the other isn't possible.
  await rejects(call(osei, 'copy_class($1, $2)', [lake.courseId, oak.courseId]), '22023', 'another school');
  // Each admin sees them as a teacher, with only their own school's classes, and can't change an account that's also the other's.
  for (const [x, own, not] of [[A, oak, lake], [B, lake, oak]]) {
    const person = await call(x.admin, 'admin_person($1)', [osei]);
    assert.equal(person.elsewhere, true);
    const said = JSON.stringify(person);
    assert.ok(said.includes(own.courseId) && !said.includes(not.courseId));
    await rejects(call(x.admin, 'admin_set_sign_in($1, false)', [osei]), '55000', 'also at another school');
    await rejects(call(x.admin, 'admin_rename_person($1, $2)', [osei, 'X']), '55000');
    await rejects(call(x.admin, 'admin_change_email($1, $2)', [osei, 'x@y.test']), '55000');
  }
  await rejects(call(A.teacher, 'choose_school($1)', [B.school]), '42501');
  // An admin at one of them isn't one at the other.
  await call(A.admin, 'admin_set_admin($1, true)', [osei]);
  await rejects(call(osei, 'admin_people(null, null, 10, 0)'), '42501');
  await call(osei, 'choose_school($1)', [A.school]);
  assert.ok(!JSON.stringify(await call(osei, 'admin_people($1, null, 200, 0)', [tag])).includes(B.word));
  await call(A.admin, 'admin_set_admin($1, false)', [osei]);
  await rejects(call(osei, 'admin_people(null, null, 10, 0)'), '42501');
});

test('a student at two schools sees both classes together; an observer sees all their students', async () => {
  const kim = await enrollStudent(s, A.course.periods[1].code, 'kim');
  assert.equal((await call(kim, 'join_class($1)', [B.course.periods[1].code])).status, 'joined');
  assert.deepEqual((await s.as(kim, 'select id from public.courses')).map((r) => r.id).sort(), [A.course.courseId, B.course.courseId].sort());
  const dana = await createUser(s, 'dana');
  await linkObserver(s, dana, A.student);
  await linkObserver(s, dana, B.student);
  assert.equal((await call(dana, 'my_linked_students()')).length, 2);
  assert.deepEqual((await call(dana, 'my_linked_students()')).map((x) => x.schools.length), [1, 1]);
  // Each office sees the observer with its own student only, and can't make a sign-in link that opens both.
  for (const [x, o] of [[A, B], [B, A]]) {
    const office = JSON.stringify(await call(x.admin, 'office_observers()'));
    assert.ok(office.includes(x.student) && !office.includes(o.student) && !office.includes(o.word));
    await rejects(call(x.admin, 'make_observer_sign_in_link($1)', [dana]), '23514', 'another school');
  }
  // Off for a school, and its students are out of sight; on again, and they're back.
  await call(B.admin, 'save_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, observers_on: false })]);
  assert.deepEqual((await call(dana, 'my_linked_students()')).map((x) => x.id), [A.student]);
  assert.equal(await call(dana, 'parent_student_view($1)', [B.student]), null);
  await rejects(call(B.admin, 'make_observer_invitations($1::jsonb)', [JSON.stringify([{ name: 'X', students: [B.student] }])]), '55000');
  await call(B.admin, 'undo_school_choices()');
  assert.equal((await call(dana, 'my_linked_students()')).length, 2);
});

const relationOf = async (observer, student) => (await s.owner('select relation from public.parent_links where parent_id = $1 and student_id = $2', [observer, student]))[0]?.relation;
const inviteRow = (admin, row) => call(admin, 'invite_observers($1::jsonb)', [JSON.stringify([{ name: 'Someone', students: [], waiting: [], ...row }])]);

test('only a school the student is at says who an observer is to them', async () => {
  const lee = await createUser(s, 'lee');
  const email = await emailOf(lee);
  await linkObserver(s, lee, A.student);
  await linkObserver(s, lee, B.student);
  await rejects(call(B.admin, "set_observer_relation($1, $2, 'guardian')", [lee, A.student]), '42501');
  await call(B.admin, "set_observer_relation($1, $2, 'guardian')", [lee, B.student]);
  assert.deepEqual([await relationOf(lee, A.student), await relationOf(lee, B.student)], [null, 'guardian']);
  // The other school's student, by their school email: nothing for the one they follow already.
  const theirs = await emailOf(A.student);
  assert.equal((await inviteRow(B.admin, { email, waiting: [theirs], relation: 'guardian' }))[0].status, 'added');
  assert.equal(await relationOf(lee, A.student), null);
  const line = (await s.owner('select x.id from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id where i.accepted_by = $1 and x.student_email = $2', [lee, theirs]))[0]?.id;
  if (line) {
    await call(B.admin, "set_invited_relation($1, 'guardian')", [line]);
    await rejects(call(A.admin, "set_invited_relation($1, 'tutor')", [line]), '42501');
  }
  await s.owner('insert into public.parent_links (parent_id, student_id) values ($1, $2) on conflict do nothing', [lee, A.student]);
  assert.equal(await relationOf(lee, A.student), null, 'nor when the link is asked for again');
  assert.equal((await call(lee, 'student_record($1)', [A.student])).conduct, undefined);
  // Each office's list has its own answers only.
  await call(A.admin, "set_observer_relation($1, $2, 'tutor')", [lee, A.student]);
  assert.deepEqual((await call(A.admin, 'office_observer_relations()')).links[lee], { [A.student]: 'tutor' });
  const lake = await call(B.admin, 'office_observer_relations()');
  assert.deepEqual(lake.links[lee], { [B.student]: 'guardian' });
  assert.ok(!JSON.stringify(lake).includes(A.student));
  // An answer kept from an invitation that was replaced is this school's own.
  const mail = `kept-${tag}@mail.test`;
  await inviteRow(A.admin, { email: mail, students: [A.student], relation: 'guardian' });
  await inviteRow(B.admin, { email: mail, students: [B.student], relation: 'tutor' });
  const lines = (await s.owner('select i.school_id, x.relation, i.canceled_at from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id where i.email = $1', [mail]));
  assert.deepEqual(lines.map((l) => [l.school_id, l.relation, l.canceled_at]).sort(), [[A.school, 'guardian', null], [B.school, 'tutor', null]].sort());
});

test('with observers off at one school, its records are out of sight, and the student still sees them', async () => {
  const pat = await enrollStudent(s, A.course.periods[1].code, 'pat');
  await call(pat, 'join_class($1)', [B.course.periods[1].code]);
  const sam = await createUser(s, 'sam');
  await linkObserver(s, sam, pat);
  await call(A.admin, "set_observer_relation($1, $2, 'guardian')", [sam, pat]);
  await s.owner("insert into public.student_records (student_id, source, through) values ($1, 'made_up', current_date)", [pat]);
  for (const x of [A, B]) {
    await s.owner("insert into public.attendance_records (student_id, class_id, on_date, kind, excused) values ($1, $2, current_date - 2, 'absent', true)", [pat, x.course.periods[1].id]);
    await s.owner('insert into public.conduct_reports (student_id, class_id, on_date, title, home_contacted_at) values ($1, $2, current_date - 2, $3, now())', [pat, x.course.periods[1].id, `In class ${x.word}`]);
    await s.owner('insert into public.conduct_reports (student_id, school_id, on_date, title, home_contacted_at) values ($1, $2, current_date - 2, $3, now())', [pat, x.school, `Outside ${x.word}`]);
  }
  await assert.rejects(s.owner("insert into public.conduct_reports (student_id, on_date, title) values ($1, current_date, 'Whose?')", [pat]), (e) => e.code === '23502', 'at two schools, it has to say which');
  const seen = async (uid) => {
    const r = await call(uid, 'student_record($1)', [pat]);
    return [r.classes.length, r.attendance.length, r.conduct.length];
  };
  assert.deepEqual(await seen(sam), [2, 2, 4]);
  await call(B.admin, 'save_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, observers_on: false })]);
  assert.deepEqual(await seen(sam), [1, 1, 2]);
  assert.ok(!JSON.stringify(await call(sam, 'student_record($1)', [pat])).includes(B.word));
  assert.deepEqual(await seen(pat), [2, 2, 4]);
  assert.equal(await call(B.observer, 'student_record($1)', [B.student]), null);
  await call(B.admin, 'undo_school_choices()');
  assert.deepEqual(await seen(sam), [2, 2, 4]);
});

test('each school has its own grading, dates, office and years', async () => {
  const y = await year();
  const before = await call(B.admin, 'admin_grading()');
  await s.owner(`update public.school_grading set settings = jsonb_set(settings, '{a_marker}', '1') where school_id = $1`, [A.school]);
  assert.deepEqual(await call(B.admin, 'admin_grading()'), before);
  await s.owner(`update public.school_grading set settings = settings - 'a_marker' where school_id = $1`, [A.school]);
  await call(A.admin, 'save_term_dates(null, $1, $2, $3, $4, $5)', [`${y.slice(0, 4)}-08-20`, `${y.slice(0, 4)}-12-18`, `20${y.slice(5)}-01-05`, `20${y.slice(5)}-06-04`, y]);
  assert.equal((await call(A.admin, 'admin_terms($1)', [y])).dates.starts_on, `${y.slice(0, 4)}-08-20`);
  assert.equal((await call(B.admin, 'admin_terms($1)', [y])).dates.starts_on, `${y.slice(0, 4)}-08-14`);
  const anon = async (slug) => {
    await s.begin();
    try {
      await s.query('set local role anon');
      return (await s.query('select public.school_office_contact($1) as r', [slug]))[0].r;
    } finally {
      await s.rollback();
    }
  };
  assert.equal(await anon(null), null, 'with two schools, the main sign-in page names neither');
  await call(staff, "staff_save_school($1, $2, $3, $4::text[], 'America/New_York')", [B.school, `Lakeside${tag} High School`, `lakeside-${tag}`, [`lakeside${tag}.org`]]);
  assert.equal((await anon(`Lakeside-${tag}`)).phone, '555-0100');
  assert.equal(await anon('nowhere'), null);
  // Someone with the school's email belongs to it from their first sign-in.
  const id = await signUp(`new.person@lakeside${tag}.org`);
  assert.equal((await call(id, 'my_schools()')).school.id, B.school);
  const nobody = await signUp(`someone-${tag}@gmail.com`);
  assert.equal((await call(nobody, 'my_schools()')).school, null);
});

test('name, color and logo: an admin’s own school, checked', async () => {
  const look = await call(A.admin, 'save_school_look($1, $2, $3, $4)', [`Oakridge${tag} High School`, 'Oakridge High', '#6B1A2B', PNG]);
  assert.deepEqual([look.short, look.color], ['Oakridge High', '#6b1a2b']);
  assert.equal((await call(A.student, 'my_schools()')).school.color, '#6b1a2b');
  assert.equal((await call(B.student, 'my_schools()')).school.color, null);
  assert.equal(await call(B.student, 'school_logo($1)', [look.logo]), PNG);
  await rejects(call(A.admin, 'save_school_look($1, $2, $3)', ['X', '', 'maroon']), '22023', 'color code');
  await rejects(call(A.admin, 'save_school_look($1, $2, $3, $4)', ['X', '', null, Buffer.from('<svg onload="x"></svg>'.repeat(9)).toString('base64')]), '22023', 'picture');
  await rejects(call(A.teacher, 'save_school_look($1, $2, $3)', ['X', '', null]), '42501');
  assert.equal((await call(A.admin, 'save_school_look($1, $2, $3, null, true)', [`Oakridge${tag} High School`, '', null])).logo, null);
});

test('one calendar for the whole school: every teacher’s is the same as it, and their own marks stay', async () => {
  const y = await year();
  const y0 = y.slice(0, 4);
  // Ana kept her own, with a field trip; Bo never made one.
  const [ana, bo] = [A.teacher, A.both];
  const own = await call(ana, "save_school_calendar($1, 'manual', null, 'America/Los_Angeles', $2, $3)", [y, `${y0}-08-14`, `${y0}-12-18`]);
  const dayA = await call(ana, "add_day_type($1, 'Day A')", [own]);
  const times = (h) => JSON.stringify([{ period: 'Period 1', starts_at: `0${h}:15`, ends_at: `0${h}:45` }, { period: 'Period 2', starts_at: '10:00', ends_at: '10:50' }]);
  await call(ana, 'save_day_type_times($1, $2::jsonb)', [dayA, times(8)]);
  await call(ana, 'fill_school_year($1, $2::uuid[])', [own, [dayA, dayA, dayA, dayA, dayA]]);
  const [{ id: sp }] = await s.owner("select id from public.school_periods where school_calendar_id = $1 and name = 'Period 1'", [own]);
  await call(ana, 'link_school_period($1, $2)', [A.course.periods[0].id, sp]);
  const boClass = await createCourse(s, bo, `Bo ${tag}`, ['Per. 2'], y);

  const offered = await call(A.admin, 'teachers_calendars($1)', [y]);
  // Other tests' calendars are at the same school.
  assert.deepEqual(offered.filter((c) => c.id === own).map((c) => [c.id, c.kinds, c.with_times]), [[own, 1, 1]]);
  assert.deepEqual(await call(B.admin, 'teachers_calendars($1)', [y]), []);
  await rejects(call(B.admin, 'use_calendar_for_school($1)', [own]), '42501');
  const school = await call(A.admin, 'use_calendar_for_school($1)', [own]);
  const mine = async (uid) => (await s.as(uid, 'select * from public.school_calendars where school_year = $1 and teacher_id = $2', [y, uid]))[0];
  const boCal = await mine(bo);
  assert.equal(boCal.from_id, school);
  assert.equal((await mine(ana)).from_id, school);
  assert.equal((await call(ana, 'school_calendar_keeper()')), (await s.owner('select display_name as n from public.profiles where id = $1', [A.admin]))[0].n);
  // Ana's class keeps its link, and Bo's "Per. 2" finds Period 2.
  const [{ n }] = await s.owner('select sp.name as n from public.classes c join public.school_periods sp on sp.id = c.school_period_id where c.id = $1', [boClass.periods[0].id]);
  assert.equal(n, 'Period 2');
  const meets = async (uid, period) => (await s.as(uid, 'select starts_at from public.period_meeting($1, $2)', [period, `${y0}-10-05`]))[0]?.starts_at.toISOString();
  assert.equal(await meets(ana, A.course.periods[0].id), new Date(`${y0}-10-05T08:15:00-07:00`).toISOString());
  assert.equal(await meets(bo, boClass.periods[0].id), new Date(`${y0}-10-05T10:00:00-07:00`).toISOString());

  // A teacher marks a day for their own classes, and can't change the rest.
  await call(ana, 'mark_school_days($1, $2, $2, null)', [own, `${y0}-10-06`]);
  await rejects(call(ana, "add_day_type($1, 'Day B')", [own]), '55000', 'comes from your school');
  await rejects(call(ana, "save_school_calendar($1, 'manual', null, 'America/New_York')", [y]), '55000');
  const [{ id: anaDayA }] = await s.owner('select id from public.day_types where school_calendar_id = $1', [own]);
  await rejects(call(ana, 'save_day_type_times($1, $2::jsonb)', [anaDayA, times(9)]), '55000');
  await rejects(call(ana, 'mark_school_days($1, $2, $2, null)', [school, `${y0}-10-06`]), '42501');

  // An admin changes the times and a day: everyone has it.
  const [{ id: schoolDayA }] = await s.as(A.admin, 'select id from public.day_types where school_calendar_id = $1', [school]);
  await call(A.admin, 'save_day_type_times($1, $2::jsonb)', [schoolDayA, times(9)]);
  await call(A.admin, 'mark_school_days($1, $2, $2, null)', [school, `${y0}-10-07`]);
  assert.equal(await meets(ana, A.course.periods[0].id), new Date(`${y0}-10-05T09:15:00-07:00`).toISOString());
  const off = async (id, date) => (await s.owner('select private.school_day_type($1, $2) as t', [id, date]))[0].t === null;
  assert.deepEqual([await off(own, `${y0}-10-06`), await off(boCal.id, `${y0}-10-06`), await off(own, `${y0}-10-07`), await off(boCal.id, `${y0}-10-07`)], [true, false, true, true]);
  // The other school's admin can't see or touch it.
  assert.deepEqual(await s.as(B.admin, 'select * from public.school_calendars'), []);
  await rejects(call(B.admin, 'stop_school_calendar($1)', [school]), '42501');
  await rejects(call(A.admin, 'mark_school_days($1, $2, $2, null)', [own, `${y0}-10-08`]), '42501', '');

  // Someone who joins later has it too.
  const late = await createTeacher(s, A.admin);
  assert.equal((await mine(late)).from_id, school);
  // Every teacher at the school, other tests' among them, and nobody else.
  const [{ n: teachers }] = await s.owner('select count(*)::int as n from public.school_members m where m.school_id = $1 and m.teacher', [A.school]);
  assert.equal((await call(A.admin, 'school_calendar_use($1)', [school])).teachers, teachers);

  // Back to each keeping their own, as it is now.
  await call(A.admin, 'stop_school_calendar($1)', [school]);
  assert.equal((await mine(ana)).from_id, null);
  assert.equal(await meets(ana, A.course.periods[0].id), new Date(`${y0}-10-05T09:15:00-07:00`).toISOString());
  await call(ana, "add_day_type($1, 'Day B')", [own]);
});

test('choices: usual for new classes, or the same for every class, with one Undo', async () => {
  const y = await year();
  const save = (c) => call(A.admin, 'save_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, ...c })]);
  const of = async (id) => (await s.owner(`select co.show_score_comparison as comparison, co.show_questions_after_close as after_close, co.game_quest as quest, co.game_race as race,
      (select case when lp.late_on then lp.late_percent::float end from public.course_late_policy lp where lp.course_id = co.id) as late from public.courses co where co.id = $1`, [id]))[0];
  const chem = A.course.courseId;
  const was = await of(chem);
  await call(A.teacher, 'set_score_comparison($1, false)', [chem]);

  // The usual for new classes changes nothing in the ones there are.
  const late = { late_percent: 10, late_interval: 'day', lowest_percent: 50 };
  assert.deepEqual(await save({ late, games_on: false }), []);
  assert.deepEqual(await of(chem), { ...was, comparison: false });
  const fresh = await createCourse(s, A.teacher, `Fresh ${tag}`, ['Period 9'], y);
  assert.deepEqual(await of(fresh.courseId), { comparison: true, after_close: false, quest: false, race: false, late: 10 });
  await call(A.teacher, `save_game_settings($1, '{"quest": true}')`, [fresh.courseId]);

  // The same for every class: they change, their teachers are told, and can't change it back.
  const plan = { late, late_fixed: true, comparison_fixed: true, games_on: false };
  const told = await call(A.admin, 'check_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, ...plan })]);
  assert.ok(told.some((t) => t.choice === 'late' && t.course_id === chem) && told.some((t) => t.choice === 'comparison' && t.course_id === chem));
  assert.ok(!told.some((t) => t.course_id === A.old.courseId || t.course_id === B.course.courseId), 'not an old class, nor the other school’s');
  assert.deepEqual(await save(plan), told);
  assert.deepEqual([(await of(chem)).late, (await of(chem)).comparison, (await of(fresh.courseId)).quest], [10, true, true]);
  assert.equal((await of(B.course.courseId)).late, null);
  await rejects(call(A.teacher, 'set_score_comparison($1, false)', [chem]), '55000', 'every class');
  assert.deepEqual((await call(A.teacher, 'class_choices_fixed($1)', [chem])), { late: true, comparison: true, after_close: false, games: false });
  // Their grade for missing work is still theirs to set.
  await call(A.teacher, 'save_late_policy_draft($1, $2::jsonb)', [chem, JSON.stringify({ missing_on: true, missing_percent: 0, late_on: false, late_percent: 10, late_interval: 'day', lowest_percent: 0 })]);
  await call(A.teacher, 'apply_late_policy($1)', [chem]);
  const [lp] = await s.owner('select missing_on, late_on, late_percent::float as p from public.course_late_policy where course_id = $1', [chem]);
  assert.deepEqual(lp, { missing_on: true, late_on: true, p: 10 });
  const news = (await call(A.teacher, 'teacher_news_events()')).choices;
  assert.deepEqual(news.map((x) => x.choice).sort(), ['comparison', 'late']);
  assert.deepEqual((await call(B.teacher, 'teacher_news_events()')).choices, []);

  await call(A.admin, 'undo_school_choices()');
  assert.deepEqual([(await of(chem)).late, (await of(chem)).comparison], [null, false]);
  assert.deepEqual((await call(A.teacher, 'teacher_news_events()')).choices, []);
  await rejects(call(A.admin, 'undo_school_choices()'), 'P0001');
  await save({});
  // No credit until the teacher changes it is the same as no late rule at all; full credit isn't.
  const plain = await createCourse(s, A.teacher, `Plain ${tag}`, ['Period 8'], y);
  assert.ok(!(await call(A.admin, 'check_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, late: null, late_fixed: true })])).some((t) => t.course_id === plain.courseId));
  assert.ok((await call(A.admin, 'check_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, late: { late_percent: 0, late_interval: 'day', lowest_percent: 0 }, late_fixed: true })])).some((t) => t.course_id === plain.courseId));

  // Who makes classes.
  await rejects(call(A.teacher, "create_course($1, 'chemistry', $2, array['Period 7'])", [`Mine ${tag}`, y]), '42501');
  await save({ teachers_make_classes: true });
  await call(A.teacher, "create_course($1, 'chemistry', $2, array['Period 7'])", [`Mine ${tag}`, y]);
  await rejects(call(B.teacher, "create_course($1, 'chemistry', $2, array['Period 7'])", [`Mine ${tag}`, y]), '42501');
  await save({});
});

test('staff: only staff, never a student’s name, and every change on the record', async () => {
  for (const uid of [A.admin, A.teacher, A.student]) {
    for (const f of ['staff_schools()', 'staff_list()', 'staff_record_list()', 'staff_help()', "staff_add('x@y.test')", "staff_add_school('X', '{}', 'America/New_York')"]) await rejects(call(uid, f), '42501');
    assert.equal(await call(uid, 'am_i_staff()'), false);
  }
  const all = await call(staff, 'staff_schools()');
  const lake = all.schools.find((x) => x.id === B.school);
  assert.ok(lake.teachers >= 2 && lake.students >= 1);
  const said = JSON.stringify(all);
  for (const hidden of [`Student ${A.word}`, `Student ${B.word}`, `Observer ${B.word}`, `Chemistry ${B.word}`, B.student]) assert.ok(!said.includes(hidden));
  // A note reaches staff only when an admin passes it on, and doesn't say who wrote it.
  assert.deepEqual((await call(staff, 'staff_help()')).filter((n) => n.id === A.help), []);
  await rejects(call(B.admin, 'pass_help_on($1, true)', [A.help]), '42501');
  await call(A.admin, 'pass_help_on($1, true)', [A.help]);
  const [note] = (await call(staff, 'staff_help()')).filter((n) => n.id === A.help);
  assert.equal(note.body, `An idea ${A.word}`);
  assert.ok(!JSON.stringify(note).includes(`Teacher ${A.word}`));
  await call(staff, 'staff_help_done($1, true)', [A.help]);

  await rejects(call(staff, "staff_add_school($1, array['gmail.com'], 'America/New_York')", [`Third ${tag}`]), '22023', 'anyone');
  await rejects(call(staff, "staff_add_school($1, $2::text[], 'America/New_York')", [`Third ${tag}`, [`lakeside${tag}.org`]]), '23505');
  await rejects(call(staff, 'staff_remove($1)', [staff]), '55000');
  await call(staff, 'staff_add($1)', [await emailOf(A.admin)]);
  assert.equal(await call(A.admin, 'am_i_staff()'), true);
  await call(staff, 'staff_remove($1)', [A.admin]);
  const record = await call(staff, 'staff_record_list($1)', [B.school]);
  assert.deepEqual([...new Set(record.map((r) => r.what))].sort(), ['added', 'agreement', 'changed', 'invited_admin']);
  await assert.rejects(s.owner('delete from public.staff_record'));
});

test('a school that isn’t open takes no students; one turned off can’t be signed in to, and comes back whole', async () => {
  const id = await call(staff, "staff_add_school($1, '{}', 'America/Denver', $2)", [`Waiting ${tag}`, A.school]);
  const code = await call(staff, 'staff_invite_admin($1, $2)', [id, `first-${tag}@school.test`]);
  const first = await signUp(`first-${tag}@school.test`);
  await call(first, 'redeem_teacher_invite($1)', [code]);
  // A teacher at one school who is invited as another's first admin is an admin only there.
  const taught = await createTeacher(s, A.admin);
  await call(taught, 'redeem_teacher_invite($1)', [await call(staff, 'staff_invite_admin($1, $2)', [id, await emailOf(taught)])]);
  assert.deepEqual((await call(taught, 'my_schools()')).schools.map((x) => [x.id, x.teacher, x.admin]).sort(), [[A.school, true, false], [id, true, true]].sort());
  await call(taught, 'choose_school($1)', [A.school]);
  await rejects(call(taught, 'admin_people(null, null, 10, 0)'), '42501');

  const early = await createCourse(s, first, `Early ${tag}`, ['Period 1'], await year());
  await assert.rejects(enrollStudent(s, early.periods[0].code, 'early'), (e) => e.message.includes('isn\'t open yet'));

  const request = async (uid) => {
    await s.begin(uid);
    try {
      await s.query('select public.check_sign_in()');
      return 'ok';
    } catch (e) {
      return e.code;
    } finally {
      await s.rollback();
    }
  };
  await rejects(call(staff, 'staff_turn_off($1, $2, $3)', [B.school, 'Lakeside', 'Left']), '22023', 'exactly');
  await call(staff, 'staff_turn_off($1, $2, $3)', [B.school, `Lakeside${tag} High School`, 'Left']);
  // On another school's list with nothing to do there isn't being at it.
  await s.owner('insert into public.school_members (school_id, user_id) values ($1, $2)', [A.school, B.student]);
  assert.deepEqual([await request(B.admin), await request(B.student), await request(A.student), await request(staff)], ['PT401', 'PT401', 'ok', 'ok']);
  await rejects(call(B.admin, 'admin_people(null, null, 10, 0)'), '42501');
  await call(staff, 'staff_turn_on($1)', [B.school]);
  assert.equal(await request(B.student), 'ok');
  await s.owner('delete from public.school_members where school_id = $1 and user_id = $2', [A.school, B.student]);
  assert.ok((await call(B.admin, 'admin_people($1, null, 50, 0)', [tag])).people.length > 3);
  await s.owner('update public.schools set practice = true where id = $1', [id]);
});
