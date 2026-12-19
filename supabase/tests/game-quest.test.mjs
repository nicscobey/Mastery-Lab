// Game mode, step 2 (docs/game-mode-design.md, GQ1): the class's Quest look
// switch and a student's own Plain look. Settings only: nothing about
// answers, levels or grades.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('game-quest');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
// As a signed-out visitor (anon), in a transaction that's always rolled back.
async function anon(sql, params = []) {
  await s.begin();
  try {
    await s.query('set local role anon');
    return await s.query(sql, params);
  } finally {
    await s.rollback().catch(() => {});
  }
}

test('the Quest look is on by default; only the class teacher can switch it, and only known settings', async () => {
  const t = await createTeacher(s, admin);
  const other = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const a = await enrollStudent(s, c.periods[0].code, 'a');

  assert.equal((await one(a, 'select game_quest from public.courses where id = $1', [c.courseId])).game_quest, true);
  const saved = await one(t, "select public.save_game_settings($1, '{\"quest\": false}') as r", [c.courseId]);
  assert.deepEqual(saved.r, { quest: false, race: true, daily_goal: 20 });
  // The student reads it from their own class.
  assert.equal((await one(a, 'select game_quest from public.courses where id = $1', [c.courseId])).game_quest, false);

  await rejects(s.as(a, "select public.save_game_settings($1, '{\"quest\": true}')", [c.courseId]), '42501');
  await rejects(s.as(other, "select public.save_game_settings($1, '{\"quest\": true}')", [c.courseId]), '42501');
  await rejects(s.as(t, "select public.save_game_settings($1, '{\"quest\": \"yes\"}')", [c.courseId]), '22023');
  await rejects(s.as(t, "select public.save_game_settings($1, '{\"stars\": true}')", [c.courseId]), '22023');
  await rejects(s.as(t, 'select public.save_game_settings($1, null)', [c.courseId]), '22023');
  await rejects(anon('select public.save_game_settings($1, \'{"quest": true}\')', [c.courseId]), '42501');
  assert.equal((await one(t, 'select game_quest from public.courses where id = $1', [c.courseId])).game_quest, false);
});

test("a student's Plain look is their own: kept on their profile, set only by them", async () => {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1']);
  const a = await enrollStudent(s, c.periods[0].code, 'a');
  const b = await enrollStudent(s, c.periods[0].code, 'b');

  const plain = async (uid, who) => (await one(uid, 'select practice_plain_look as p from public.profiles where id = $1', [who])).p;
  assert.equal(await plain(a, a), false);
  await s.as(a, 'select public.set_practice_look(true)');
  assert.equal(await plain(a, a), true);
  assert.equal(await plain(b, b), false, "another student's choice is untouched");
  // The teacher can see it (their students' profiles), but can't set it:
  // the function only ever changes the caller's own profile.
  assert.equal(await plain(t, a), true);
  await s.as(t, 'select public.set_practice_look(false)');
  assert.equal(await plain(t, a), true, "the teacher's call left the student's choice alone");
  await rejects(anon('select public.set_practice_look(true)'), '42501');
  await rejects(s.as(a, 'select public.set_practice_look(null)'), '22023');
  // No table writes outside the functions.
  await rejects(s.as(a, 'update public.profiles set practice_plain_look = false where id = $1', [a]), '42501');
  await s.as(a, 'select public.set_practice_look(false)');
  assert.equal(await plain(a, a), false);
});
