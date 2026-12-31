// The Canvas import's grade setup (docs/canvas-grade-setup-design.md):
// categories and weights, points, the late policy, due dates, and Canvas
// assignments as hand-ins. A class's own setup is never changed unless the
// teacher asks, nothing is assigned, and a second import changes nothing.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { asClassMaker, createAdmin, createTeacher, createUser } from './lib/fixtures.mjs';

let s;
let teacher;
let other;
let student;
before(async () => {
  s = await Session.open('canvas-grade-setup');
  const admin = await createAdmin(s);
  teacher = await createTeacher(s, admin);
  other = await createTeacher(s, admin);
  student = await createUser(s, 'student');
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const newCourse = async () => (await asClassMaker(s, teacher, `select public.create_course('Kitchen', 'chemistry', '2026-27', array['Period 1']) as id`))[0].id;
const base = { target: null, questions: 0, notes: [], skipped: [], include: true, unit_source_id: null };
const grade = (group, points, extra = {}) => ({ group, points, dueAt: null, type: 'points', counts: true, handsIn: null, ...extra });
const question = (id, points = null) => ({ sourceId: id, points, prompt: `Question ${id}`, choices: ['Right', 'Wrong'], correct: 1, explanation: '', shuffle: true, warnings: [] });
const settings = { instructions: '', minutes: 30, attempts: 1, shuffle_questions: false, shuffle_choices: true, one_at_a_time: false, allow_back: true, calculator: null, attempt_counts: 'highest' };
const quiz = (id, target, g, extra = {}) => ({
  ...base, kind: 'quiz', source_id: id, title: `Quiz ${id}`, target, questions: 1,
  content: { blocks: [{ kind: 'question', question: question(`${id}-1`, 4) }], settings }, grade: g, ...extra,
});
const work = (id, target, g, extra = {}) => ({
  ...base, kind: 'page', source_id: id, title: `Work ${id}`, target, content: { role: 'assignment', html: `<p>Do ${id}</p>`, files: [] }, grade: g, ...extra,
});

const items = () => [
  quiz('q1', 'assessment', grade('g-tests', 4, { dueAt: '2025-10-31T06:59:00.000Z' })),
  quiz('q2', 'practice', grade('g-home', 25)),
  quiz('q3', 'assessment', grade('g-tests', 9)),
  work('a1', 'hand_in', grade('g-home', 12.5, { handsIn: 'online', dueAt: '2025-11-05T07:59:00.000Z' }), { published: true }),
  work('a2', 'hand_in', grade('g-home', 0, { handsIn: 'online' })),
  work('a3', 'hand_in', grade('g-zero', 5, { handsIn: 'paper' })),
  work('a4', 'hand_in', grade('g-home', 5, { handsIn: 'online', counts: false })),
  work('a5', 'resource', grade('g-home', 8)),
  { ...base, kind: 'page', source_id: 'p1', title: 'A page', content: { role: 'page', html: '<p>Read</p>', files: [], slug: 'p1' } },
];
const cat = (id, name, weight, extra = {}) => ({ source_id: id, canvas: name, name, weight, drop: 0, include: true, existing_id: null, ...extra });
const LATE = { missing_on: true, missing_percent: 0, late_on: true, late_percent: 10, late_interval: 'day', lowest_percent: 50 };
const setup = (extra = {}) => ({
  weighted: true, late: LATE, use_late: true, use_points: true, use_due: true,
  categories: [cat('g-tests', 'Tests', 60), cat('g-home', 'Homework', 40, { drop: 2 }), cat('g-zero', 'Ungraded', 0, { include: false })], ...extra,
});

const claim = async (id) => (await s.as(teacher, 'select public.claim_course_import($1) as c', [id]))[0].c;
async function staged(course, { list = items(), grades = setup(), shift = 364 } = {}) {
  const id = (await s.as(teacher, 'select public.start_course_import($1, $2) as id', [course, 'x.imscc']))[0].id;
  await s.as(teacher, 'select public.course_import_uploaded($1)', [id]);
  const { token } = await claim(id);
  await s.as(teacher, 'select public.stage_course_import($1, $2, $3, true, true, $4)', [
    id, token, JSON.stringify(list), JSON.stringify({ id: '77', title: 'Kitchen', contents: {}, date_shift_days: shift, grade_setup: grades }),
  ]);
  return id;
}
const rows = (id) => s.as(teacher, 'select * from public.course_import_items where import_id = $1 order by position', [id]);
const setupOf = async (id) => (await s.as(teacher, 'select grade_setup from public.course_imports where id = $1', [id]))[0].grade_setup;
const save = (id, set, uid = teacher) => s.as(uid, 'select public.save_course_import_grades($1, $2)', [id, JSON.stringify(set)]);
const choose = (id, item, set) => s.as(teacher, 'select public.save_course_import_choices($1, $2, $3)', [id, [item], JSON.stringify(set)]);
async function run(id, html = null) {
  await s.as(teacher, 'select public.begin_course_import($1)', [id]);
  const { token } = await claim(id);
  for (const r of (await rows(id)).filter((x) => x.status === 'waiting')) {
    await s.as(teacher, `select public.${r.kind === 'page' ? 'import_course_page' : 'import_course_item'}($1, $2, $3)`, [id, token, r.id]);
  }
  for (const r of await rows(id)) {
    if (r.kind === 'page' && r.status === 'imported' && r.content.html !== undefined) {
      await s.as(teacher, 'select public.fill_course_page($1, $2, $3, $4, $5, $6)', [id, token, r.id, html ?? r.content.html, 'x', '[]']);
    }
  }
  await s.as(teacher, 'select public.finish_course_import($1, $2)', [id, token]);
  return Object.fromEntries((await rows(id)).map((r) => [r.source_id, r]));
}
const codes = (item) => item.notes.map((n) => n.code);
const categories = (course) =>
  s.owner('select name, weight::float as weight, position, drop_lowest from public.gradebook_categories where course_id = $1 order by position', [course]);
/** source id -> [category, points, due] for what the import made. */
const placed = async (course) =>
  Object.fromEntries(
    (
      await s.owner(
        `select l.source_id, g.name, private.item_points(a.id)::float as points, l.due_at from public.canvas_links l
           join public.activities a on a.course_id = l.course_id and l.target_id in (a.review_id, a.assessment_id, a.hand_in_id, a.resource_id)
           left join public.gradebook_categories g on g.id = a.category_id
          where l.course_id = $1 and l.kind in ('practice', 'assessment', 'hand_in', 'resource')`,
        [course],
      )
    ).map((r) => [r.source_id, [r.name, r.points, r.due_at && new Date(r.due_at).toISOString()]]),
  );

test('a new class gets the categories, weights, drops and late policy; items get their category, points and Canvas due date; nothing is assigned', async () => {
  const course = await newCourse();
  const id = await staged(course);
  const made = await run(id);
  assert.deepEqual(await categories(course), [
    { name: 'Tests', weight: 60, position: 1, drop_lowest: 0 },
    { name: 'Homework', weight: 40, position: 2, drop_lowest: 2 },
  ]);
  const at = await placed(course);
  // Moved 52 weeks; 11:59 PM stays 11:59 PM where the teacher is, across the clock change too.
  assert.deepEqual(at.q1, ['Tests', 4, '2026-10-30T06:59:00.000Z']);
  assert.deepEqual(at.q2, ['Homework', 25, null]);
  assert.deepEqual(at.a1, ['Homework', 12.5, '2026-11-04T07:59:00.000Z']);
  // No points in Canvas: the usual 10, and a note. A group left out, or not counted: no category.
  assert.deepEqual(at.a2, ['Homework', 10, null]);
  assert.ok(codes(made.a2).includes('no-points'));
  assert.deepEqual(at.a3, [null, 5, null]);
  assert.equal(at.a4[0], null);
  assert.deepEqual(made.q3.notes.find((n) => n.code === 'points-differ'), { code: 'points-differ', count: 4, total: 9 });
  assert.ok(!codes(made.q1).includes('points-differ'));

  assert.equal(made.a1.result_kind, 'hand_in');
  const [h] = await s.owner('select title, instructions_html from public.hand_ins where id = $1', [made.a1.result_id]);
  assert.deepEqual(h, { title: 'Work a1', instructions_html: '<p>Do a1</p>' });
  assert.equal(made.a5.result_kind, 'resource');
  assert.ok(codes(made.a5).includes('score-left-out'));

  const [lp] = await s.owner('select missing_on, late_percent::float as late, lowest_percent::float as low, applied_at, pending from public.course_late_policy where course_id = $1', [course]);
  assert.ok(lp.applied_at && lp.pending === null && lp.missing_on && lp.late === 10 && lp.low === 50);
  assert.deepEqual((await setupOf(id)).made, { new: 2, joined: 0, items: 5, due: 2, late: true });
  for (const table of ['assignments', 'assessment_assignments', 'hand_in_assignments']) {
    const [n] = await s.owner(`select count(*)::int as n from public.${table} x join public.classes c on c.id = x.class_id where c.course_id = $1`, [course]);
    assert.equal(n.n, 0, table);
  }

  // Again: nothing is copied, and what the teacher changed stays.
  await s.as(teacher, 'select public.save_hand_in($1, $2)', [made.a1.result_id, '{"points": 99}']);
  const again = await run(await staged(course));
  assert.ok(codes(again.a1).includes('page-already-here'));
  assert.equal(again.a1.status, 'skipped');
  assert.deepEqual((await placed(course)).a1[1], 99);
  assert.equal((await categories(course)).length, 2);
});

test('a class with its own setup keeps it: same names join, new ones start at 0%, its late policy stays', async () => {
  const course = await newCourse();
  await s.as(teacher, 'select public.save_gradebook_categories($1, false, $2)', [course, JSON.stringify([{ id: null, name: 'homework', weight: 100 }])]);
  await s.as(teacher, 'select public.save_late_policy_draft($1, $2)', [course, JSON.stringify({ ...LATE, late_percent: 25 })]);
  await s.as(teacher, 'select public.apply_late_policy($1)', [course]);
  const id = await staged(course);
  const fitted = await setupOf(id);
  assert.equal(fitted.use_late, false);
  assert.deepEqual(fitted.categories.map((c) => [c.name, c.weight, c.existing_id !== null]), [['Tests', 0, false], ['Homework', 0, true], ['Ungraded', 0, false]]);
  await run(id);
  assert.deepEqual((await categories(course)).map((c) => [c.name, c.weight, c.drop_lowest]), [['homework', 100, 0], ['Tests', 0, 0]]);
  const [c] = await s.owner('select weighted_categories as w from public.courses where id = $1', [course]);
  assert.equal(c.w, false);
  const [lp] = await s.owner('select late_percent::float as late from public.course_late_policy where course_id = $1', [course]);
  assert.equal(lp.late, 25);
  assert.equal((await placed(course)).a1[0], 'homework');
});

test('a group worth 0% comes over as a 0% category, except into a class whose own categories aren’t weighted', async () => {
  const zero = { grades: setup({ categories: [cat('g-tests', 'Tests', 60), cat('g-home', 'Homework', 40), cat('g-zero', 'Ungraded', 0)] }) };
  const fresh = await newCourse();
  await run(await staged(fresh, zero));
  assert.deepEqual((await categories(fresh)).map((c) => [c.name, c.weight]), [['Tests', 60], ['Homework', 40], ['Ungraded', 0]]);
  assert.equal((await placed(fresh)).a3[0], 'Ungraded');

  const included = async (weighted, name) => {
    const course = await newCourse();
    await s.as(teacher, 'select public.save_gradebook_categories($1, $2, $3)', [course, weighted, JSON.stringify([{ id: null, name, weight: 100 }])]);
    return (await setupOf(await staged(course, zero))).categories.map((c) => c.include);
  };
  assert.deepEqual(await included(true, 'Mine'), [true, true, true]);
  assert.deepEqual(await included(false, 'Mine'), [true, true, false]);
  assert.deepEqual(await included(false, 'ungraded'), [true, true, true]);
});

test('the review’s choices are what happens: names, weights, one category for two groups, no points, no dates, no late policy', async () => {
  const course = await newCourse();
  const id = await staged(course, { grades: setup({ weighted: false }) });
  await save(id, {
    use_late: false, use_points: false, use_due: false,
    categories: [
      { source_id: 'g-tests', include: true, name: 'Everything', weight: 0, existing_id: null },
      { source_id: 'g-home', include: true, name: ' everything ', weight: 0, existing_id: null },
    ],
  });
  const a1 = (await rows(id)).find((r) => r.source_id === 'a1');
  await choose(id, a1.id, { target: 'resource' });
  const made = await run(id);
  assert.deepEqual((await categories(course)).map((c) => c.name), ['Everything']);
  const at = await placed(course);
  assert.deepEqual([at.q1[0], at.q2], ['Everything', ['Everything', 10, null]]);
  assert.equal(at.q1[2], null);
  assert.equal(made.a1.result_kind, 'resource');
  assert.ok(codes(made.a1).includes('needs-hand-in'));
  assert.equal((await s.owner('select 1 from public.course_late_policy where course_id = $1 and applied_at is not null', [course])).length, 0);
  assert.equal((await s.owner('select weighted_categories as w from public.courses where id = $1', [course]))[0].w, false);
  // Imported again as a hand-in: it's made, and the report says the resource is still there.
  const again = await run(await staged(course));
  assert.equal(again.a1.result_kind, 'hand_in');
  assert.ok(codes(again.a1).includes('also-a-resource'));
});

test('odd setups never stop an import: none at all, too many categories, a reserved name, instructions that are too long', async () => {
  const none = await newCourse();
  const first = await staged(none, { grades: null });
  await rejects(save(first, { use_due: false }), '55000');
  await run(first);
  assert.deepEqual(await categories(none), []);

  const many = await newCourse();
  const list = [cat('g-tests', 'Not graded', 1), ...Array.from({ length: 25 }, (_, i) => cat(`x${i}`, `Extra ${i}`, 1))];
  const made = await run(await staged(many, { grades: setup({ categories: list, late: null, use_late: true }) }), `<p>${'long '.repeat(5000)}</p>`);
  assert.equal((await categories(many)).length, 20);
  assert.equal((await placed(many)).q1[0], null);
  assert.ok(codes(made.a1).includes('instructions-too-long'));
  assert.equal((await s.owner('select 1 from public.course_late_policy where course_id = $1 and applied_at is not null', [many])).length, 0);
});

test('only the import’s own teacher chooses, with choices that make sense', async () => {
  const course = await newCourse();
  const id = await staged(course);
  const one = (extra) => ({ categories: [{ source_id: 'g-tests', include: true, name: 'Tests', weight: 10, existing_id: null, ...extra }] });
  await rejects(save(id, { use_due: false }, other), '42501');
  await rejects(save(id, { use_due: false }, student), '42501');
  await rejects(save(id, { use_due: 'no' }), '22023');
  await rejects(save(id, { late: { late_percent: 1 } }), '22023');
  for (const bad of [{ source_id: 'nope' }, { name: ' ' }, { name: 'x'.repeat(61) }, { weight: 101 }, { weight: 1.234 }, { weight: '5' }, { include: 1 }, { drop: 3 }]) {
    await rejects(save(id, one(bad)), '22023');
  }
  // Another class's category.
  const mine = await newCourse();
  const [{ list }] = await s.as(teacher, 'select public.save_gradebook_categories($1, true, $2) as list', [mine, JSON.stringify([{ id: null, name: 'Other', weight: 5 }])]);
  await rejects(save(id, one({ existing_id: list[0].id })), '42501');
  const all = await rows(id);
  const by = (key) => all.find((r) => r.source_id === key).id;
  await rejects(choose(id, by('p1'), { target: 'hand_in' }), '22023');
  await rejects(choose(id, by('a1'), { target: 'practice' }), '22023');
  await rejects(choose(id, by('q1'), { target: 'hand_in' }), '22023');
  // Students never see Canvas's due dates.
  assert.equal((await s.as(student, 'select * from public.canvas_links')).length, 0);
});

test('an assignment keeps the file types Canvas took, and on paper stays on paper; one without any starts with the class default', async () => {
  const course = await newCourse();
  await s.as(teacher, `select public.save_hand_in_file_types($1, '["pdf"]')`, [course]);
  const id = await staged(course, {
    list: [
      work('f1', 'hand_in', grade('g-home', 5, { handsIn: 'online', fileTypes: ['pdf', 'word'] })),
      work('f2', 'hand_in', grade('g-home', 5, { handsIn: 'paper' })),
    ],
  });
  const made = await run(id);
  assert.deepEqual([made.f1.status, made.f2.status], ['imported', 'imported']);
  const got = await s.owner(
    `select l.source_id, h.file_types, h.submit_by from public.canvas_links l join public.hand_ins h on h.id = l.target_id where l.course_id = $1 and l.kind = 'hand_in' order by 1`,
    [course],
  );
  assert.deepEqual(got.map((r) => [r.source_id, r.file_types, r.submit_by]), [['f1', ['pdf', 'word'], 'online'], ['f2', ['pdf'], 'paper']]);
});
