// Canvas Studio videos from an import: a video lesson that needs its video,
// with its unit, category, points, due date and note. It can't be assigned
// until it has a link, and a second import makes no copies.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createTeacher } from './lib/fixtures.mjs';

let s;
let teacher;
let other;
before(async () => {
  s = await Session.open('studio-videos');
  const admin = await createAdmin(s);
  teacher = await createTeacher(s, admin);
  other = await createTeacher(s, admin);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, words) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), words && assert.match(e.message, words), true));
const one = async (sql, params = [], uid = teacher) => (await s.as(uid, sql, params))[0];
const base = { questions: 0, notes: [], skipped: [], include: true, unit_source_id: 'm1' };
const list = [
  { ...base, kind: 'unit', source_id: 'm1', title: 'Week 1', target: null, unit_source_id: null, content: {} },
  {
    ...base, kind: 'page', source_id: 'as6', title: 'Watch: Whisking', target: 'video', place: 2, published: true,
    content: { role: 'assignment', html: '<p>Watch it.</p>', files: [], video: { quiz: true, points: 11 } },
    grade: { group: 'g1', points: 11, dueAt: '2027-01-15T07:59:59.000Z', type: 'points', counts: true, handsIn: null },
  },
  { ...base, kind: 'page', source_id: 'studio:abcd-1', title: 'Folding batter', target: 'video', place: 1, content: { role: 'video', video: { quiz: false } } },
  { ...base, kind: 'page', source_id: 'as7', title: 'Notes: Folding', target: 'hand_in', place: 1, content: { role: 'assignment', html: '<p>Notes.</p>', files: [] } },
];
const setup = {
  weighted: false, late: null, use_late: false, use_points: true, use_due: true,
  categories: [{ source_id: 'g1', canvas: 'Videos', name: 'Videos', weight: 0, drop: 0, include: true, existing_id: null }],
};
const claim = async (id) => (await one('select public.claim_course_import($1) as c', [id])).c;
const rows = (id) => s.as(teacher, 'select * from public.course_import_items where import_id = $1 order by position', [id]);
async function staged(course) {
  const { id } = await one('select public.start_course_import($1, $2) as id', [course, 'x.imscc']);
  await s.as(teacher, 'select public.course_import_uploaded($1)', [id]);
  const { token } = await claim(id);
  await s.as(teacher, 'select public.stage_course_import($1, $2, $3, true, true, $4)', [
    id, token, JSON.stringify(list), JSON.stringify({ id: '7', title: 'Kitchen', contents: {}, date_shift_days: 0, grade_setup: setup }),
  ]);
  return id;
}
async function run(id) {
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const waiting = (await rows(id)).filter((r) => r.status === 'waiting');
  for (const r of waiting) {
    await s.as(teacher, `select public.${r.kind === 'page' ? 'import_course_page' : 'import_course_item'}($1, $2, $3)`, [id, token, r.id]);
  }
  for (const r of (await rows(id)).filter((x) => x.status === 'imported' && x.content.html !== undefined)) {
    await s.as(teacher, 'select public.fill_course_page($1, $2, $3, $4, $5, $6)', [id, token, r.id, r.content.html, 'Watch it.', '[]']);
  }
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  return Object.fromEntries((await rows(id)).map((r) => [r.source_id, r]));
}
const newCourse = async () => (await asClassMaker(s, teacher, `select public.create_course('Kitchen', 'chemistry', '2026-27', array['Period 1']) as id`))[0].id;

test('a Studio video becomes a lesson with no link, in its unit and place, with its category, due date and note', async () => {
  const course = await newCourse();
  const made = await run(await staged(course));
  assert.deepEqual([made.as6.result_kind, made['studio:abcd-1'].result_kind, made.as7.result_kind], ['video', 'video', 'hand_in']);
  const [v] = await s.owner('select source, url, provider_id, note, from_canvas from public.videos where id = $1', [made.as6.result_id]);
  assert.deepEqual(v, { source: 'needed', url: null, provider_id: null, note: 'Watch it.', from_canvas: { quiz: true, points: 11 } });
  const [f] = await s.owner('select note, from_canvas from public.videos where id = $1', [made['studio:abcd-1'].result_id]);
  assert.deepEqual(f, { note: null, from_canvas: { quiz: false } });
  // The lesson sits just before the work its video was in.
  const order = await s.owner(
    `select l.source_id, g.name from public.activities a
       join public.canvas_links l on l.course_id = a.course_id and l.target_id in (a.video_id, a.hand_in_id)
       left join public.gradebook_categories g on g.id = a.category_id
      where a.course_id = $1 and a.unit_id = $2 order by a.position`, [course, made.m1.result_id]);
  assert.deepEqual(order.map((r) => r.source_id), ['studio:abcd-1', 'as7', 'as6']);
  assert.equal(order[2].name, 'Videos');
  const [due] = await s.owner(`select due_at from public.canvas_links where course_id = $1 and kind = 'video' and source_id = 'as6'`, [course]);
  assert.equal(due.due_at.toISOString(), '2027-01-15T07:59:59.000Z');

  // Again: nothing new.
  const again = await run(await staged(course));
  assert.equal(again.as6.status, 'skipped');
  assert.equal(again.as6.result_id, made.as6.result_id);
  const [n] = await s.owner('select count(*)::int as n from public.activities where course_id = $1 and video_id is not null', [course]);
  assert.equal(n.n, 2);
});

test('it can take timed questions, but not be assigned, until it has its video', async () => {
  const course = await newCourse();
  const made = await run(await staged(course));
  const video = made.as6.result_id;
  const [period] = await s.owner('select id from public.classes where course_id = $1', [course]);
  const assign = () => one('select public.assign_video($1, $2, now(), null) as id', [video, period.id]);
  await rejects(assign(), '22023', /add the video first/);
  const { id: question } = await one(`select public.add_video_question($1, 'choice', 95, $2) as id`, [
    video, JSON.stringify({ prompt: 'Why whisk?', choices: ['Air', 'Heat'], correct_index: 1, points: 2 }),
  ]);
  const { id: copy } = await one('select public.duplicate_video($1) as id', [video]);
  const [c] = await s.owner('select source, from_canvas from public.videos where id = $1', [copy]);
  assert.deepEqual(c, { source: 'needed', from_canvas: { quiz: true, points: 11 } });

  const link = ['youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'];
  await rejects(one('select public.replace_video_link($1, $2, $3, $4, null, null)', [video, ...link], other), '42501');
  // Nobody can ask for a lesson with no link, or take one away.
  await rejects(one(`select public.replace_video_link($1, 'needed', null, null, null, null)`, [video]), '22023');
  await one('select public.replace_video_link($1, $2, $3, $4, null, 300)', [video, ...link]);
  assert.ok((await assign()).id);
  const [q] = await s.owner('select at_seconds from public.video_questions where id = $1', [question]);
  assert.equal(q.at_seconds, 95);
});

test('the review: a Studio assignment is a lesson or a resource, and one from a page is only ever a lesson', async () => {
  const id = await staged(await newCourse());
  const by = Object.fromEntries((await rows(id)).map((r) => [r.source_id, r.id]));
  const choose = (item, target) => s.as(teacher, 'select public.save_course_import_choices($1, $2, $3)', [id, [by[item]], JSON.stringify({ target })]);
  await rejects(choose('as6', 'hand_in'), '22023');
  await rejects(choose('as7', 'video'), '22023');
  await rejects(choose('studio:abcd-1', 'resource'), '22023');
  await choose('as6', 'resource');
  await choose('as7', 'resource');
  const made = await run(id);
  assert.equal(made.as6.result_kind, 'resource');
  assert.ok(made.as6.notes.some((n) => n.code === 'score-left-out'));
});
