// Migration 20: reference sheets allowed per assignment (docs/assessments-design.md, phase 1).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { answer, buildCourse, createAdmin, createTeacher, createUser, dealCard, enrollStudent, practice, startAttempt } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('reference-sheets');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const setSheets = async (uid, assignmentId, ids) =>
  (await s.as(uid, 'select public.set_assignment_reference_sheets($1, $2::text[]) as r', [assignmentId, ids]))[0].r;
const stored = async (assignmentId) =>
  (await s.owner('select reference_sheet_ids as ids from public.assignments where id = $1', [assignmentId]))[0].ids;
const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);

test('a new assignment allows no sheets', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative' });
  assert.deepEqual(await stored(course.assignmentId), []);
});

test('the teacher sets the list: stored sorted and without duplicates, and can clear it', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative' });
  const r = await setSheets(course.teacherId, course.assignmentId, ['solubility', 'periodic-table', 'solubility']);
  assert.deepEqual(r, ['periodic-table', 'solubility']);
  assert.deepEqual(await stored(course.assignmentId), ['periodic-table', 'solubility']);
  assert.deepEqual(await setSheets(course.teacherId, course.assignmentId, []), []);
  assert.deepEqual(await stored(course.assignmentId), []);
});

test('an enrolled student can read the list; nobody else can change it', async () => {
  const course = await buildCourse(s, admin, { mode: 'graded' });
  const student = await enrollStudent(s, course.code);
  await setSheets(course.teacherId, course.assignmentId, ['electronegativity']);
  const rows = await s.as(student, 'select reference_sheet_ids as ids from public.assignments where id = $1', [course.assignmentId]);
  assert.deepEqual(rows.map((r) => r.ids), [['electronegativity']]);

  const otherTeacher = await createTeacher(s, admin);
  const stranger = await createUser(s, 'stranger');
  await rejects(setSheets(student, course.assignmentId, []), '42501');
  await rejects(setSheets(otherTeacher, course.assignmentId, []), '42501');
  await rejects(setSheets(stranger, course.assignmentId, []), '42501');
  await rejects(s.as(course.teacherId, 'update public.assignments set reference_sheet_ids = $2 where id = $1',
    [course.assignmentId, ['periodic-table']]), '42501');
  assert.deepEqual(await stored(course.assignmentId), ['electronegativity']);
});

test('invalid lists are refused', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative' });
  for (const bad of [null, ['Periodic-Table'], ['periodic table'], ['x'.repeat(41)], [''], ['ok', null]]) {
    await rejects(setSheets(course.teacherId, course.assignmentId, bad), '22023');
  }
  const many = Array.from({ length: 21 }, (_, i) => `sheet-${i}`);
  await rejects(setSheets(course.teacherId, course.assignmentId, many), '22023');
  assert.equal((await setSheets(course.teacherId, course.assignmentId, many.slice(0, 20))).length, 20);
  // The table refuses bad values even from a privileged writer.
  await rejects(s.owner("update public.assignments set reference_sheet_ids = '{BAD}' where id = $1", [course.assignmentId]), '23514');
});

test('changeable after students start practicing; not once the assignment is archived', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative' });
  const student = await enrollStudent(s, course.code);
  await practice(s, student, course.assignmentId, 1);
  assert.deepEqual(await setSheets(course.teacherId, course.assignmentId, ['activity-series']), ['activity-series']);
  await s.as(course.teacherId, 'select public.archive_assignment($1)', [course.assignmentId]);
  await rejects(setSheets(course.teacherId, course.assignmentId, []), '22023');
  assert.deepEqual(await stored(course.assignmentId), ['activity-series']);
});

// Practice §4.5: leaving full screen with the reference panel open and coming
// back within 5 seconds is decided in the browser, which then logs a 'left'
// that names no card. The database must log it and void nothing.
test('an excused full-screen exit is logged and voids nothing; a normal one voids the card', async () => {
  const course = await buildCourse(s, admin, { mode: 'formative', fullScreen: true });
  const student = await enrollStudent(s, course.code);
  const attempt = await startAttempt(s, student, course.assignmentId);
  const card = await dealCard(s, student, attempt.attempt_id);
  const event = async (itemId, detail) =>
    (await s.as(student, "select public.record_practice_event($1, 'left', $2, $3::jsonb) as r",
      [attempt.attempt_id, itemId, JSON.stringify(detail)]))[0].r;

  const excused = await event(null, { reason: 'fullscreen_exit', reference_panel: true, excused: true, away_ms: 2300 });
  assert.equal(excused.voided, false);
  const [logged] = await s.owner(
    "select detail from public.practice_events where attempt_id = $1 and kind = 'left' order by id desc limit 1",
    [attempt.attempt_id]);
  assert.equal(logged.detail.excused, true);
  assert.equal(logged.detail.during_card, false);
  const voids = async () => (await s.owner('select count(*)::int as n from public.attempt_item_voids where attempt_id = $1', [attempt.attempt_id]))[0].n;
  assert.equal(await voids(), 0);
  // The same card is still on screen and still counts.
  assert.equal((await dealCard(s, student, attempt.attempt_id)).item_id, card.item_id);
  await answer(s, student, card.item_id, true); // would be refused if the card were voided
  const [{ n }] = await s.owner('select count(*)::int as n from public.question_responses where attempt_item_id = $1', [card.item_id]);
  assert.equal(n, 1);

  // Any other exit: the page names the card, and it's voided.
  const next = await dealCard(s, student, attempt.attempt_id);
  const normal = await event(next.item_id, { reason: 'fullscreen_exit' });
  assert.equal(normal.voided, true);
  assert.equal(await voids(), 1);
});
