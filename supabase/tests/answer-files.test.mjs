// Answers in a file, and photos of paper answers after the assessment
// (docs/review/question-types.md, part 6): who can add what and when, the
// phone, and that only the student and their teacher can open them.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let t;
let other;
let c;
before(async () => {
  s = await Session.open('answer-files');
  const admin = await createAdmin(s);
  t = await createTeacher(s, admin);
  other = await createTeacher(s, admin);
  c = await createCourse(s, t, 'Chem', ['P1']);
});
after(async () => {
  await s.close();
});

const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), !message || assert.match(e.message, message), true));

async function quiz(minutes = 10) {
  const { id: testId } = await one(t, "select public.create_test($1, null, 'Unit 1 test', 'test') as id", [c.courseId]);
  const add = async (prompt, spec) =>
    (await one(t, "select public.create_test_spec_question($1, null, 'paper', $2, $3::jsonb, null, 2) as id", [testId, prompt, JSON.stringify(spec)])).id;
  const file = await add('Hand in your graph.', { how: 'file', file_types: ['pdf', 'word'] });
  const paper = await add('Draw CH3Br.', { how: 'paper' });
  if (minutes) await s.as(t, 'select public.save_assessment_settings($1, $2::jsonb)', [testId, JSON.stringify({ paper_upload_minutes: minutes })]);
  await s.as(t, 'select public.publish_test($1)', [testId]);
  const { id: placed } = await one(t, "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [testId, c.periods[0].id]);
  return { testId, file, paper, placed };
}
async function open(q) {
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  const { r } = await one(kid, 'select public.start_assessment_attempt($1) as r', [q.placed]);
  return { kid, attempt: r.attempt_id, paper: r.paper };
}
const submit = (p) => s.as(p.kid, 'select public.submit_assessment_attempt($1)', [p.attempt]);
const put = async (uid, path) => {
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  return path;
};
const sees = async (uid, path) => (await s.as(uid, "select 1 from storage.objects where bucket_id = 'hand-ins' and name = $1", [path])).length === 1;
const name = (p, end = 'jpg') => `${p.kid}/${p.attempt}/answers/${crypto.randomUUID()}.${end}`;
const page = (p, question, path, more = {}) =>
  one(p.kid, 'select public.add_answer_page($1, $2, $3::jsonb) as id', [
    p.attempt,
    question,
    JSON.stringify({ path, kind: path.endsWith('.pdf') ? 'pdf' : 'image', source: 'file', bytes: 1000, width: 100, height: 100, ...more }),
  ]);
const given = async (p, q) => (await s.as(p.kid, 'select given from public.assessment_answers where attempt_id = $1 and question_id = $2', [p.attempt, q]))[0]?.given ?? null;
const photos = async (p) => (await one(p.kid, 'select public.my_paper_photos($1) as r', [p.attempt])).r;

test('a file answer: added and taken off during the test, only the kinds asked for, and never after', async () => {
  const q = await quiz(null);
  const p = await open(q);
  const pdf = await put(p.kid, name(p, 'pdf'));
  const { id } = await page(p, q.file, pdf);
  assert.deepEqual(await given(p, q.file), { files: 1 });
  // What the page says is in it doesn't count; what's there does.
  await s.as(p.kid, 'select public.save_assessment_given_answer($1, $2, null, true)', [p.attempt, q.file]);
  assert.deepEqual(await given(p, q.file), { files: 1 });
  const word = await put(p.kid, name(p, 'docx'));
  const picture = await put(p.kid, name(p));
  await page(p, q.file, picture, { original_path: word, original_name: 'graph.docx' });
  await rejects(page(p, q.file, await put(p.kid, name(p))), '22023', /doesn't take that kind/);
  await rejects(page(p, q.file, name(p, 'pdf')), '22023', /didn't upload/);
  await rejects(page(p, q.paper, pdf), '42501');
  await rejects(page(p, null, pdf), '42501');

  assert.equal(await sees(t, pdf), true);
  assert.equal(await sees(other, pdf), false);
  const classmate = await open(q);
  assert.equal(await sees(classmate.kid, pdf), false);
  assert.equal((await s.as(classmate.kid, 'select id from public.assessment_answer_pages')).length, 0);
  assert.equal((await s.as(t, 'select id from public.assessment_answer_pages where attempt_id = $1', [p.attempt])).length, 2);
  await rejects(put(classmate.kid, name(p, 'pdf')), '42501');

  const { f } = await one(p.kid, 'select public.remove_answer_page($1) as f', [id]);
  assert.deepEqual(f, [pdf]);
  assert.deepEqual(await given(p, q.file), { files: 1 });
  await submit(p);
  await rejects(put(p.kid, name(p, 'pdf')), '42501');
  await rejects(page(p, q.file, pdf), '55000', /this is over/);
  assert.equal(await photos(p), null, 'this test takes paper by hand');
});

test('no file: 0 points without waiting; with one, it waits for the teacher', async () => {
  const q = await quiz(null);
  const p = await open(q);
  await submit(p);
  const waits = async (x) => (await s.as(t, 'select to_grade from public.assessment_attempt_scores where attempt_id = $1', [x.attempt]))[0].to_grade;
  assert.equal(await waits(p), 1, 'only the paper one');
  const p2 = await open(q);
  await page(p2, q.file, await put(p2.kid, name(p2, 'pdf')));
  await submit(p2);
  assert.equal(await waits(p2), 2);
});

test('photos of paper answers: after submitting, for as long as the teacher set', async () => {
  const q = await quiz(10);
  const p = await open(q);
  const ask = Object.fromEntries(p.paper.map((x) => [x.question_id, x.ask]));
  assert.deepEqual(ask[q.paper], { how: 'paper', upload: true });
  assert.equal(await photos(p), null);
  await rejects(page(p, null, name(p)), '42501');
  await submit(p);
  const info = await photos(p);
  assert.deepEqual(info.questions, [{ number: p.paper.find((x) => x.question_id === q.paper).position, prompt: 'Draw CH3Br.' }]);
  assert.equal(Math.round((Date.parse(info.until) - Date.parse(info.server_now)) / 60_000), 10);
  const jpg = await put(p.kid, name(p));
  const { id } = await page(p, null, jpg);
  assert.equal(await sees(t, jpg), true);
  await s.as(p.kid, 'select public.remove_answer_page($1)', [id]);
  await page(p, null, jpg);

  // Time's up; more minutes open it again.
  await s.owner("update public.assessments set paper_upload_minutes = 1 where id = $1", [q.testId]);
  await s.owner("alter table public.assessment_attempts disable trigger user");
  await s.owner("update public.assessment_attempts set submitted_at = now() - interval '5 minutes' where id = $1", [p.attempt]);
  await s.owner("alter table public.assessment_attempts enable trigger user");
  await rejects(put(p.kid, name(p)), '42501');
  await rejects(page(p, null, jpg), '55000', /time to add photos is over/);
  await s.as(t, 'select public.save_assessment_settings($1, $2::jsonb)', [q.testId, '{"paper_upload_minutes": 30}']);
  await put(p.kid, name(p));
  await rejects(s.as(t, 'select public.save_assessment_settings($1, $2::jsonb)', [q.testId, '{"paper_upload_minutes": 0}']), '22023', /1 to 120/);

  const { id: copy } = await one(t, 'select public.duplicate_assessment($1) as id', [q.testId]);
  assert.equal((await one(t, 'select paper_upload_minutes as m from public.assessments where id = $1', [copy])).m, 30);
});

test('the phone: a code for the submitted paper, and its photos reach only that student', async () => {
  const q = await quiz(10);
  const p = await open(q);
  await rejects(one(p.kid, 'select public.start_hand_in_phone($1) as r', [p.attempt]), '42501');
  await submit(p);
  const { r: code } = await one(p.kid, 'select public.start_hand_in_phone($1) as r', [p.attempt]);
  assert.ok(Date.parse(code.expires_at) <= Date.parse((await photos(p)).until));
  const anon = async (sql, params) => {
    await s.begin(null);
    try {
      await s.query('set local role anon');
      const rows = await s.query(sql, params);
      await s.commit();
      return rows;
    } catch (e) {
      await s.rollback().catch(() => {});
      throw e;
    }
  };
  const [{ i }] = await anon('select public.hand_in_phone_info($1) as i', [code.token]);
  assert.equal(i.title, 'Unit 1 test');
  assert.equal(i.questions.length, 1);
  assert.equal(JSON.stringify(i).includes('CH3Br'), false, 'the phone link never holds the questions');
  const [{ tok }] = await anon('select public.redeem_hand_in_phone_code($1) as tok', [code.code]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(400)]);
  const [{ n }] = await anon("select public.add_hand_in_phone_page($1, '{}'::jsonb, $2, $2) as n", [tok, jpeg]);
  assert.equal(n, 1);
  const classmate = await open(q);
  assert.equal((await s.as(classmate.kid, 'select * from public.claim_hand_in_phone_pages($1)', [p.attempt])).length, 0);
  const { r: state } = await one(p.kid, 'select public.hand_in_phone_state($1) as r', [p.attempt]);
  assert.deepEqual([state.live, state.waiting], [true, 1]);
  const pages = await s.as(p.kid, 'select * from public.claim_hand_in_phone_pages($1)', [p.attempt]);
  assert.equal(pages.length, 1);
  await s.as(p.kid, 'select public.drop_hand_in_phone_page($1)', [pages[0].id]);
  await s.as(p.kid, 'select public.stop_hand_in_phone($1)', [p.attempt]);
  assert.equal((await anon('select public.hand_in_phone_info($1) as i', [tok]))[0].i, null);
});
