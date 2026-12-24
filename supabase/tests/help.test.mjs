// Help: problems and ideas, and questions students report (docs/help-design.md;
// migration 20270808120000). Everything runs as the person, and fails closed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import {
  createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, dealCard, enrollStudent, linkObserver, startAttempt,
} from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('help');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const call = async (uid, sql, params = []) => (await one(uid, `select public.${sql} as r`, params)).r;
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || (assert.match(e.message, message), true)));
const send = (uid, { kind = 'broken', body = 'Save does nothing', path = '/classes', title = 'Classes', picture = null } = {}) =>
  call(uid, 'send_help($1, $2, $3, $4, $5, $6, $7)', [kind, body, path, title, 'Chrome on a Mac', '1440 × 900', picture]);
const mine = (uid) => call(uid, 'my_help()');
const inbox = () => call(admin, 'help_inbox()');
const inList = async (id) => (await inbox()).find((n) => n.id === id);
const setStatus = (id, status, reply = '', uid = admin) => call(uid, 'set_help_status($1, $2, $3)', [id, status, reply]);
const upload = (uid, name) => s.as(uid, "insert into storage.objects (bucket_id, name, metadata) values ('help-pictures', $1, '{\"size\": 1000}')", [name]);
const pictures = async (uid) => (await s.as(uid, "select name from storage.objects where bucket_id = 'help-pictures' order by name")).map((r) => r.name);
const at = (days) => new Date(Date.now() + days * 86_400_000).toISOString();

/** A class with two periods, and a student in each. */
async function school() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const [p1, p2] = c.periods;
  return { t, c: c.courseId, p1, p2, ana: await enrollStudent(s, p1.code, 'ana'), ben: await enrollStudent(s, p2.code, 'ben') };
}

test('sent with who they are, the page and the browser; only admins read the list', async () => {
  const x = await school();
  const id = await send(x.ana);
  const n = await inList(id);
  assert.deepEqual([n.role, n.kind, n.body, n.page_path, n.page_title, n.browser, n.screen, n.status], ['student', 'broken', 'Save does nothing', '/classes', 'Classes', 'Chrome on a Mac', '1440 × 900', 'new']);
  assert.equal((await inList(await send(x.t, { kind: 'idea', body: 'Dark mode' }))).role, 'teacher');
  assert.equal((await inList(await send(admin))).role, 'admin');
  for (const uid of [x.ana, x.t]) {
    await rejects(call(uid, 'help_inbox()'), '42501');
    await rejects(call(uid, 'help_waiting()'), '42501');
    await rejects(setStatus(id, 'fixed', '', uid), '42501');
    await rejects(call(uid, 'undo_help_status($1)', [id]), '42501');
    await rejects(call(uid, 'join_help($1, $1)', [id]), '42501');
    await rejects(call(uid, "split_help($1, '{}')", [id]), '42501');
  }
  // Each person's own rows only, an admin's included: the list comes from the function.
  assert.equal((await s.as(x.t, 'select id from public.help_notes where id = $1', [id])).length, 0);
  assert.equal((await s.as(admin, 'select id from public.help_notes where id = $1', [id])).length, 0);
  assert.equal((await s.as(x.ana, 'select id from public.help_notes')).length, 1);
  await rejects(s.as(x.ana, "update public.help_notes set status = 'fixed'"), '42501');
  await rejects(s.as(x.ana, "insert into public.help_notes (sender_id, sender_role, kind, body) values ($1, 'student', 'idea', 'x')", [x.ana]), '42501');
});

test('an observer is an observer, and a student who also follows someone is a student', async () => {
  const x = await school();
  const adult = await createUser(s, 'observer');
  await linkObserver(s, adult, x.ana);
  await linkObserver(s, x.ben, x.ana);
  assert.equal((await inList(await send(adult))).role, 'observer');
  assert.equal((await inList(await send(x.ben))).role, 'student');
});

test("the school office is the office, also when they follow someone; a teacher or student in the office isn't", async () => {
  const x = await school();
  const office = await createUser(s, 'office');
  for (const uid of [office, x.t, x.ben]) {
    const [{ email }] = await s.owner('select email from auth.users where id = $1', [uid]);
    await call(admin, 'add_office_staff($1)', [email]);
  }
  assert.equal((await inList(await send(office))).role, 'office');
  await linkObserver(s, office, x.ana);
  assert.equal((await inList(await send(office))).role, 'office');
  assert.equal((await inList(await send(x.t))).role, 'teacher');
  assert.equal((await inList(await send(x.ben))).role, 'student');
});

test('what a message needs, and at most 20 a day', async () => {
  const x = await school();
  await rejects(send(x.ana, { body: '  ' }), '22023', /write a few words/);
  await rejects(send(x.ana, { body: 'x'.repeat(2001) }), '22023', /2,000 characters/);
  await rejects(send(x.ana, { kind: 'praise' }), '22023');
  for (let i = 0; i < 20; i++) await send(x.ana, { body: `Number ${i}` });
  await rejects(send(x.ana), '22023', /20 messages today/);
  await send(x.ben);
});

test('a picture: from the sender\'s own folder, opened by them and admins only, and kept once it is sent', async () => {
  const x = await school();
  const name = `${x.ana}/one.webp`;
  await rejects(send(x.ana, { picture: name }), '42501'); // not there yet
  await upload(x.ana, name);
  await rejects(upload(x.ben, `${x.ana}/two.webp`), '42501');
  await rejects(send(x.ben, { picture: name }), '42501');
  assert.deepEqual(await pictures(admin), [], 'not sent: not even an admin');
  assert.equal((await inList(await send(x.ana, { picture: name }))).picture_path, name);
  assert.deepEqual(await pictures(x.ana), [name]);
  assert.ok((await pictures(admin)).includes(name));
  assert.deepEqual(await pictures(x.ben), []);
  assert.deepEqual(await pictures(x.t), []);
  const remove = (uid, file) => s.as(uid, "delete from storage.objects where bucket_id = 'help-pictures' and name = $1 returning name", [file]);
  assert.equal((await remove(x.ana, name)).length, 0);
  await upload(x.ana, `${x.ana}/unsent.webp`);
  assert.equal((await remove(x.ana, `${x.ana}/unsent.webp`)).length, 1);
  const [bucket] = await s.owner("select public, file_size_limit::int as size from storage.buckets where id = 'help-pictures'");
  assert.deepEqual(bucket, { public: false, size: 2097152 });
});

test('what happens next reaches the sender, "Won\'t do" says why, and Undo puts it back once', async () => {
  const x = await school();
  const id = await send(x.ana);
  assert.deepEqual((await mine(x.ana)).map((n) => [n.id, n.status, n.reply, n.changed_at]), [[id, 'new', '', null]]);
  await rejects(setStatus(id, 'wont', '  '), '22023', /say why/);
  await rejects(setStatus(id, 'later'), '22023');
  await setStatus(id, 'planned', 'Next month');
  const planned = (await mine(x.ana))[0];
  await setStatus(id, 'fixed', 'Try it now');
  const [fixed] = await mine(x.ana);
  assert.deepEqual([fixed.status, fixed.reply], ['fixed', 'Try it now']);
  assert.ok(fixed.changed_at > planned.changed_at);
  // Nothing new said: nobody is told again.
  await setStatus(id, 'fixed', 'Try it now');
  assert.equal((await mine(x.ana))[0].changed_at, fixed.changed_at);
  await call(admin, 'undo_help_status($1)', [id]);
  assert.deepEqual((await mine(x.ana))[0], planned);
  await rejects(call(admin, 'undo_help_status($1)', [id]), '22023', /nothing to undo/);
  assert.deepEqual(await mine(x.ben), []);
});

test('"Same as another one": it follows that one, nobody sees who else, and it can be taken apart', async () => {
  const x = await school();
  const [a, b, c] = [await send(x.ana, { body: 'first' }), await send(x.ben, { body: 'second' }), await send(x.t, { body: 'third' })];
  assert.deepEqual(await call(admin, 'join_help($1, $2)', [b, a]), []);
  await setStatus(a, 'fixed', 'All better');
  const [bens] = await mine(x.ben);
  assert.deepEqual([bens.body, bens.status, bens.reply], ['second', 'fixed', 'All better']);
  assert.deepEqual(Object.keys(bens).sort(), ['body', 'changed_at', 'created_at', 'id', 'kind', 'reply', 'status']);
  // Joined after it was fixed: told from then.
  assert.deepEqual(await call(admin, 'join_help($1, $2)', [a, c]), [b], 'the ones that were the same as it come along');
  assert.deepEqual((await inList(c)).same.map((n) => n.body), ['first', 'second']);
  assert.equal(await inList(a), undefined);
  assert.equal((await mine(x.ana))[0].status, 'new');
  await rejects(setStatus(a, 'fixed'), '42501');
  await rejects(call(admin, 'join_help($1, $2)', [c, a]), '42501');
  await rejects(call(admin, 'join_help($1, $1)', [c]), '42501');
  await call(admin, 'split_help($1, $2)', [a, [b]]);
  assert.deepEqual([(await inList(a)).status, (await inList(a)).same.length, (await inList(c)).same.length], ['fixed', 1, 0]);
  await rejects(call(admin, "split_help($1, '{}')", [a]), '42501');
});

test('an admin\'s News counts the new ones, each once', async () => {
  const x = await school();
  const was = (await call(admin, 'help_waiting()')).new;
  const [a, b, c] = [await send(x.ana), await send(x.ben), await send(x.t)];
  await call(admin, 'join_help($1, $2)', [b, a]);
  await setStatus(c, 'planned');
  const now = await call(admin, 'help_waiting()');
  assert.equal(now.new, was + 1);
  assert.ok(now.latest);
});

test('from student view it is the teacher\'s, and student view shows only what was sent there', async () => {
  const x = await school();
  const { student_id: me } = await call(x.t, 'open_test_student($1)', [x.p1.id]);
  await send(x.t, { body: 'as the teacher' });
  const n = await inList(await send(me, { body: 'in student view' }));
  assert.deepEqual([n.role, n.student_view], ['teacher', true]);
  assert.deepEqual((await mine(me)).map((m) => m.body), ['in student view']);
  assert.deepEqual((await mine(x.t)).map((m) => m.body), ['in student view', 'as the teacher']);
});

// Questions ------------------------------------------------------------------------

/** The class of school(), with a quiz of three questions (assigned to both periods) and a practice in Period 1. */
async function work() {
  const x = await school();
  const { objectiveId: obj, questionIds } = await createObjective(s, x.t, 12, 'Convert moles', x.c);
  const questions = questionIds.slice(0, 3);
  const quiz = await call(x.t, "create_test($1, null, 'Moles quiz', 'quiz')", [x.c]);
  await s.as(x.t, 'select public.set_test_items($1, $2)', [quiz, JSON.stringify(questions.map((id) => ({ kind: 'question', question_id: id, points: 1 })))]);
  await s.as(x.t, 'select public.publish_test($1)', [quiz]);
  const open = (period) => call(x.t, "assign_test($1, $2, $3, $4, true, '{}', 'on_submit', false)", [quiz, period, at(-1), at(1)]);
  const work1 = await open(x.p1.id);
  const work2 = await open(x.p2.id);
  const start = async (uid, id) => (await call(uid, 'start_assessment_attempt($1)', [id])).attempt_id;
  const review = await createPublishedReview(s, x.t, [obj], 'Moles practice', x.c);
  const practice = await createAssignment(s, x.t, { reviewId: review, classId: x.p1.id });
  return { ...x, obj, questions, quiz, practice, work1, start, attemptA: await start(x.ana, work1), attemptB: await start(x.ben, work2) };
}
const report = (uid, kind, workId, questionId, body = 'Two answers look right') => call(uid, 'report_question($1, $2, $3, $4)', [kind, workId, questionId, body]);
const reported = (uid) => call(uid, 'teacher_question_notes()');

test('a question on their paper goes to its teacher, one row for everyone who says so', async () => {
  const x = await work();
  await report(x.ana, 'test', x.attemptA, x.questions[1]);
  await report(x.ana, 'test', x.attemptA, x.questions[1], 'And a typo');
  await report(x.ben, 'test', x.attemptB, x.questions[1], 'Same');
  const [g, ...rest] = await reported(x.t);
  assert.equal(rest.length, 0);
  assert.deepEqual([g.title, g.number, g.students, g.periods, g.course, g.skill_id, g.dismissed], ['Moles quiz', 2, 2, ['Period 1', 'Period 2'], 'Chemistry', x.obj, false]);
  assert.deepEqual(g.notes.map((n) => n.body), ['Same', 'And a typo', 'Two answers look right']);
  // Their own rows, and nobody else's: the teacher reads them by the function.
  assert.equal((await s.as(x.ana, 'select id from public.question_notes')).length, 2);
  assert.equal((await s.as(x.t, 'select id from public.question_notes')).length, 0);
  assert.deepEqual(await reported(await createTeacher(s, admin)), []);
  await rejects(reported(x.ana), '42501');
});

test('only a question they were given, on their own paper', async () => {
  const x = await work();
  await rejects(report(x.ben, 'test', x.attemptA, x.questions[0]), '42501');
  const [other] = await s.owner('select id from public.questions where objective_id = $1 and id <> all ($2) limit 1', [x.obj, x.questions]);
  await rejects(report(x.ana, 'test', x.attemptA, other.id), '42501');
  await rejects(report(x.ana, 'essay', x.attemptA, x.questions[0]), '42501');
  await rejects(report(x.ana, 'missed', x.work1, x.questions[0]), '42501');
  await rejects(report(x.t, 'test', x.attemptA, x.questions[0]), '42501');
  await rejects(report(x.ana, 'test', x.attemptA, x.questions[0], ' '), '22023', /few words/);
  await rejects(report(x.ana, 'test', x.attemptA, x.questions[0], 'x'.repeat(1001)), '22023', /1,000 characters/);
});

test('a question in practice', async () => {
  const x = await work();
  const attempt = await startAttempt(s, x.ana, x.practice);
  const id = attempt.attempt_id ?? attempt.id ?? attempt;
  await dealCard(s, x.ana, id);
  const [item] = await s.owner('select id from public.attempt_items where attempt_id = $1', [id]);
  await report(x.ana, 'practice', id, item.id);
  await rejects(report(x.ben, 'practice', id, item.id), '42501');
  const [g] = await reported(x.t);
  assert.deepEqual([g.kind, g.title, g.number], ['practice', 'Moles practice', null]);
});

test('a question in "Practice what you missed"', async () => {
  const x = await work();
  const card = (await s.owner(`insert into public.missed_practice_cards (assignment_id, class_id, teacher_id, student_id, objective_id, question_id)
    values ($1, $2, $3, $4, $5, $6) returning id`, [x.work1, x.p1.id, x.t, x.ana, x.obj, x.questions[2]]))[0].id;
  await report(x.ana, 'missed', x.work1, card);
  await rejects(report(x.ben, 'missed', x.work1, card), '42501');
  assert.deepEqual((await reported(x.t)).map((g) => [g.title, g.number, g.question_id]), [['Moles quiz', 3, x.questions[2]]]);
});

test('Dismiss takes off what was there; a later one shows again; Undo puts it back', async () => {
  const x = await work();
  await report(x.ana, 'test', x.attemptA, x.questions[0]);
  const ids = (await reported(x.t))[0].notes.map((n) => n.id);
  const other = await createTeacher(s, admin);
  await call(other, 'dismiss_question_notes($1, true)', [ids]);
  assert.equal((await reported(x.t))[0].dismissed, false, "not another teacher's to dismiss");
  await call(x.t, 'dismiss_question_notes($1, true)', [ids]);
  assert.deepEqual((await reported(x.t)).map((g) => g.dismissed), [true]);
  await report(x.ben, 'test', x.attemptB, x.questions[0], 'Me too');
  const open = (await reported(x.t)).filter((g) => !g.dismissed);
  assert.deepEqual([open.length, open[0].students, open[0].notes[0].body], [1, 1, 'Me too']);
  await call(x.t, 'dismiss_question_notes($1, false)', [ids]);
  assert.deepEqual((await reported(x.t)).map((g) => [g.dismissed, g.students]), [[false, 2]]);
  await rejects(call(x.ana, 'dismiss_question_notes($1, true)', [ids]), '42501');
});

test('the Test student can report, and the teacher\'s list leaves it out', async () => {
  const x = await work();
  const { student_id: me } = await call(x.t, 'open_test_student($1)', [x.p1.id]);
  await report(me, 'test', await x.start(me, x.work1), x.questions[0]);
  assert.deepEqual(await reported(x.t), []);
});

test('signed out: nothing', async () => {
  for (const sql of ['my_help()', 'help_inbox()', 'help_waiting()', 'teacher_question_notes()', "send_help('idea', 'x', '', '', '', '', null)"]) await rejects(call(null, sql), '42501');
});
