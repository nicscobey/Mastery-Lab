// The assessment page (docs/one-page-builder-design.md §4–§5, build steps 3
// and 4; migration 20261222120000): "+ Add to unit" drafts, item settings
// saved one at a time, the access code, assigning with Due / Grade locks and
// per-period settings, editing an assigned period, one question at a time,
// and the calendar moving Due (not the close).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('assessment-page');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const iso = (d) => (d instanceof Date ? d.toISOString() : d);
const CHOICES = ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const DAY = 86_400_000;

const newDraft = async (t, courseId) => (await one(t, 'select public.new_assessment($1, null) as id', [courseId])).id;
const saveSettings = (t, testId, settings) => s.as(t, 'select public.save_assessment_settings($1, $2::jsonb)', [testId, JSON.stringify(settings)]);
const test_ = async (testId) => (await s.owner('select * from public.assessments where id = $1', [testId]))[0];
const row = async (aaId) => (await s.owner('select * from public.assessment_assignments where id = $1', [aaId]))[0];
const addQuestions = async (t, testId, n = 2) => {
  for (let i = 1; i <= n; i += 1) await s.as(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1)', [testId, `Q${i}`, CHOICES]);
};
const later = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();
const assign = (t, testId, classId, { opens = null, due = later(24), locks = null, after = 'closed', day = null, rule = null, settings = null } = {}) =>
  one(t, 'select public.assign_assessment($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) as id', [
    testId, classId, opens, due, locks, after, day, rule, settings === null ? null : JSON.stringify(settings),
  ]).then((r) => r.id);
const savePeriod = (t, aaId, { opens, due, locks = null, after = 'closed', day = null, rule = null, settings = null }) =>
  s.as(t, 'select public.save_assessment_period($1, $2, $3, $4, $5, $6, $7, $8::jsonb)', [
    aaId, opens, due, locks, after, day, rule, settings === null ? null : JSON.stringify(settings),
  ]);
const start = async (uid, aaId, code = null) =>
  (await one(uid, 'select public.start_assessment_attempt($1, $2) as r', [aaId, code])).r;

test('+ Add to unit: an "Untitled assessment" draft with every course default; old empty ones are cleaned up', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  await s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'assessment', JSON.stringify({
    time_limit_minutes: 25, one_at_a_time: true, allow_back: false, calculator: 'scientific',
    reference_sheet_ids: ['solubility'], results_release: 'manual', show_answers: true,
  })]);
  const id = await newDraft(t, c.courseId);
  const d = await test_(id);
  assert.equal(d.title, 'Untitled assessment');
  assert.equal(d.status, 'draft');
  assert.deepEqual(
    [d.time_limit_minutes, d.one_at_a_time, d.allow_back, d.calculator, d.reference_sheet_ids, d.results_release, d.show_answers],
    [25, true, false, 'scientific', ['solubility'], 'manual', true],
  );
  assert.equal(d.instructions_html, null);
  assert.equal(iso(d.updated_at), iso(d.created_at), 'a new draft is "unchanged"');

  // A day later: the untouched one goes; a renamed one and one with a question stay.
  const named = await newDraft(t, c.courseId);
  await saveSettings(t, named, { title: 'Moles quiz' });
  const withQuestion = await newDraft(t, c.courseId);
  await addQuestions(t, withQuestion, 1);
  // Made two days ago (created_at is guarded for the app; the fixture turns the guard off).
  await s.begin();
  try {
    await s.query('alter table public.assessments disable trigger assessments_immutable');
    await s.query("update public.assessments set created_at = created_at - interval '2 days', updated_at = updated_at - interval '2 days' where id = any($1)", [[id, withQuestion]]);
    await s.query("update public.assessments set created_at = created_at - interval '2 days' where id = $1", [named]);
    await s.query('alter table public.assessments enable trigger assessments_immutable');
    await s.commit();
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
  const fresh = await newDraft(t, c.courseId);
  const left = (await s.owner('select a.assessment_id from public.activities a where a.course_id = $1 and a.kind = $2', [c.courseId, 'test'])).map((r) => r.assessment_id).sort();
  assert.deepEqual(left, [named, withQuestion, fresh].sort());
  // Another teacher can't make one in this class.
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.new_assessment($1, null)', [c.courseId]), '42501');
});

test('save_assessment_settings: one key at a time, checked; how the paper is built locks once a student starts', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const id = await newDraft(t, c.courseId);
  await saveSettings(t, id, { title: '  Moles   quiz ', instructions_html: '<p><strong>Show work</strong></p>' });
  await saveSettings(t, id, { calculator: 'basic', reference_sheet_ids: ['solubility', 'periodic-table', 'solubility'] });
  await saveSettings(t, id, { one_at_a_time: true, allow_back: false, time_limit_minutes: 40 });
  let d = await test_(id);
  assert.equal(d.title, 'Moles quiz');
  assert.equal(d.instructions_html, '<p><strong>Show work</strong></p>');
  assert.deepEqual([d.calculator, d.reference_sheet_ids, d.one_at_a_time, d.allow_back, d.time_limit_minutes], ['basic', ['solubility', 'periodic-table'], true, false, 40]);
  await saveSettings(t, id, { instructions_html: '' });
  assert.equal((await test_(id)).instructions_html, null);

  await rejects(saveSettings(t, id, { title: '   ' }), '22023');
  await rejects(saveSettings(t, id, { calculator: 'graphing' }), '22023');
  await rejects(saveSettings(t, id, { time_limit_minutes: 0 }), '22023');
  await rejects(saveSettings(t, id, { attempts: 3 }), '22023', /unknown setting/);
  await rejects(saveSettings(t, id, {}), '22023');
  await rejects(saveSettings(t, id, { instructions_html: 'x'.repeat(20001) }), '22023');
  const other = await createTeacher(s, admin);
  await rejects(saveSettings(other, id, { title: 'Mine' }), '42501');

  await addQuestions(t, id);
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const aaId = await assign(t, id, p1.id, { opens: new Date(Date.now() - 60_000).toISOString() });
  await start(a, aaId);
  await rejects(saveSettings(t, id, { time_limit_minutes: 45 }), '23514');
  await rejects(saveSettings(t, id, { one_at_a_time: false }), '23514');
  await saveSettings(t, id, { time_limit_minutes: 40, results_release: 'after_close', title: 'Moles quiz (A)' });
  d = await test_(id);
  assert.equal(d.results_release, 'after_close');
  assert.equal(d.title, 'Moles quiz (A)');
});

test('access code: teacher-only, kept as typed, an exact match (case included) to start, not needed to resume', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id);
  assert.equal((await one(t, 'select public.set_assessment_access_code($1, $2) as c', [id, ' Mole42 '])).c, 'Mole42');
  assert.equal((await s.owner('select code from public.assessment_access_codes where assessment_id = $1', [id]))[0].code, 'Mole42');
  await rejects(s.as(t, 'select public.set_assessment_access_code($1, $2)', [id, 'ab1']), '22023');
  await rejects(s.as(t, 'select public.set_assessment_access_code($1, $2)', [id, 'mole-42']), '22023');
  const other = await createTeacher(s, admin);
  await rejects(s.as(other, 'select public.set_assessment_access_code($1, $2)', [id, 'ABCD']), '42501');

  const aaId = await assign(t, id, p1.id, { opens: new Date(Date.now() - 60_000).toISOString() });
  assert.equal((await one(a, 'select public.assessment_needs_code($1) as n', [aaId])).n, true);
  assert.equal((await s.as(a, 'select * from public.assessment_access_codes')).length, 0, 'students never read the code');
  assert.equal((await s.as(t, 'select code from public.assessment_access_codes')).length, 1);
  assert.deepEqual(await start(a, aaId), { code_error: 'Enter the access code your teacher gives you.', code_locked: false });
  // (Each wrong code is moved 2 seconds back, past the wait between tries.)
  assert.deepEqual(await start(a, aaId, 'Mole41'), RIGHT_WRONG);
  await ageWrongCodes(aaId, a, 2.1);
  assert.deepEqual(await start(a, aaId, 'MOLE42'), RIGHT_WRONG, 'the case matters');
  await ageWrongCodes(aaId, a, 2.1);
  assert.deepEqual(await start(a, aaId, 'mole42'), RIGHT_WRONG);
  await ageWrongCodes(aaId, a, 2.1);
  const st = await start(a, aaId, ' Mole42 ');
  assert.equal(st.status, 'in_progress');
  // A reload resumes without the code; a new code doesn't affect it.
  await one(t, 'select public.set_assessment_access_code($1, $2) as c', [id, 'NEWCODE']);
  assert.equal((await start(a, aaId)).attempt_id, st.attempt_id);
  assert.equal((await start(b, aaId, 'Mole42')).code_error, "That access code isn't right.");
  // Off again: no code needed.
  await s.as(t, 'select public.set_assessment_access_code($1, null)', [id]);
  assert.equal((await one(b, 'select public.assessment_needs_code($1) as n', [aaId])).n, false);
  assert.equal((await start(b, aaId)).status, 'in_progress');
  // Another class's student can't ask.
  const c2 = await createCourse(s, t, 'Bio');
  const x = await enrollStudent(s, c2.periods[0].code, 'x');
  await rejects(s.as(x, 'select public.assessment_needs_code($1)', [aaId]), '42501');
});

const codeSetup = async (lockAfter) => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id);
  await one(t, 'select public.set_assessment_access_code($1, $2) as c', [id, 'MOLE42']);
  await saveSettings(t, id, { code_lock_after: lockAfter });
  const past = new Date(Date.now() - 60_000).toISOString();
  const aaId = await assign(t, id, p1.id, { opens: past });
  const other = await assign(t, id, p2.id, { opens: past });
  return { t, c, a, b, id, aaId, other };
};
const wrongEvents = (aaId) =>
  s.owner("select attempt_id, detail from public.assessment_events where assignment_id = $1 and kind = 'code_wrong' order by id", [aaId]);
const RIGHT_WRONG = { code_error: "That access code isn't right.", code_locked: false };
const LOCKED = { code_error: 'Ask your teacher to let you in.', code_locked: true };

test('Lock after N wrong codes: the Nth locks the student out (even the right code) until the teacher lets them try again', async () => {
  const { t, a, b, id, aaId, other } = await codeSetup(3);
  assert.equal((await row(aaId)).code_lock_after, 3, 'copied to the period');
  assert.equal((await row(other)).code_lock_after, 3);
  // An empty box isn't a try.
  assert.equal((await start(a, aaId, '  ')).code_error, 'Enter the access code your teacher gives you.');
  assert.deepEqual(await start(a, aaId, 'WRONG1'), RIGHT_WRONG);
  assert.deepEqual(await start(a, aaId, 'WRONG2'), RIGHT_WRONG);
  assert.deepEqual(await start(a, aaId, 'WRONG3'), LOCKED, 'the 3rd wrong code locks');
  assert.deepEqual(await start(a, aaId, 'MOLE42'), LOCKED, 'even the right code');
  // No time unlocks it.
  await s.owner(`alter table public.assessment_events disable trigger user;
                 update public.assessment_events set occurred_at = now() - interval '2 days' where assignment_id = '${aaId}';
                 alter table public.assessment_events enable trigger user;`);
  assert.deepEqual(await start(a, aaId, 'MOLE42'), LOCKED);
  assert.equal((await s.owner('select count(*)::int as n from public.assessment_attempts where assignment_id = $1', [aaId]))[0].n, 0);
  // Logged without the code: 3 tries, the last marked as the lock.
  const ev = await wrongEvents(aaId);
  assert.equal(ev.length, 3);
  assert.ok(ev.every((e) => e.attempt_id === null && !JSON.stringify(e.detail).includes('WRONG') && !JSON.stringify(e.detail).includes('MOLE')));
  assert.deepEqual(ev.map((e) => e.detail.reason ?? null), [null, null, 'locked']);
  // Another student isn't affected.
  assert.equal((await start(b, aaId, 'MOLE42')).status, 'in_progress');

  // The teacher sees who is locked out (live view and Results).
  let live = (await one(t, 'select public.get_assessment_live($1) as l', [id])).l;
  assert.equal(live.students.find((x) => x.student_id === a && x.assignment_id === aaId).code_locked, true);
  assert.equal(live.students.find((x) => x.student_id === b).code_locked, false);
  assert.equal(live.events.filter((e) => e.kind === 'code_wrong' && e.student_id === a).length, 3);
  assert.deepEqual(await s.as(t, 'select * from public.assessment_code_locks($1)', [id]), [{ assignment_id: aaId, student_id: a }]);
  // Only the teacher can let them in.
  const stranger = await createTeacher(s, admin);
  await rejects(s.as(stranger, 'select public.let_student_try_code_again($1, $2)', [aaId, a]), '42501');
  await rejects(s.as(stranger, 'select * from public.assessment_code_locks($1)', [id]), '42501');
  await assert.rejects(s.as(a, 'select public.let_student_try_code_again($1, $2)', [aaId, a]));
  await assert.rejects(s.as(a, "select public.record_assessment_event(null, 'code_unlocked', now())"));
  await s.as(t, 'select public.let_student_try_code_again($1, $2)', [aaId, a]);
  live = (await one(t, 'select public.get_assessment_live($1) as l', [id])).l;
  assert.equal(live.students.find((x) => x.student_id === a && x.assignment_id === aaId).code_locked, false);
  assert.equal(live.events.filter((e) => e.kind === 'code_unlocked' && e.student_id === a).length, 1, 'logged');
  assert.deepEqual(await s.as(t, 'select * from public.assessment_code_locks($1)', [id]), []);
  // The count starts again: N more wrong codes lock again; the right one starts.
  assert.deepEqual(await start(a, aaId, 'WRONG4'), RIGHT_WRONG);
  assert.equal((await start(a, aaId, 'MOLE42')).status, 'in_progress');
});

const WAIT = { code_error: 'Wait a moment and try again.', code_locked: false, code_wait: true };
// Moves the student's wrong codes back in time (occurred_at is guarded for the app).
const ageWrongCodes = (aaId, student, seconds) =>
  s.owner(`alter table public.assessment_events disable trigger user;
           update public.assessment_events set occurred_at = occurred_at - interval '${seconds} seconds'
            where assignment_id = '${aaId}' and student_id = '${student}' and kind = 'code_wrong';
           alter table public.assessment_events enable trigger user;`);
const timed = async (promise) => {
  const t0 = Date.now();
  const value = await promise;
  return { value, ms: Date.now() - t0 };
};

test('lock off (the default): no lock; a try within 2 seconds of a wrong code is refused unchecked, and nothing waits', async () => {
  const { t, a, b, id, aaId } = await codeSetup(null);
  assert.equal((await test_(id)).code_lock_after, null);
  assert.equal((await row(aaId)).code_lock_after, null);
  let r = await timed(start(a, aaId, 'WRONG1'));
  assert.deepEqual(r.value, RIGHT_WRONG);
  assert.ok(r.ms < 1000, 'answered at once');
  // Within 2 seconds: refused without checking the code, even the right one; not logged.
  r = await timed(start(a, aaId, 'WRONG2'));
  assert.deepEqual(r.value, WAIT);
  assert.ok(r.ms < 1000, 'refused at once, no wait');
  assert.deepEqual(await start(a, aaId, 'MOLE42'), WAIT, 'the code is not checked');
  assert.equal((await wrongEvents(aaId)).length, 1, 'refused tries are not logged');
  // Another student isn't held back by a's wrong code.
  assert.equal((await start(b, aaId, 'MOLE42')).status, 'in_progress');
  // 2 seconds later a's next try is checked again; never locked.
  await ageWrongCodes(aaId, a, 2.1);
  assert.deepEqual(await start(a, aaId, 'WRONG2'), RIGHT_WRONG);
  assert.deepEqual(await start(a, aaId, 'WRONG3'), WAIT);
  await ageWrongCodes(aaId, a, 2.1);
  assert.deepEqual(await start(a, aaId, 'WRONG3'), RIGHT_WRONG);
  await ageWrongCodes(aaId, a, 2.1);
  assert.equal((await start(a, aaId, 'MOLE42')).status, 'in_progress', 'never locked');
  assert.equal((await wrongEvents(aaId)).length, 3);
  const live = (await one(t, 'select public.get_assessment_live($1) as l', [id])).l;
  assert.equal(live.events.filter((e) => e.kind === 'code_wrong').length, 3);
  assert.equal(live.students.find((x) => x.student_id === a).code_locked, false);
  // Lock on: the 2 seconds don't apply (each wrong code counts toward the lock).
  const on = await codeSetup(3);
  assert.deepEqual(await start(on.a, on.aaId, 'WRONG1'), RIGHT_WRONG);
  assert.deepEqual(await start(on.a, on.aaId, 'WRONG2'), RIGHT_WRONG);
  // No function in the app's schemas sleeps.
  const sleepers = await s.owner(
    `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosrc ilike '%pg\_sleep%'`);
  assert.deepEqual(sleepers, []);
});

test('lock off: wrong codes tried at once by one student queue, then are refused; other students never wait', async () => {
  const { a, b, aaId } = await codeSetup(null);
  const [sa1, sa2, sb] = await Promise.all(['wrong-a1', 'wrong-a2', 'right-b'].map((n) => Session.open(n)));
  try {
    // Two tries by a at the same moment: one is checked, the other refused.
    const both = await Promise.all([
      sa1.as(a, 'select public.start_assessment_attempt($1, $2) as r', [aaId, 'WRONG1']),
      sa2.as(a, 'select public.start_assessment_attempt($1, $2) as r', [aaId, 'WRONG2']),
    ]);
    assert.deepEqual(both.map((x) => x[0].r.code_error).sort(), [RIGHT_WRONG.code_error, WAIT.code_error].sort());
    assert.equal((await wrongEvents(aaId)).length, 1);
    // b in the same period starts with the right code at once.
    const r = await timed(sb.as(b, 'select public.start_assessment_attempt($1, $2) as r', [aaId, 'MOLE42']));
    assert.equal(r.value[0].r.status, 'in_progress');
    assert.ok(r.ms < 1000);
  } finally {
    await Promise.all([sa1, sa2, sb].map((x) => x.close()));
  }
});

test('Lock after N wrong codes: a setting (3 to 20), a course default, per period and copied to periods that haven\'t opened', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  await s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'assessment', JSON.stringify({ code_lock_after: 5 })]);
  await rejects(s.as(t, 'select public.save_course_defaults($1, $2, $3::jsonb)', [c.courseId, 'assessment', JSON.stringify({ code_lock_after: 2 })]), '22023', /3 to 20/);
  const id = await newDraft(t, c.courseId);
  assert.equal((await test_(id)).code_lock_after, 5, 'from the course default');
  await addQuestions(t, id);
  for (const bad of [2, 21, 4.5, 'five', true]) await rejects(saveSettings(t, id, { code_lock_after: bad }), '22023');
  await saveSettings(t, id, { code_lock_after: 20 });
  const open = await assign(t, id, p1.id, { opens: new Date(Date.now() - 60_000).toISOString() });
  const notYet = await assign(t, id, p2.id, { opens: later(2), due: later(3), settings: { code_lock_after: null } });
  assert.deepEqual([(await row(open)).code_lock_after, (await row(notYet)).code_lock_after], [20, null], 'a period can differ');
  await saveSettings(t, id, { code_lock_after: 4 });
  assert.equal((await one(t, 'select public.copy_settings_to_periods($1, $2) as n', [id, [open, notYet]])).n, 1);
  assert.deepEqual([(await row(open)).code_lock_after, (await row(notYet)).code_lock_after], [20, 4]);
  // An open period's row can still change it.
  const r = await row(open);
  await savePeriod(t, open, { opens: iso(r.opens_at), due: iso(r.due_at), settings: { code_lock_after: 6 } });
  assert.equal((await row(open)).code_lock_after, 6);
  await savePeriod(t, open, { opens: iso(r.opens_at), due: iso(r.due_at), settings: { code_lock_after: null } });
  assert.equal((await row(open)).code_lock_after, null);
});

test('Due is optional: no Due and no lock stays open until Close now, and nobody is Missing until then', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id);
  await rejects(assign(t, id, p1.id, { due: null, locks: later(5) }), '22023', /lock before/);
  const aaId = await assign(t, id, p1.id, { opens: new Date(Date.now() - 60_000).toISOString(), due: null });
  let r = await row(aaId);
  assert.deepEqual([r.due_at, r.grade_locks_at, r.closes_at], [null, null, null]);
  const status = async () =>
    (await s.as(t, 'select status from public.test_gradebook_cells where assessment_assignment_id = $1 and student_id = $2', [aaId, a]))[0]?.status ?? null;
  assert.equal(await status(), 'not_started');
  // Saving the row without a Due keeps it open; adding one later is fine, clearing it again too.
  await savePeriod(t, aaId, { opens: iso(r.opens_at), due: null });
  await savePeriod(t, aaId, { opens: iso(r.opens_at), due: later(2) });
  assert.equal(iso((await row(aaId)).closes_at), iso((await row(aaId)).due_at));
  await savePeriod(t, aaId, { opens: iso(r.opens_at), due: null });
  assert.equal((await row(aaId)).closes_at, null);
  // Close now: Due becomes now, and the student who didn't take it is Missing.
  await s.as(t, 'select public.close_test_period_now($1)', [aaId]);
  r = await row(aaId);
  assert.ok(r.closes_at && iso(r.due_at) === iso(r.closes_at));
  assert.equal(await status(), 'missing');
});

test('teacher-facing messages say "assessment", not "test"', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const id = await newDraft(t, c.courseId);
  await rejects(assign(t, id, c.periods[0].id), '23514', /^mastery_lab: an assessment needs at least one question$/);
  await addQuestions(t, id);
  const aaId = await assign(t, id, c.periods[0].id, { opens: new Date(Date.now() - 60_000).toISOString() });
  const r = await row(aaId);
  await rejects(savePeriod(t, aaId, { opens: iso(r.opens_at), due: new Date(Date.parse(iso(r.due_at)) - 60_000).toISOString() }), '23514',
    /the assessment has opened, so Due and Grade locks can only move later/);
  const fns = await s.owner(`select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                              where n.nspname in ('public', 'private') and p.proname in (
                                'check_test_period_settings', 'lock_student_settings', 'test_items_problem', 'allow_another_attempt',
                                'assign_test', 'close_test_period_now', 'create_test_question', 'set_test_items', 'dismiss_attention',
                                'remove_test', 'set_test_student_time', 'update_test_period', 'assign_assessment',
                                'save_assessment_period', 'save_assessment_settings')`);
  for (const f of fns) {
    const teacherTest = (f.prosrc.match(/'[^']*\b(?:the|this|a) test\b[^']*'/gi) ?? [])
      .filter((m) => !/paused this test|hasn''t opened yet|has closed/i.test(m));
    assert.deepEqual(teacherTest, [], `${f.proname} still says "test"`);
  }
});

test('assign_assessment: no Publish step; Due optional; closes at the lock or Due; item settings copied, a period can differ', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2', 'P3']);
  const [p1, p2, p3] = c.periods;
  const id = await newDraft(t, c.courseId);
  await rejects(assign(t, id, p1.id), '23514', /at least one question/);
  await addQuestions(t, id);
  await saveSettings(t, id, { calculator: 'basic', reference_sheet_ids: ['periodic-table'], results_release: 'on_submit', show_answers: false });

  await rejects(assign(t, id, p1.id, { due: later(24), locks: later(23) }), '22023', /lock before/);
  await rejects(assign(t, id, p1.id, { opens: later(30), due: later(24) }), '22023', /after it opens/);
  await rejects(assign(t, id, p1.id, { after: 'later' }), '22023');
  await rejects(assign(t, id, p1.id, { day: '2026-12-20', rule: 'end_of_class' }), '22023', /link this period/);
  await rejects(assign(t, id, p1.id, { settings: { time_limit_minutes: 5 } }), '22023', /unknown setting/);

  const due = later(24);
  const locks = later(72);
  const a1 = await assign(t, id, p1.id, { due, locks, after: 'practice' });
  assert.equal((await test_(id)).status, 'published', 'assigning makes it assigned: no Publish step');
  let r = await row(a1);
  assert.equal(iso(r.due_at), due);
  assert.equal(iso(r.grade_locks_at), locks);
  assert.equal(iso(r.closes_at), locks, 'closes at the lock');
  assert.equal(r.after_lock, 'practice');
  assert.deepEqual([r.calculator, r.reference_sheet_ids, r.results_release, r.show_answers], ['basic', ['periodic-table'], 'on_submit', false]);
  assert.equal(r.graded, true, 'no categories yet: it counts, as before');
  assert.equal(r.due_rule, null);

  const a2 = await assign(t, id, p2.id, { due, settings: { calculator: 'scientific', show_answers: true } });
  r = await row(a2);
  assert.equal(iso(r.closes_at), due, 'no lock: closes at Due');
  assert.deepEqual([r.calculator, r.show_answers, r.results_release], ['scientific', true, 'on_submit']);
  await rejects(assign(t, id, p2.id), '23505');

  // With categories, Not graded means not graded; a category change reaches unstarted periods.
  const cats = (await one(t, 'select public.save_gradebook_categories($1, true, $2::jsonb) as r', [c.courseId, JSON.stringify([{ id: null, name: 'Quizzes', weight: 100 }])])).r;
  const a3 = await assign(t, id, p3.id, { due });
  assert.equal((await row(a3)).graded, false);
  const { activity } = await one(t, 'select id as activity from public.activities where assessment_id = $1', [id]);
  await s.as(t, 'select public.set_item_category($1, $2)', [activity, cats[0].id]);
  assert.deepEqual([(await row(a1)).graded, (await row(a2)).graded, (await row(a3)).graded], [true, true, true]);
  await s.as(t, 'select public.set_item_category($1, null)', [activity]);
  assert.equal((await row(a3)).graded, false);

  // Archived tests can't be assigned; other teachers can't assign.
  const other = await createTeacher(s, admin);
  await rejects(assign(other, id, p1.id), '42501');
});

test('copy_settings_to_periods: only periods that haven\'t opened', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id);
  const open = await assign(t, id, p1.id, { opens: new Date(Date.now() - 60_000).toISOString() });
  const notYet = await assign(t, id, p2.id, { opens: later(2), due: later(3) });
  await saveSettings(t, id, { calculator: 'scientific', results_release: 'manual', show_answers: true, reference_sheet_ids: [] });
  assert.equal((await one(t, 'select public.copy_settings_to_periods($1, $2) as n', [id, [open, notYet]])).n, 1);
  assert.deepEqual([(await row(notYet)).calculator, (await row(notYet)).results_release, (await row(notYet)).show_answers], ['scientific', 'manual', true]);
  assert.equal((await row(open)).calculator, 'off');
});

test('save_assessment_period: in place; once open, Due and the lock only move later and the calculator is fixed; logged', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const p1 = c.periods[0];
  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id);
  const opens = later(1);
  const aaId = await assign(t, id, p1.id, { opens, due: later(2) });
  // Before it opens: anything, both earlier and later.
  await savePeriod(t, aaId, { opens: later(0.5), due: later(1.5), locks: later(5), settings: { calculator: 'basic' } });
  let r = await row(aaId);
  assert.equal(iso(r.closes_at), iso(r.grade_locks_at));
  assert.equal(r.calculator, 'basic');
  await savePeriod(t, aaId, { opens: later(0.5), due: later(1.5) });
  r = await row(aaId);
  assert.equal(r.grade_locks_at, null);
  assert.equal(iso(r.closes_at), iso(r.due_at), 'no lock: closes at Due');
  await rejects(savePeriod(t, aaId, { opens: later(0.5), due: null, locks: later(5) }), '22023', /lock before/);
  await rejects(savePeriod(t, aaId, { opens: later(0.5), due: later(0.25) }), '22023');

  // Opened.
  await s.owner("update public.assessment_assignments set opens_at = date_trunc('milliseconds', now()) - interval '1 minute' where id = $1", [aaId]);
  r = await row(aaId);
  const o = iso(r.opens_at);
  const d = iso(r.due_at);
  await rejects(savePeriod(t, aaId, { opens: o, due: new Date(Date.parse(d) - 60_000).toISOString() }), '23514');
  await rejects(savePeriod(t, aaId, { opens: o, due: d, settings: { calculator: 'off' } }), '23514', /calculator/);
  await rejects(savePeriod(t, aaId, { opens: later(0.1), due: d }), '23514');
  const lock = later(48);
  await savePeriod(t, aaId, { opens: o, due: d, locks: lock, settings: { results_release: 'manual' } });
  r = await row(aaId);
  assert.equal(iso(r.closes_at), lock);
  assert.equal(r.results_release, 'manual');
  const log = await s.owner('select kind, after from public.assessment_assignment_changes where assignment_id = $1 order by changed_at, id', [aaId]);
  assert.ok(log.some((l) => l.kind === 'settings' && Date.parse(l.after.grade_locks_at) === Date.parse(lock)), 'the lock change is logged');
  assert.ok(log.some((l) => l.kind === 'closes_at'), 'the close moving is logged');
  const other = await createTeacher(s, admin);
  await rejects(savePeriod(other, aaId, { opens: o, due: d }), '42501');
});

test('older functions keep Due in step: update_test_period and Close now move Due with the close when there is no lock', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id);
  const aaId = await assign(t, id, c.periods[0].id, { opens: new Date(Date.now() - 60_000).toISOString() });
  const r = await row(aaId);
  await s.as(t, "select public.update_test_period($1, $2, now() + interval '3 days', true, $3, 'on_submit', false)", [aaId, r.opens_at, r.reference_sheet_ids]);
  assert.equal(iso((await row(aaId)).due_at), iso((await row(aaId)).closes_at));
  await s.as(t, 'select public.close_test_period_now($1)', [aaId]);
  const closed = await row(aaId);
  assert.equal(iso(closed.due_at), iso(closed.closes_at));
});

test('one question at a time without going back: earlier questions lock as the student moves on', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem');
  const p1 = c.periods[0];
  const a = await enrollStudent(s, p1.code, 'a');
  const b = await enrollStudent(s, p1.code, 'b');
  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id, 3);
  await saveSettings(t, id, { one_at_a_time: true, allow_back: false });
  const aaId = await assign(t, id, p1.id, { opens: new Date(Date.now() - 60_000).toISOString() });
  const st = await start(a, aaId);
  assert.equal(st.one_at_a_time, true);
  assert.equal(st.allow_back, false);
  assert.equal(st.furthest_position, 1);
  assert.equal(st.calculator, 'off');
  const [q1, q2] = st.paper;
  const choice = (q) => q.choices[0].id;
  await s.as(a, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q1.question_id, choice(q1)]);
  assert.equal((await one(a, 'select public.assessment_reached($1, 2) as n', [st.attempt_id])).n, 2);
  assert.equal((await one(a, 'select public.assessment_reached($1, 1) as n', [st.attempt_id])).n, 2, 'never backwards');
  await rejects(s.as(a, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q1.question_id, choice(q1)]), '23514', /moved past/);
  await s.as(a, 'select public.save_assessment_answer($1, $2, $3, false)', [st.attempt_id, q2.question_id, choice(q2)]);
  await rejects(s.as(a, 'select public.assessment_reached($1, 9)', [st.attempt_id]), '22023');
  await rejects(s.as(b, 'select public.assessment_reached($1, 2)', [st.attempt_id]), '42501');
  // With going back allowed (another test), earlier answers can change.
  const id2 = await newDraft(t, c.courseId);
  await addQuestions(t, id2, 2);
  await saveSettings(t, id2, { one_at_a_time: true, allow_back: true });
  const aa2 = await assign(t, id2, p1.id, { opens: new Date(Date.now() - 60_000).toISOString() });
  const st2 = await start(b, aa2);
  await one(b, 'select public.assessment_reached($1, 2) as n', [st2.attempt_id]);
  await s.as(b, 'select public.save_assessment_answer($1, $2, $3, false)', [st2.attempt_id, st2.paper[0].question_id, st2.paper[0].choices[1].id]);
});

// A school with A/B days on the weekdays ahead: Period 1 meets on A days.
function laDate(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function upcomingWeekdays(n) {
  const out = [];
  for (let d = new Date(Date.now() + 2 * DAY); out.length < n; d = new Date(d.getTime() + DAY)) {
    const day = new Date(`${laDate(d)}T12:00:00Z`).getUTCDay();
    if (day !== 0 && day !== 6) out.push(laDate(d));
  }
  return out;
}

test('quick fill rules: "in class" and "take-home" follow the calendar; a move shifts Due and keeps the lock\'s gap', async () => {
  const t = await createTeacher(s, admin);
  const year = (await s.owner('select private.current_school_year() as y'))[0].y;
  const cal = (await one(t, "select public.save_school_calendar($1, 'google', 'c_school@group.calendar.google.com', 'America/New_York') as id", [year])).id;
  const days = upcomingWeekdays(12);
  await one(t, 'select public.sync_school_calendar($1, $2::jsonb, $3) as r', [cal, JSON.stringify(days.map((date, i) => ({ date, title: i % 2 === 0 ? 'Day A' : 'Day B', uid: `d${i}` }))), 'America/Los_Angeles']);
  const types = Object.fromEntries((await s.as(t, 'select id, title from public.day_types where school_calendar_id = $1', [cal])).map((r) => [r.title, r.id]));
  const times = (start, end) => [{ period: 'Period 1', starts_at: start, ends_at: end }];
  await s.as(t, 'select public.save_day_type_times($1, $2::jsonb)', [types['Day A'], JSON.stringify(times('08:00', '08:50'))]);
  await s.as(t, 'select public.save_day_type_times($1, $2::jsonb)', [types['Day B'], JSON.stringify([{ period: 'Period 2', starts_at: '08:00', ends_at: '08:50' }])]);
  const c = await createCourse(s, t, 'Chem', ['Period 1', 'Period 2'], year);
  const [p1, p2] = c.periods;
  const sp = async (name) => (await one(t, 'select id from public.school_periods where school_calendar_id = $1 and name = $2', [cal, name])).id;
  await s.as(t, 'select public.link_school_period($1, $2)', [p1.id, await sp('Period 1')]);
  await s.as(t, 'select public.link_school_period($1, $2)', [p2.id, await sp('Period 2')]);
  const meeting = async (classId, date) => (await s.as(t, 'select * from public.period_meeting($1, $2)', [classId, date]))[0];

  const id = await newDraft(t, c.courseId);
  await addQuestions(t, id);
  // In class on the 2nd A day; take-home due at Period 2's next B day.
  const m = await meeting(p1.id, days[2]);
  const lockGap = 2 * DAY;
  const inClass = await assign(t, id, p1.id, {
    opens: iso(m.starts_at), due: iso(m.ends_at), locks: new Date(Date.parse(iso(m.ends_at)) + lockGap).toISOString(), day: days[2], rule: 'end_of_class',
  });
  const mb = await meeting(p2.id, days[1]);
  const takeHome = await assign(t, id, p2.id, { opens: later(30), due: iso(mb.starts_at), day: days[1], rule: 'start_of_class' });
  assert.equal((await row(takeHome)).due_rule, 'start_of_class');

  // Day A's Period 1 moves to 9:00–9:50: both the in-class row's Opens and Due
  // move, the lock keeps its gap; the take-home row (Day B) doesn't move.
  await s.as(t, 'select public.save_day_type_times($1, $2::jsonb)', [types['Day A'], JSON.stringify(times('09:00', '09:50'))]);
  const moves = await s.as(t, 'select * from public.calendar_moves($1)', [cal]);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].item_id, inClass);
  assert.equal(moves[0].state, 'move');
  await s.as(t, 'select public.apply_calendar_moves($1, $2::jsonb)', [cal, JSON.stringify([{ kind: 'quiz', id: inClass }])]);
  const moved = await row(inClass);
  const m2 = await meeting(p1.id, days[2]);
  assert.equal(iso(moved.opens_at), iso(m2.starts_at));
  assert.equal(iso(moved.due_at), iso(m2.ends_at));
  assert.equal(Date.parse(iso(moved.grade_locks_at)) - Date.parse(iso(moved.due_at)), lockGap);
  assert.equal(iso(moved.closes_at), iso(moved.grade_locks_at));

  // Day B's Period 2 moves: the take-home row is due at the new start; Opens stays.
  const before = await row(takeHome);
  await s.as(t, 'select public.save_day_type_times($1, $2::jsonb)', [types['Day B'], JSON.stringify([{ period: 'Period 2', starts_at: '08:30', ends_at: '09:20' }])]);
  const [mv] = await s.as(t, 'select * from public.calendar_moves($1)', [cal]);
  assert.equal(mv.item_id, takeHome);
  await s.as(t, 'select public.apply_calendar_moves($1, $2::jsonb)', [cal, JSON.stringify([{ kind: 'quiz', id: takeHome }])]);
  const after = await row(takeHome);
  assert.equal(iso(after.opens_at), iso(before.opens_at));
  assert.equal(iso(after.due_at), iso((await meeting(p2.id, days[1])).starts_at));
  assert.equal(iso(after.closes_at), iso(after.due_at));
});
