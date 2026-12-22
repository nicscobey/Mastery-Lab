// The Dec 20 release (docs/review/release-dec20.md): the hand-in, GS3 and
// units lines together. Each test here fails without
// 20270212120000_mastery_lab_release_reconcile.sql
// (MASTERY_MIGRATIONS_SKIP=20270212120000). Run as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { choiceFor, createAdmin, createAssignment, createCourse, createTeacher, dealCard, enrollStudent, startAttempt } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('release-reconcile');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, text) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), text ? assert.match(e.message, text) : true, true));
const hour = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const NOTE = 'select public.new_unit_note($1, $2, $3, $4, $5, $6, $7, $8, $9) as id';

// One transaction as anon (a calendar app fetching the link, signed out).
async function asAnon(sql, params = []) {
  await s.begin();
  try {
    await s.query('set local role anon');
    const rows = await s.query(sql, params);
    await s.commit();
    return rows;
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}

// A class with a unit holding a resource, a heading and a hand-in assigned
// to P1 (open an hour ago, due tomorrow); a student in P1.
async function setup() {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  const unit = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Unit 1'])).id;
  const resource = (await one(t, 'select public.new_resource($1, $2, null, $3) as id', [c.courseId, unit, 'Notes'])).id;
  const heading = (await one(t, NOTE, [c.courseId, unit, 1, 'heading', 'Week 1', null, null, null, null])).id;
  const item = (await one(t, 'select public.new_hand_in($1, $2, null, $3) as id', [c.courseId, unit, 'Lab write-up'])).id;
  const aid = (await one(t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [item, p1.id, at(-hour), at(24 * hour)])).id;
  const student = await enrollStudent(s, p1.code, 'ana');
  return { t, c, p1, unit, resource, heading, item, aid, student };
}

async function addPage(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  const page = { path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000 };
  return (await one(uid, 'select public.add_hand_in_page($1, $2::jsonb) as id', [aid, JSON.stringify(page)])).id;
}

test('a hand-in sits in a unit next to a resource and a heading; its placement keeps its hand-in', async () => {
  const x = await setup();
  const kinds = await s.owner('select kind from public.activities where course_id = $1 order by position', [x.c.courseId]);
  assert.deepEqual(kinds.map((k) => k.kind).sort(), ['handin', 'heading', 'resource']);
  // Moving it (position, unit) is fine; its hand-in, kind and the other kinds' ids can't change.
  const [act] = await s.owner('select id from public.activities where hand_in_id = $1', [x.item]);
  await s.owner('update public.activities set position = 99 where id = $1', [act.id]);
  const other = (await one(x.t, 'select public.new_hand_in($1, $2, null, $3) as id', [x.c.courseId, x.unit, 'Another'])).id;
  await rejects(s.owner('update public.activities set hand_in_id = $2 where id = $1', [act.id, other]), '55000', /hand_in_id/);
  await rejects(s.owner("update public.activities set kind = 'resource' where id = $1", [act.id]), '55000');
  // A hand-in placement must name its hand-in, and only a hand-in may.
  await assert.rejects(
    s.owner("insert into public.activities (teacher_id, course_id, unit_id, position, kind) values ($1, $2, $3, 9, 'handin')", [x.t, x.c.courseId, x.unit]),
    (e) => e.code === '23514',
  );
});

test('the calendar feed has hand-ins again, and leaves them out while their unit is hidden', async () => {
  const x = await setup();
  const token = (await one(x.student, 'select public.make_calendar_feed() as t')).t;
  const handIns = async () =>
    (await asAnon('select public.calendar_feed($1) as f', [token]))[0].f.events.filter((e) => e.kind === 'handin').map((e) => [e.id, e.title]);
  assert.deepEqual(await handIns(), [[x.aid, 'Lab write-up']]);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unit]);
  assert.deepEqual(await handIns(), []);
  await s.as(x.t, 'select public.set_unit_visibility($1, false, $2)', [x.unit, at(48 * hour)]);
  assert.deepEqual(await handIns(), [], 'not before the unit shows');
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unit]);
  assert.deepEqual(await handIns(), [[x.aid, 'Lab write-up']]);
});

test('a hand-in in a hidden unit: the student reads nothing of it and can add no page or hand in; the teacher still can', async () => {
  const x = await setup();
  await addPage(x.student, x.aid);
  const seen = async (uid) => ({
    item: (await s.as(uid, 'select id from public.hand_ins where id = $1', [x.item])).length,
    period: (await s.as(uid, 'select id from public.hand_in_assignments where id = $1', [x.aid])).length,
    mine: (await s.as(uid, 'select hand_in_assignment_id from public.my_hand_ins where hand_in_assignment_id = $1', [x.aid])).length,
  });
  assert.deepEqual(await seen(x.student), { item: 1, period: 1, mine: 1 });

  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [x.unit]);
  assert.deepEqual(await seen(x.student), { item: 0, period: 0, mine: 0 });
  await rejects(addPage(x.student, x.aid), '22023', /hasn't opened this yet/);
  await rejects(s.as(x.student, 'select public.hand_in_work($1)', [x.aid]), '22023', /hasn't opened this yet/);
  // The teacher reads it all, and their own draft rows are untouched.
  assert.deepEqual((await seen(x.t)).item + (await seen(x.t)).period, 2);
  assert.equal((await s.owner('select count(*)::int as n from public.hand_in_pages where assignment_id = $1', [x.aid]))[0].n, 1);

  // Shown on a later date: still nothing until then.
  await s.as(x.t, 'select public.set_unit_visibility($1, false, $2)', [x.unit, at(48 * hour)]);
  assert.deepEqual(await seen(x.student), { item: 0, period: 0, mine: 0 });

  // Shown again: the draft is still there and hands in.
  await s.as(x.t, 'select public.set_unit_visibility($1, false, null)', [x.unit]);
  assert.deepEqual(await seen(x.student), { item: 1, period: 1, mine: 1 });
  const r = (await one(x.student, 'select public.hand_in_work($1) as r', [x.aid])).r;
  assert.equal(r.page_count, 1);
});

test('extra credit for stars: a student sees no line for a hidden unit, or for a practice in one', async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const p1 = c.periods[0];
  await one(t, 'select public.save_gradebook_categories($1, true, $2::jsonb, \'{}\'::jsonb) as r', [
    c.courseId,
    JSON.stringify([{ id: null, name: 'Practice', weight: 100 }]),
  ]);
  const [cat] = await s.owner('select id from public.gradebook_categories where course_id = $1', [c.courseId]);
  const unit = (await one(t, 'select public.create_unit($1, $2) as id', [c.courseId, 'Moles'])).id;
  const skill = (await one(t, 'select public.create_objective($1, $2, null, $3, null) as id', [c.courseId, unit, 'Molar mass'])).id;
  for (let i = 1; i <= 12; i += 1) {
    const { q } = await one(t, `select public.create_question($1, $2, array['Right', 'W1', 'W2', 'W3'], 1, 'E') as q`, [skill, `Q${i}`]);
    await s.as(t, 'select public.activate_question($1)', [q]);
  }
  const review = (await one(t, 'select public.create_review($1, $2, $3, null) as id', [c.courseId, unit, 'Moles practice'])).id;
  await s.as(t, 'select public.set_review_objectives($1, $2::uuid[])', [review, [skill]]);
  await s.as(t, 'select public.publish_review($1)', [review]);
  await s.as(t, 'select public.set_item_category((select id from public.activities where review_id = $1), $2)', [review, cat.id]);
  const practice = await createAssignment(s, t, { reviewId: review, classId: p1.id, dueInSeconds: 86400 });
  const a = await enrollStudent(s, p1.code, 'a');
  const save = (settings) => one(t, 'select public.save_star_extra_credit($1, null, $2::jsonb) as id', [c.courseId, JSON.stringify(settings)]);
  await save({ unit_id: unit, category_id: cat.id, points: 2, star_target: 10, show_before_due: true });
  await save({ review_id: review, category_id: cat.id, points: 1, star_target: 5, show_before_due: true });
  const { attempt_id: attemptId } = await startAttempt(s, a, practice);
  const card = await dealCard(s, a, attemptId);
  await s.as(a, 'select public.submit_response($1, $2)', [card.item_id, await choiceFor(s, card.item_id, true)]);

  const titles = async () => (await s.as(a, 'select title from public.my_star_extra_credit($1) order by title', [c.courseId])).map((r) => r.title);
  assert.deepEqual(await titles(), ['Moles', 'Moles practice']);
  await s.as(t, 'select public.set_unit_visibility($1, true, null)', [unit]);
  assert.deepEqual(await titles(), []);
  // The teacher's grades still count them (nothing stored changes).
  assert.equal((await s.as(t, 'select * from public.star_extra_credit_grades($1)', [c.courseId])).filter((r) => r.student_id === a).length, 2);
  await s.as(t, 'select public.set_unit_visibility($1, false, null)', [unit]);
  assert.deepEqual(await titles(), ['Moles', 'Moles practice']);
});
