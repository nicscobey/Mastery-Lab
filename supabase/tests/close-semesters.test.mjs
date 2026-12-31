// Closing a semester (docs/letter-grades-semesters-design.md, step 5; migration
// 20270225120000): the teacher says their grades are ready, an admin closes,
// and a closed grade only changes when an admin approves it.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('close-semesters');
  admin = await createAdmin(s);
});
// The school's dates and settings are everyone's: leave none behind for the next file.
const reset = async () => {
  await s.owner('delete from public.semester_closings where course_id is not null');
  await s.owner('delete from public.semester_items where course_id is not null');
  await s.owner('delete from public.semester_grades where id is not null');
  await s.owner('delete from public.semester_grade_requests where id is not null');
  await s.owner('delete from public.term_dates where id is not null');
};
beforeEach(reset);
after(async () => {
  await reset();
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const at = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
// Semester 1 ended two days ago.
const dates = (courseId = null) => s.as(admin, 'select public.save_term_dates($1, $2, $3, $4, $5)', [courseId, day(-20), day(-2), day(-1), day(5)]);
const grade = (id, percent, letter = null, hidden = []) => ({ student_id: id, percent, letter, detail: { categories: [], dropped: [] }, hidden });
const ready = (t, c, grades, term = 1) => s.as(t, 'select public.mark_semester_ready($1, $2, $3::jsonb)', [c, term, JSON.stringify(grades)]);
const close = async (c, term = 1) => (await one(admin, 'select public.close_semester($1, $2) as n', [c, term])).n;
const reopen = async (c, term = 1) => (await one(admin, 'select public.reopen_semester($1, $2) as n', [c, term])).n;
const ask = (t, c, g, term = 1) => s.as(t, 'select public.request_semester_update($1, $2, $3::jsonb)', [c, term, JSON.stringify(g)]);
const state = async (t, c) => (await one(t, 'select public.semester_state($1) as r', [c])).r;
const mine = async (a, c) => (await one(a, 'select public.my_semester_grades($1) as r', [c])).r;
const page = async () => (await one(admin, 'select public.admin_closing() as r')).r;

const setup = async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const [p] = c.periods;
  const a = await enrollStudent(s, p.code, 'ana');
  const b = await enrollStudent(s, p.code, 'ben');
  // In the class since the semester began, so its work is theirs.
  await s.begin(null);
  for (const [table, column] of [['class_enrollments', 'joined_at'], ['class_enrollment_events', 'occurred_at']]) {
    await s.query(`alter table public.${table} disable trigger user`);
    await s.query(`update public.${table} set ${column} = now() - interval '20 days' where class_id = $1`, [p.id]);
    await s.query(`alter table public.${table} enable trigger user`);
  }
  await s.commit();
  return { t, courseId: c.courseId, p, a, b };
};
/** A hand-in due `due` days from now, handed in by Ana, and scored when `points` is given. */
const handIn = async (x, due, points = null) => {
  const { id: work } = await one(x.t, "select public.new_hand_in($1, null, null, 'Lab report') as id", [x.courseId]);
  await s.as(x.t, "select public.save_hand_in_results_release($1, 'manual')", [work]);
  const { id } = await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [work, x.p.id, at(-15), at(due)]);
  const [{ id: version }] = await s.owner(
    `insert into public.hand_in_versions (assignment_id, class_id, teacher_id, student_id, version, handed_in_at, late, due_at, page_count)
     values ($1, $2, $3, $4, 1, now() - interval '10 days', false, $5, 1) returning id`, [id, x.p.id, x.t, x.a, at(due)]);
  const score = (n) => s.owner('insert into public.hand_in_grades (version_id, teacher_id, total, assignment_id, student_id, class_id) values ($1, $2, $3, $4, $5, $6)', [version, x.t, n, id, x.a, x.p.id]);
  if (points !== null) await score(points);
  const [{ id: act }] = await s.owner('select id from public.activities where hand_in_id = $1', [work]);
  return { work, id, act, score };
};

test('ready, closed, reopened: who may do each, and in that order', async () => {
  const x = await setup();
  assert.equal(await state(x.t, x.courseId), null, 'no semesters, nothing to close');
  await rejects(ready(x.t, x.courseId, []), '42501');
  await dates();
  await rejects(close(x.courseId), '55000', /grades are ready/);
  await rejects(ready(x.t, x.courseId, [], 2), '55000', /not ended/);
  const other = await createTeacher(s, admin);
  for (const uid of [other, x.a]) {
    await rejects(ready(uid, x.courseId, []), '42501');
    await rejects(s.as(uid, 'select public.semester_state($1)', [x.courseId]), '42501');
    await rejects(s.as(uid, 'select public.undo_semester_ready($1, 1)', [x.courseId]), '42501');
    await rejects(ask(uid, x.courseId, grade(x.a, 90)), '42501');
  }
  for (const uid of [x.t, x.a]) {
    for (const call of ['admin_closing()', `close_semester('${x.courseId}', 1)`, `reopen_semester('${x.courseId}', 1)`, `decide_semester_update('${x.courseId}', true)`])
      await rejects(s.as(uid, `select public.${call}`), '42501');
  }
  // Only this class's students, and only real grades.
  const stranger = (await setup()).a;
  await rejects(ready(x.t, x.courseId, [grade(stranger, 90)]), '42501');
  await rejects(ready(x.t, x.courseId, [{ student_id: x.a, percent: '90' }]), '42501');

  await ready(x.t, x.courseId, [grade(x.a, 85.5, 'B'), grade(x.b, null)]);
  assert.deepEqual(await mine(x.a, x.courseId), [], 'ready is not closed');
  await s.as(x.t, 'select public.undo_semester_ready($1, 1)', [x.courseId]);
  await rejects(close(x.courseId), '55000', /grades are ready/);
  await ready(x.t, x.courseId, [grade(x.a, 85.5, 'B'), grade(x.b, null)]);
  await ready(x.t, x.courseId, [grade(x.a, 86, 'B'), grade(x.b, null)]);
  assert.equal((await s.owner('select count(*)::int as n from public.semester_grades where course_id = $1', [x.courseId]))[0].n, 2, 'saved again, not twice');
  assert.equal(await close(x.courseId), 1);
  const st = await state(x.t, x.courseId);
  assert.ok(st.terms[0].closed_at);
  assert.deepEqual(st.grades.map((g) => [g.student_id === x.a, g.percent, g.letter, g.here]).sort(), [[false, null, null, true], [true, 86, 'B', true]]);
  await rejects(ready(x.t, x.courseId, [grade(x.a, 99)]), '55000', /already closed/);
  await rejects(s.as(x.t, 'select public.undo_semester_ready($1, 1)', [x.courseId]), '55000', /already closed/);
  assert.equal((await mine(x.a, x.courseId))[0].grade.percent, 86);

  assert.equal(await reopen(x.courseId), 1);
  assert.deepEqual(await mine(x.a, x.courseId), []);
  await ready(x.t, x.courseId, [grade(x.a, 88, 'B+')]);
  assert.equal(await close(x.courseId), 1);
  assert.equal((await mine(x.a, x.courseId))[0].grade.percent, 88);
  assert.deepEqual((await mine(x.b, x.courseId))[0], { term: 1, grade: null, waiting: false });
  // What it was when it was first closed is kept.
  assert.equal((await s.owner('select count(*)::int as n from public.semester_grades where course_id = $1 and replaced_at is not null', [x.courseId]))[0].n, 2);
});

test("a student reads only their own, and the saved rows aren't theirs to read; one who left keeps theirs for the teacher", async () => {
  const x = await setup();
  await dates();
  await ready(x.t, x.courseId, [grade(x.a, 86, 'B'), grade(x.b, 70, 'C−')]);
  await close(x.courseId);
  for (const table of ['semester_grades', 'semester_closings', 'semester_items', 'semester_grade_requests'])
    for (const uid of [x.a, admin]) assert.equal((await s.as(uid, `select * from public.${table}`)).length, 0, table);
  assert.equal((await mine(x.b, x.courseId))[0].grade.percent, 70);
  const stranger = (await setup()).a;
  await rejects(mine(stranger, x.courseId), '42501');
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p.id, x.b]);
  await rejects(mine(x.b, x.courseId), '42501');
  assert.deepEqual((await state(x.t, x.courseId)).grades.filter((g) => !g.here).map((g) => [g.student_id, g.percent]), [[x.b, 70]]);
});

test('counts of what is left, for the teacher and the admin; the admin gets no student', async () => {
  const x = await setup();
  await dates();
  const work = await handIn(x, -5);
  await handIn(x, 3); // Semester 2's.
  const left = async () => {
    const t = (await state(x.t, x.courseId)).terms[0];
    const c = (await page()).classes.find((k) => k.course_id === x.courseId && k.term === 1);
    assert.deepEqual([c.to_grade, c.unshared], [t.to_grade, t.unshared]);
    return [t.to_grade, t.unshared];
  };
  assert.deepEqual(await left(), [1, 0]);
  await work.score(8);
  assert.deepEqual(await left(), [0, 1]);
  await s.as(x.t, 'select public.release_hand_in_results($1)', [work.id]);
  assert.deepEqual(await left(), [0, 0]);
  // A paper the teacher has, with no score yet, is left to grade too.
  const { id: notes } = await one(x.t, "select public.new_hand_in($1, null, null, 'Reading notes') as id", [x.courseId]);
  await s.owner("update public.hand_ins set submit_by = 'paper' where id = $1", [notes]);
  const { id: paper } = await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [notes, x.p.id, at(-15), at(-5)]);
  assert.deepEqual(await left(), [0, 0]);
  await s.as(x.t, 'select public.check_in_papers($1, $2::jsonb)', [paper, JSON.stringify([{ student_id: x.a, got: true }])]);
  assert.deepEqual(await left(), [1, 0]);
  const [{ id: act }] = await s.owner('select id from public.activities where hand_in_id = $1', [notes]);
  await s.as(x.t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: act, student_id: x.a, fill: 70 }])]);
  assert.deepEqual(await left(), [0, 0]);
  // Typed, and not shown to students yet.
  await s.as(x.t, "select public.save_hand_in_results_release($1, 'manual')", [notes]);
  assert.deepEqual(await left(), [0, 1]);
  await s.as(x.t, 'select public.release_hand_in_results($1)', [paper]);
  assert.deepEqual(await left(), [0, 0]);
  const p = await page();
  assert.ok(!JSON.stringify(p).includes(x.a));
  assert.ok(p.classes.every((c) => c.term === 1), 'Semester 2 is not over');
});

test("a closed grade with a score that isn't shared waits, and shows once it is", async () => {
  const x = await setup();
  await dates();
  const work = await handIn(x, -5, 8);
  await ready(x.t, x.courseId, [grade(x.a, 80, 'B−', [work.id]), grade(x.b, 0, 'F')]);
  await close(x.courseId);
  assert.deepEqual((await mine(x.a, x.courseId))[0], { term: 1, grade: null, waiting: true });
  assert.equal((await mine(x.b, x.courseId))[0].grade.percent, 0);
  // Put away, it's still not shared.
  await s.as(x.t, 'select public.set_hand_in_archived($1, true)', [work.work]);
  assert.equal((await mine(x.a, x.courseId))[0].waiting, true);
  await s.as(x.t, 'select public.set_hand_in_archived($1, false)', [work.work]);
  await s.as(x.t, 'select public.release_hand_in_results($1)', [work.id]);
  assert.equal((await mine(x.a, x.courseId))[0].grade.percent, 80);
});

test('Ask to update: the admin sees both grades, and only a yes changes it', async () => {
  const x = await setup();
  await dates();
  await rejects(ask(x.t, x.courseId, grade(x.a, 88)), '55000', /is open/);
  await ready(x.t, x.courseId, [grade(x.a, 85.5, 'B')]);
  await close(x.courseId);
  await ask(x.t, x.courseId, grade(x.a, 87, 'B+'));
  await ask(x.t, x.courseId, grade(x.a, 88, 'B+'));
  const requests = async () => (await page()).requests;
  const [r, ...rest] = await requests();
  assert.equal(rest.length, 0, 'asking again replaces it');
  assert.deepEqual([r.percent, r.old_percent, r.letter, r.old_letter, r.term], [88, 85.5, 'B+', 'B', 1]);
  const decide = (yes, id = r.id) => s.as(admin, 'select public.decide_semester_update($1, $2)', [id, yes]);
  await decide(false);
  assert.equal((await mine(x.a, x.courseId))[0].grade.percent, 85.5);
  assert.equal((await state(x.t, x.courseId)).requests[0].approved, false);
  await rejects(decide(true), '55000', /has changed/);
  await ask(x.t, x.courseId, grade(x.a, 88, 'B+'));
  await decide(true, (await requests())[0].id);
  assert.deepEqual([(await mine(x.a, x.courseId))[0].grade.percent, (await requests()).length], [88, 0]);
});

test('what counted in a closed semester stays there, and its dates and items are held until it is reopened', async () => {
  const x = await setup();
  await dates();
  const first = await handIn(x, -5, 8);
  const next = await handIn(x, 3);
  await ready(x.t, x.courseId, [grade(x.a, 80)]);
  // Only ready: changing the dates undoes that.
  await dates();
  assert.equal((await state(x.t, x.courseId)).terms[0].ready_at, null);
  await ready(x.t, x.courseId, [grade(x.a, 80)]);
  await close(x.courseId);
  const term = async (id) => (await one(x.t, 'select public.class_grade_setup($1) as r', [x.courseId])).r.item_terms[id];
  await s.as(x.t, 'select public.update_hand_in_assignment($1, $2, $3, null)', [first.id, at(-15), at(4)]);
  assert.deepEqual([await term(first.id), await term(next.id)], [1, 2]);
  await rejects(s.as(x.t, 'select public.set_item_term($1, 2)', [first.act]), '55000', /is closed/);
  await rejects(s.as(x.t, 'select public.set_item_term($1, 1)', [next.act]), '55000', /is closed/);
  assert.equal((await one(x.t, 'select public.item_term_view($1) as r', [first.act])).r.closed, 1);
  assert.equal((await one(x.t, 'select public.item_term_view($1) as r', [next.act])).r.closed, null);
  await rejects(dates(), '55000', /reopen/);
  await rejects(dates(x.courseId), '55000', /reopen/);
  await rejects(s.as(admin, 'select public.clear_term_dates(null)'), '55000', /reopen/);
  await rejects(s.as(admin, "select public.admin_set_meets($1, 's1')", [x.courseId]), '55000', /reopen/);
  // Saving the same choice again is fine.
  await s.as(admin, "select public.admin_set_meets($1, 'year')", [x.courseId]);
  await reopen(null);
  assert.equal(await term(first.id), 2, 'by its date again');
  await dates();
});

test('closing every ready class leaves the others open; a class that runs for one semester has only that one', async () => {
  const x = await setup();
  const y = await setup();
  const z = await setup();
  await dates();
  await s.as(admin, "select public.admin_set_meets($1, 's2')", [z.courseId]);
  assert.deepEqual((await state(z.t, z.courseId)).terms.map((t) => t.term), [2]);
  await rejects(ready(z.t, z.courseId, []), '42501');
  await ready(x.t, x.courseId, [grade(x.a, 80)]);
  assert.equal(await close(null), 1);
  assert.equal((await state(y.t, y.courseId)).terms[0].closed_at, null);
  assert.equal(await reopen(null), 1);
});

test('a unit folds up once all its work counts in a closed semester', async () => {
  const x = await setup();
  await dates();
  const units = async (uid) => (await one(uid, 'select public.closed_units($1) as r', [x.courseId])).r;
  const unit = async (title) => (await one(x.t, 'select public.create_unit($1, $2) as id', [x.courseId, title])).id;
  const [done, mixed, now] = [await unit('Atoms'), await unit('Bonds'), await unit('Moles')];
  let n = 0;
  const put = async (due, u) => s.owner('update public.activities set unit_id = $2, position = $3 where id = $1', [(await handIn(x, due)).act, u, (n += 1)]);
  await put(-5, done);
  await put(-5, mixed);
  await put(3, mixed);
  await put(-5, now);
  await s.as(x.t, 'select public.set_current_unit($1, $2)', [x.courseId, now]);
  assert.deepEqual(await units(x.a), {});
  await ready(x.t, x.courseId, [grade(x.a, 80)]);
  await close(x.courseId);
  assert.deepEqual(await units(x.a), { [done]: 1 });
  assert.deepEqual(await units(x.t), { [done]: 1 });
  const other = await setup();
  await rejects(units(other.a), '42501');
  await rejects(units(other.t), '42501');
  await reopen(x.courseId);
  assert.deepEqual(await units(x.a), {});
});

test("student view's Test student has no saved grade, and its work never holds the semester up", async () => {
  const x = await setup();
  await dates();
  const me = (await one(x.t, 'select public.open_test_student($1) as r', [x.p.id])).r.student_id;
  await s.begin(null);
  for (const [table, column] of [['class_enrollments', 'joined_at'], ['class_enrollment_events', 'occurred_at']]) {
    await s.query(`alter table public.${table} disable trigger user`);
    await s.query(`update public.${table} set ${column} = now() - interval '20 days' where student_id = $1`, [me]);
    await s.query(`alter table public.${table} enable trigger user`);
  }
  await s.commit();
  await handIn(x, -5);
  await handIn({ ...x, a: me }, -5);
  // Two write-ups wait to be graded; only Ana's counts.
  assert.equal((await state(x.t, x.courseId)).terms[0].to_grade, 1);
  await rejects(ready(x.t, x.courseId, [grade(x.a, 90), grade(me, 90)]), '42501');
  await ready(x.t, x.courseId, [grade(x.a, 90), grade(x.b, null)]);
  await close(x.courseId);
  await rejects(ask(x.t, x.courseId, grade(me, 95)), '42501');
  const row = (await one(admin, 'select public.admin_grading() as r')).r.classes.find((k) => k.id === x.courseId);
  assert.equal(row.students, 2);
});
