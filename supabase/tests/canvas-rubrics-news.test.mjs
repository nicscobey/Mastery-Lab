// Rubrics and announcements from a Canvas course (20270710120000): a rubric
// goes in the class's list and on the hand-ins it scored, never changing what
// they're worth; an announcement is only ever a draft; a second import makes
// nothing twice.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createTeacher, createUser, enrollStudent } from './lib/fixtures.mjs';

let s;
let teacher;
let other;
let student;
before(async () => {
  s = await Session.open('canvas-rubrics-news');
  const admin = await createAdmin(s);
  teacher = await createTeacher(s, admin);
  other = await createTeacher(s, admin);
  student = await createUser(s, 'student');
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const newCourse = async (uid = teacher) => (await asClassMaker(s, uid, `select public.create_course('Kitchen', 'chemistry', '2026-27', array['Period 1', 'Period 2']) as id`))[0].id;
const base = { target: null, questions: 0, notes: [], skipped: [], include: true, unit_source_id: null };
const level = (name, n) => ({ name, min: n, max: n, desc: '' });
const rubric = (id, title, points, extra = {}) => ({
  ...base, kind: 'rubric', source_id: id, title,
  content: { rubric: { name: title, scoring: 'points', order: 'high', range: false, rows: [{ title: 'Crust', desc: '', kind: 'levels', points, levels: [level('Yes', points), level('No', 0)] }], ...extra } },
});
const work = (id, points, link, extra = {}) => ({
  ...base, kind: 'page', source_id: id, title: `Work ${id}`, target: 'hand_in', content: { role: 'assignment', html: `<p>Do ${id}</p>`, files: [] },
  grade: { group: null, points, dueAt: null, type: 'points', counts: true, handsIn: 'online', ...(link ? { rubric: link } : {}) }, ...extra,
});
const news = (id, extra = {}) => ({ ...base, kind: 'news', source_id: id, title: `News ${id}`, content: { html: `<p>About ${id}</p>`, text: 'About', files: [] }, ...extra });
const setup = { weighted: false, late: null, use_late: false, use_points: true, use_due: false, categories: [] };

const claim = async (id) => (await s.as(teacher, 'select public.claim_course_import($1) as c', [id]))[0].c;
async function staged(course, list) {
  const id = (await s.as(teacher, 'select public.start_course_import($1, $2) as id', [course, 'x.imscc']))[0].id;
  await s.as(teacher, 'select public.course_import_uploaded($1)', [id]);
  const { token } = await claim(id);
  await s.as(teacher, 'select public.stage_course_import($1, $2, $3, true, true, $4)', [
    id, token, JSON.stringify(list), JSON.stringify({ id: '77', title: 'Kitchen', contents: {}, date_shift_days: 0, grade_setup: setup }),
  ]);
  return id;
}
const rows = (id) => s.as(teacher, 'select * from public.course_import_items where import_id = $1 order by position', [id]);
const makeNews = (id, token, item, html = '<p>Hi</p>', notes = [], uid = teacher) =>
  s.as(uid, 'select public.import_course_news($1, $2, $3, $4, $5)', [id, token, item, html, JSON.stringify(notes)]);
async function run(id, { html, notes } = {}) {
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const waiting = (await rows(id)).filter((x) => x.status === 'waiting');
  for (const r of waiting.filter((x) => x.kind !== 'news')) {
    await s.as(teacher, `select public.${r.kind === 'page' ? 'import_course_page' : 'import_course_rubric'}($1, $2, $3)`, [id, token, r.id]);
  }
  for (const r of await rows(id)) {
    if (r.kind === 'page' && r.status === 'imported') await s.as(teacher, 'select public.fill_course_page($1, $2, $3, $4, $5, $6)', [id, token, r.id, r.content.html, 'x', '[]']);
  }
  // An announcement still to make holds the import open.
  if (waiting.some((x) => x.kind === 'news')) await rejects(s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]), '55000');
  for (const r of waiting.filter((x) => x.kind === 'news')) await makeNews(id, token, r.id, html, notes);
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  return Object.fromEntries((await rows(id)).map((r) => [r.source_id, r]));
}
const codes = (item) => item.notes.map((n) => n.code);
const onWork = async (handIn) =>
  (await s.owner(
    `select h.points::float as points, u.rubric ->> 'name' as name, u.rubric_id, u.sets_score, u.show_total, jsonb_array_length(h.rubric) as seen
       from public.hand_ins h left join public.hand_in_rubrics u on u.hand_in_id = h.id where h.id = $1`, [handIn]))[0];
const drafts = () => s.owner('select * from public.class_posts where teacher_id = $1 order by updated_at desc', [teacher]);

test('a rubric goes in the list and on its hand-ins, and sets the score only when the points agree', async () => {
  const course = await newCourse();
  const list = [
    rubric('r25', 'Loaf', 25), rubric('r10', 'Crust', 10), rubric('rf', 'Talk', 2, { scoring: 'feedback' }), rubric('rx', 'Left out', 3),
    work('same', 25, { id: 'r25', grading: true }),
    work('differs', 8, { id: 'r10', grading: true }),
    work('feedback', 25, { id: 'r25', grading: false, hideTotal: true }),
    work('none', null, { id: 'r10', grading: true }),
    work('levels', 5, { id: 'rf', grading: true }),
    work('unticked', 3, { id: 'rx', grading: true }),
    work('read', 10, { id: 'r10', grading: true }, { target: 'resource' }),
    work('plain', 7),
  ];
  const id = await staged(course, list);
  const at = Object.fromEntries((await rows(id)).map((r) => [r.source_id, r.id]));
  await s.as(teacher, 'select public.save_course_import_choices($1, $2, $3)', [id, [at.rx], JSON.stringify({ include: false })]);
  await s.as(teacher, 'select public.save_course_import_choices($1, $2, $3)', [id, [at.r25], JSON.stringify({ title: 'Loaf, renamed' })]);
  await rejects(s.as(teacher, 'select public.save_course_import_choices($1, $2, $3)', [id, [at.r25], JSON.stringify({ target: 'hand_in' })]), '22023');
  const out = await run(id);

  const made = await s.owner(`select id, rubric ->> 'name' as name, shared from public.rubrics where course_id = $1 order by 2`, [course]);
  assert.deepEqual(made.map((r) => [r.name, r.shared]), [['Crust', 'none'], ['Loaf, renamed', 'none'], ['Talk', 'none']]);
  assert.equal(out.r25.result_kind, 'rubric');
  assert.equal(out.r25.result_id, made[1].id);
  assert.deepEqual(out.r25.content, {});

  assert.deepEqual(await onWork(out.same.result_id), { points: 25, name: 'Loaf, renamed', rubric_id: made[1].id, sets_score: true, show_total: true, seen: 1 });
  assert.deepEqual(codes(out.same), ['rubric-sets-score']);
  const differs = await onWork(out.differs.result_id);
  assert.deepEqual([differs.points, differs.name, differs.sets_score], [8, 'Crust', false]);
  assert.deepEqual(out.differs.notes, [{ code: 'rubric-points-differ', count: 10, total: 8 }]);
  const feedback = await onWork(out.feedback.result_id);
  assert.deepEqual([feedback.points, feedback.sets_score, feedback.show_total], [25, false, false]);
  // No points in Canvas: the rubric's, and nothing left to say about points.
  const none = await onWork(out.none.result_id);
  assert.deepEqual([none.points, none.sets_score], [10, true]);
  assert.deepEqual(codes(out.none), ['rubric-sets-score']);
  assert.equal((await onWork(out.levels.result_id)).sets_score, false);
  assert.deepEqual(codes(out.levels), ['rubric-for-feedback']);
  // A rubric left out goes nowhere, and a resource can't have one.
  assert.equal((await onWork(out.unticked.result_id)).name, null);
  assert.deepEqual(codes(out.unticked), []);
  assert.deepEqual(codes(out.read), ['needs-hand-in', 'rubric-for-you']);
  assert.equal((await onWork(out.plain.result_id)).name, null);

  // Again: nothing twice, and the teacher's own changes stay.
  await s.as(teacher, 'select public.save_hand_in($1, $2)', [out.same.result_id, JSON.stringify({ rubric_use: null })]);
  const again = await run(await staged(course, list.filter((i) => i.source_id !== 'rx')));
  assert.equal(again.r25.status, 'skipped');
  assert.equal(again.r25.result_id, made[1].id);
  assert.ok(codes(again.r25).includes('rubric-already-here'));
  assert.equal((await onWork(out.same.result_id)).name, null);
  assert.equal((await s.owner('select count(*)::int as n from public.rubrics where course_id = $1', [course]))[0].n, 3);

  // The very same rubric from another Canvas course isn't a second one; a deleted one comes back.
  await s.as(teacher, 'select public.delete_rubric($1)', [made[0].id]);
  const third = await run(await staged(course, [rubric('elsewhere', 'Talk', 2, { scoring: 'feedback' }), rubric('r10', 'Crust', 10)]));
  assert.equal(third.elsewhere.result_id, made[2].id);
  assert.equal(third.r10.status, 'imported');
});

test('a full list of rubrics says so, and the rest still comes', async () => {
  const course = await newCourse();
  await s.owner(
    `insert into public.rubrics (teacher_id, course_id, rubric)
     select $1, $2, private.valid_rubric(jsonb_build_object('name', 'R' || n, 'rows', '[{"title": "A", "kind": "points", "points": 1}]'::jsonb)) from generate_series(1, 200) n`, [teacher, course]);
  const out = await run(await staged(course, [rubric('r1', 'One more', 5), work('w1', 5, { id: 'r1', grading: true })]));
  assert.equal(out.r1.status, 'failed');
  assert.deepEqual(codes(out.r1), ['rubric-list-full']);
  assert.equal(out.w1.status, 'imported');
  assert.deepEqual(codes(out.w1), []);
});

test('announcements become drafts for the open periods, newest first, and students see nothing', async () => {
  const course = await newCourse();
  const classes = await s.owner('select id, section from public.classes where course_id = $1 order by section', [course]);
  const code = (await s.owner('select code from public.class_join_codes where class_id = $1', [classes[0].id]))[0].code;
  const ana = await enrollStudent(s, code, 'ana');
  const list = [news('n1'), news('n2'), news('n3', { include: false })];
  const out = await run(await staged(course, list), { notes: [{ code: 'canvas-links-removed', count: 1 }] });
  assert.deepEqual([out.n1.result_kind, out.n1.status, out.n3.status], ['news', 'imported', 'skipped']);
  assert.deepEqual(codes(out.n1), ['canvas-links-removed']);
  const posts = await drafts();
  assert.deepEqual(posts.map((p) => [p.title, p.body_html, p.appears_at, p.shows_for]), [['News n1', '<p>Hi</p>', null, '7'], ['News n2', '<p>Hi</p>', null, '7']]);
  const listed = (await s.as(teacher, 'select public.teacher_class_posts() as x'))[0].x.posts;
  assert.deepEqual(listed.map((p) => [p.title, p.showing, p.periods.length]), [['News n1', false, 2], ['News n2', false, 2]]);
  assert.deepEqual((await s.as(ana, 'select public.my_class_news() as x'))[0].x, []);

  // Changed by the teacher, then imported again: left alone. Deleted: it comes back.
  await s.as(teacher, 'select public.save_class_post($1, $2, $3, $4, $5, null, $6)', [posts[0].id, 'Mine now', '<p>x</p>', [classes[0].id], 'draft', '7']);
  await s.as(teacher, 'select public.delete_class_post($1)', [posts[1].id]);
  const again = await run(await staged(course, list));
  assert.deepEqual([again.n1.status, codes(again.n1)], ['skipped', ['news-already-here']]);
  assert.equal(again.n2.status, 'imported');
  assert.deepEqual((await drafts()).map((p) => p.title).sort(), ['Mine now', 'News n2']);
});

test('no open period, words that are too long, and too many drafts are all said', async () => {
  const course = await newCourse();
  await s.owner('delete from public.class_join_codes where class_id in (select id from public.classes where course_id = $1)', [course]);
  await s.owner('delete from public.classes where course_id = $1', [course]);
  const out = await run(await staged(course, [news('p1')]), { html: `<p>${'x'.repeat(500_001)}</p>` });
  assert.deepEqual(codes(out.p1), ['page-text-failed', 'news-no-period']);
  const mine = (await s.as(teacher, 'select public.teacher_class_posts() as x'))[0].x.posts.find((p) => p.id === out.p1.result_id);
  assert.deepEqual([mine.periods, mine.body_html], [[], '']);

  // 200 drafts is the most; posts already showing stay on the list whatever the drafts do.
  const open = await newCourse();
  const [{ id: period }] = await s.owner('select id from public.classes where course_id = $1 limit 1', [open]);
  await s.as(teacher, `select public.save_class_post(null, 'Showing', '<p>x</p>', array[$1]::uuid[], 'now', null, '7')`, [period]);
  await s.owner(`insert into public.class_posts (teacher_id, title) select $1, 'Draft ' || n from generate_series(1, 200) n`, [teacher]);
  const full = await run(await staged(open, [news('f1')]));
  assert.deepEqual([full.f1.status, codes(full.f1)], ['failed', ['news-full']]);
  const listed = (await s.as(teacher, 'select public.teacher_class_posts() as x'))[0].x.posts;
  assert.ok(listed.some((p) => p.title === 'Showing'));
  assert.equal(listed.filter((p) => p.appears_at === null).length, 200);
});

test("only the teacher's own import, and only its own kind of item", async () => {
  const course = await newCourse();
  const id = await staged(course, [rubric('r1', 'One', 5), news('n1')]);
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  const [r, n] = await rows(id);
  for (const uid of [other, student]) {
    await rejects(s.as(uid, 'select public.import_course_rubric($1, $2, $3)', [id, token, r.id]), '42501');
    await rejects(makeNews(id, token, n.id, '<p>x</p>', [], uid), '42501');
  }
  await rejects(s.as(teacher, 'select public.import_course_rubric($1, $2, $3)', [id, token, n.id]), '42501');
  await rejects(makeNews(id, token, r.id), '42501');
  await rejects(makeNews(id, token, n.id, '<p>x</p>', [{ code: 'x', html: 'no' }]), '22023');
});
