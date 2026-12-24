// Copying a past class into a new one (docs/school-years-design.md, step 4;
// migration 20271017120000): what comes, hidden and on moved dates; what
// never does; only between the teacher's own classes; and undoing it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createObjective, createPublishedReview, createTeacher, enrollStudent } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('copy-class');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
const DAY = 86_400_000;
const LAB = 'titration';

/** Last year's class, with one of everything in Unit 1 and a practice in Unit 2; and this year's, empty. */
async function setup(due1 = -30) {
  const t = await createTeacher(s, admin);
  const old = await createCourse(s, t, 'Honors Chemistry', ['Period 1', 'Period 3'], '2025-26');
  const now = await createCourse(s, t, 'Honors Chemistry', ['Period 2', 'Period 3'], '2026-27');
  const c = old.courseId;
  await s.as(t, `select public.save_gradebook_categories($1, true, '[{"name":"Work","weight":40},{"name":"Tests","weight":60}]'::jsonb) as r`, [c]);
  const [work, tests] = await s.owner('select id from public.gradebook_categories where course_id = $1 order by position', [c]);
  const u1 = (await one(t, "select public.create_unit($1, 'Unit 1') as id", [c])).id;
  const u2 = (await one(t, "select public.create_unit($1, 'Unit 2') as id", [c])).id;
  const skill = await createObjective(s, t, 12, 'Isotopes', c);
  await s.owner('update public.learning_objectives set unit_id = $2 where id = $1', [skill.objectiveId, u1]);
  for (const make of [
    () => one(t, `select public.create_blanks_question($1, 'It is [blank 1].', '[{"kind":"typed","answers":["neon"]}]'::jsonb, null) as q`, [skill.objectiveId]),
    () => one(t, `select public.create_choices_question($1, 'Pick all', array['a','b','c'], array[1,3], 'Odd') as q`, [skill.objectiveId]),
    () => one(t, `select public.create_number_question($1, 'How many?', '{"answers":[{"kind":"exact","written":"4"}]}'::jsonb, null) as q`, [skill.objectiveId]),
  ]) await make();
  const place = (column, id, unit) => s.owner(`update public.activities set unit_id = $2, position = 100 + (select count(*) from public.activities where unit_id = $2) where ${column} = $1`, [id, unit]);
  const review = await createPublishedReview(s, t, [skill.objectiveId], 'Isotopes practice', c);
  await place('review_id', review, u1);
  const review2 = await createPublishedReview(s, t, [skill.objectiveId], 'Again', c);
  await place('review_id', review2, u2);
  const quiz = (await one(t, "select public.create_test($1, $2, 'Unit 1 test', 'test') as id", [c, u1])).id;
  const own = (await one(t, "select public.create_test_question($1, null, 'Only here', array['R','W'], 1, null, 5) as q", [quiz])).q;
  const hand = (await one(t, "select public.new_hand_in($1, $2, null, 'Lab report') as id", [c, u1])).id;
  await s.as(t, "select public.save_hand_in_results_release($1, 'manual')", [hand]);
  const page = (await one(t, "select public.new_resource($1, $2, null, 'Notes') as id", [c, u1])).id;
  await s.as(t, 'select public.set_resource_visible($1, true)', [page]);
  const loose = (await one(t, "select public.new_resource($1, null, null, 'Lab rules') as id", [c])).id;
  await s.as(t, 'select public.set_resource_visible($1, true)', [loose]);
  await s.as(t, "select public.new_unit_link($1, $2, null, 'Ptable', 'https://ptable.com')", [c, u1]);
  const video = (await one(t, "select public.new_video($1, $2, null, 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'Isotopes video', null, 100, null, null) as id", [c, u1])).id;
  await s.as(t, 'select public.add_video_question($1, $2, $3, $4::jsonb)', [video, 'choice', 10, JSON.stringify({ prompt: 'Q', choices: ['A', 'B'], correct_index: 1, objective_id: skill.objectiveId })]);
  await s.owner(`update public.video_questions set objective_id = $2 where video_id = $1`, [video, skill.objectiveId]);
  await s.as(t, "select public.add_lab_activity($1, $2, $3)", [c, u1, LAB]);
  await s.owner(`update public.activities set category_id = case when assessment_id is null then $2::uuid else $3::uuid end, points = 25 where course_id = $1 and kind in ('practice','test','video','handin','lab')`, [c, work.id, tests.id]);
  await s.as(t, "select public.save_class_post(null, 'Welcome', '<p>Hi</p>', $1, 'now', null, '7')", [[old.periods[0].id]]);
  await s.as(t, "select public.save_syllabus($1, '<p>Rules</p>', 'Rules')", [c]);
  await s.owner(`update public.courses set grade_view = 'points', show_questions_after_close = true where id = $1`, [c]);
  // Given in both periods, 30 days ago in Period 1 and 20 in Period 3.
  for (const [i, p] of old.periods.entries()) {
    const due = at(i === 0 ? due1 : due1 + 10);
    await s.owner(`with a as (insert into public.assignments (teacher_id, review_id, class_id, mode, opens_at, original_due_at, due_at, questions_per_attempt)
        values ($1, $2, $3, 'graded', $4, $5, $5, 10) returning id)
      insert into public.assignment_objectives (assignment_id, objective_id, teacher_id, position) select id, $6, $1, 1 from a`,
    [t, review, p.id, at(due1 - 30), due, skill.objectiveId]);
  }
  return { t, old, now, u1, u2, skill, review, quiz, own, hand, video, page, loose, work, tests };
}
const copy = async (x, units = null, dates = true) => (await one(x.t, 'select public.copy_class($1, $2, $3::uuid[], $4) as r', [x.old.courseId, x.now.courseId, units, dates])).r;
const list = (courseId) => s.owner(`select coalesce(u.title, '') as unit, a.kind, a.points::float8 as points, g.name as category
    from public.activities a left join public.units u on u.id = a.unit_id left join public.gradebook_categories g on g.id = a.category_id
   where a.course_id = $1 order by u.position nulls last, a.position`, [courseId]);

test('the whole class comes: units hidden, everything in them, its questions, rubrics and settings', async () => {
  const x = await setup();
  const r = await copy(x);
  assert.deepEqual([r.units, r.items, r.news], [2, 9, 1]);
  assert.deepEqual(await list(x.now.courseId), await list(x.old.courseId));
  const units = await s.owner('select title, hidden from public.units where course_id = $1 order by position', [x.now.courseId]);
  assert.deepEqual(units, [{ title: 'Unit 1', hidden: true }, { title: 'Unit 2', hidden: true }]);
  const course = (await s.owner('select grade_view, show_questions_after_close, school_year, closed_at from public.courses where id = $1', [x.now.courseId]))[0];
  assert.deepEqual(course, { grade_view: 'points', show_questions_after_close: true, school_year: '2026-27', closed_at: null });
  const cats = await s.owner('select name, weight::float8 as weight from public.gradebook_categories where course_id = $1 order by position', [x.now.courseId]);
  assert.deepEqual(cats, [{ name: 'Work', weight: 40 }, { name: 'Tests', weight: 60 }]);
  // The skill once, though two practices and a video use it, with every question and its key.
  const skills = await s.owner(`select lo.id, lo.unit_id is not null as placed, (select count(*)::int from public.questions q where q.objective_id = lo.id and q.status = 'active') as n
    from public.learning_objectives lo where lo.course_id = $1 and lo.kind = 'skill'`, [x.now.courseId]);
  assert.equal(skills.length, 1);
  assert.equal(skills[0].placed, true);
  const [{ n }] = await s.owner(`select count(*)::int as n from public.questions where objective_id = $1 and status = 'active'`, [x.skill.objectiveId]);
  assert.equal(skills[0].n, n);
  const vq = await s.owner(`select q.objective_id from public.video_questions q join public.activities a on a.video_id = q.video_id where a.course_id = $1`, [x.now.courseId]);
  assert.deepEqual(vq, [{ objective_id: skills[0].id }]);
  // The test has its own question, a copy, still saved for it.
  const items = await s.owner(`select i.question_id, i.points::float8 as points, h.released_at, h.assessment_id is not null as held from public.assessment_items i
     join public.activities a on a.assessment_id = i.assessment_id left join public.assessment_question_holds h on h.question_id = i.question_id where a.course_id = $1`, [x.now.courseId]);
  assert.equal(items.length, 1);
  assert.notEqual(items[0].question_id, x.own);
  assert.deepEqual([items[0].points, items[0].released_at], [5, null]);
  const hand = await s.owner(`select h.results_release from public.hand_ins h join public.activities a on a.hand_in_id = h.id where a.course_id = $1`, [x.now.courseId]);
  assert.equal(hand[0].results_release, 'manual');
  // What isn't in a unit would show at once, so it starts hidden. News is a draft; the syllabus isn't shown yet.
  const pages = await s.owner(`select r.title, r.visible from public.resources r join public.activities a on a.resource_id = r.id where a.course_id = $1 order by r.title`, [x.now.courseId]);
  assert.deepEqual(pages, [{ title: 'Lab rules', visible: false }, { title: 'Notes', visible: true }]);
  const posts = await s.owner(`select p.title, p.appears_at, count(*)::int as periods from public.class_posts p join public.class_post_periods pp on pp.post_id = p.id
     join public.classes c on c.id = pp.class_id where c.course_id = $1 group by p.id`, [x.now.courseId]);
  assert.deepEqual(posts, [{ title: 'Welcome', appears_at: null, periods: 2 }]);
  assert.deepEqual(await s.owner('select visible, body_text from public.course_syllabi where course_id = $1', [x.now.courseId]), [{ visible: false, body_text: 'Rules' }]);
  // A student in the new class sees none of it yet.
  const student = await enrollStudent(s, x.now.periods[0].code);
  assert.deepEqual(await s.as(student, 'select id from public.units'), []);
  assert.deepEqual((await s.as(student, 'select kind from public.activities')).map((a) => a.kind), ['resource']);
  assert.deepEqual(await s.as(student, 'select id from public.resources'), []);
});

test('dates move by whole weeks to the period with the same name, or the first; one already past is left off', async () => {
  const x = await setup();
  const r = await copy(x);
  assert.deepEqual([r.dated, r.undated], [1, 5]);
  const rows = await s.owner(`select c.section, a.due_at, a.opens_at from public.assignments a join public.classes c on c.id = a.class_id where c.course_id = $1 order by c.section`, [x.now.courseId]);
  const from = await s.owner(`select c.section, a.due_at from public.assignments a join public.classes c on c.id = a.class_id where c.course_id = $1 order by c.section`, [x.old.courseId]);
  assert.deepEqual(rows.map((a) => a.section), ['Period 2', 'Period 3']);
  const moved = rows.map((a, i) => Math.round((a.due_at - from[i].due_at) / DAY));
  assert.deepEqual(moved, [364, 364]);
  // Without dates, nothing is given.
  const y = await setup();
  await copy(y, null, false);
  assert.deepEqual(await s.owner('select a.id from public.assignments a join public.classes c on c.id = a.class_id where c.course_id = $1', [y.now.courseId]), []);
});

test('work due so long ago that it would be past on the first day comes without its date', async () => {
  const x = await setup(-400);
  const r = await copy(x);
  assert.deepEqual([r.dated, r.undated], [0, 6]);
  assert.deepEqual(await s.owner('select a.id from public.assignments a join public.classes c on c.id = a.class_id where c.course_id = $1', [x.now.courseId]), []);
});

test('only some units: they come with the skills they need, and add to what is there; settings stay', async () => {
  const x = await setup();
  await s.as(x.t, "select public.create_unit($1, 'Mine')", [x.now.courseId]);
  await s.as(x.t, `select public.save_gradebook_categories($1, true, '[{"name":"work","weight":100}]'::jsonb)`, [x.now.courseId]);
  const r = await copy(x, [x.u2]);
  assert.deepEqual([r.units, r.items, r.news], [1, 1, 0]);
  assert.deepEqual((await s.owner('select title from public.units where course_id = $1 order by position', [x.now.courseId])).map((u) => u.title), ['Mine', 'Unit 2']);
  assert.deepEqual(await list(x.now.courseId), [{ unit: 'Unit 2', kind: 'practice', points: 25, category: 'work' }]);
  // Its skill lives in Unit 1, which didn't come: the practice still has it.
  const [review] = await s.owner(`select r.status, count(ro.*)::int as skills from public.activities a join public.reviews r on r.id = a.review_id join public.review_objectives ro on ro.review_id = r.id where a.course_id = $1 group by r.id`, [x.now.courseId]);
  assert.deepEqual(review, { status: 'published', skills: 1 });
  assert.equal((await s.owner('select grade_view from public.courses where id = $1', [x.now.courseId]))[0].grade_view, 'mixed');
  await rejects(copy(x, []), '22023');
  await rejects(copy(x, [x.t]), '22023');
});

test("only between the teacher's own classes, and not into a closed one", async () => {
  const x = await setup();
  const y = await setup();
  await rejects(one(x.t, 'select public.copy_class($1, $2)', [y.old.courseId, x.now.courseId]), '42501');
  await rejects(one(x.t, 'select public.copy_class($1, $2)', [x.old.courseId, y.now.courseId]), '42501');
  await rejects(one(x.t, 'select public.copy_class($1, $1)', [x.old.courseId]), '22023');
  await rejects(one(admin, 'select public.copy_class($1, $2)', [x.old.courseId, x.now.courseId]), '42501');
  await rejects(one(x.t, 'select public.class_copy_choices($1)', [y.now.courseId]), '42501');
  const { r } = await one(x.t, 'select public.class_copy_choices($1) as r', [x.now.courseId]);
  assert.deepEqual(r.classes.map((c) => [c.name, c.school_year, c.items, c.units.length]), [['Honors Chemistry', '2025-26', 9, 2]]);
  assert.equal(r.last, null);
  const { copy_id: id } = await copy(x);
  assert.equal((await one(x.t, 'select public.class_copy_choices($1) as r', [x.now.courseId])).r.last.id, id);
  assert.deepEqual(await s.as(y.t, 'select id from public.class_copies'), []);
  await rejects(one(y.t, 'select public.undo_class_copy($1)', [id]), '42501');
  // Pressed twice, it's one copy.
  assert.equal((await copy(x)).copy_id, id);
});

test('a class handed to another teacher: the new one copies it into their own, and everything in the copy is theirs', async () => {
  const x = await setup();
  const next = await createTeacher(s, admin);
  const mine = await createCourse(s, next, 'Honors Chemistry', ['Period 2', 'Period 3'], '2026-27');
  const from = x.old.courseId;
  const into = (uid, a = from, b = mine.courseId) => one(uid, 'select public.copy_class($1, $2) as r', [a, b]);
  const staff = (role, periods) => one(x.t, 'select public.add_class_teacher($1, $2, $3, $4::uuid[], null, true) as id', [from, next, role, periods]);
  // A picture in a question, a passage, a file on a page, and work that was only for some students.
  const [pic] = await s.owner(`insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
    values ($1, gen_random_uuid(), $2::uuid, 'prompt', $2::uuid::text || '/' || gen_random_uuid() || '.webp', 10, 10, 'A flask', 10) returning id, path`, [x.skill.questionIds[0], x.t]);
  const file = (await one(x.t, "select public.register_content_file($1, 'lab.pdf', null, null) as id", ['ab'.repeat(32)]).catch(() => ({}))).id
    ?? (await s.owner(`insert into public.content_files (teacher_id, path, name, bytes, sha256, mime) values ($1::uuid, $1::uuid::text || '/' || repeat('ab', 32), 'lab.pdf', 10, repeat('ab', 32), 'application/pdf') returning id`, [x.t]))[0].id;
  const link = `<p><a data-file="${file}" href="#">Lab</a></p>`;
  await s.owner('update public.resources set body_html = $2 where id = $1', [x.page, link]);
  assert.equal((await s.owner('select 1 from public.content_file_uses where file_id = $1', [file])).length, 1, 'the file is on the page');

  await rejects(into(next), '42501');
  const helper = (await staff('helper', null)).id;
  await rejects(into(next), '42501');
  await s.as(x.t, 'select public.remove_class_teacher($1)', [helper]);
  const some = (await staff('co_teacher', [x.old.periods[0].id])).id;
  await rejects(into(next), '42501');
  await s.as(x.t, 'select public.remove_class_teacher($1)', [some]);
  await staff('co_teacher', null);
  await s.as(x.t, 'select public.hand_over_class($1, $2)', [from, next]);
  const choices = (await one(next, 'select public.class_copy_choices($1) as r', [mine.courseId])).r;
  assert.deepEqual(choices.classes.map((c) => c.id), [from]);
  // The first teacher helps with the class, but the new one's own class isn't theirs.
  await rejects(into(x.t), '42501');

  const { r } = await into(next);
  assert.deepEqual([r.units, r.items, r.news], [2, 9, 1]);
  assert.deepEqual(await list(mine.courseId), await list(from));
  // Nothing in it is the first teacher's.
  const owners = await s.owner(`select i.kind, i.target_id, t.teacher_id as teacher from public.class_copy_items i
     left join lateral (
       select x.teacher_id from public.units x where x.id = i.target_id union all select x.teacher_id from public.learning_objectives x where x.id = i.target_id
       union all select x.teacher_id from public.questions x where x.id = i.target_id union all select x.teacher_id from public.activities x where x.id = i.target_id
       union all select x.teacher_id from public.reviews x where x.id = i.target_id union all select x.teacher_id from public.assessments x where x.id = i.target_id
       union all select x.teacher_id from public.videos x where x.id = i.target_id union all select x.teacher_id from public.hand_ins x where x.id = i.target_id
       union all select x.teacher_id from public.resources x where x.id = i.target_id union all select x.teacher_id from public.unit_notes x where x.id = i.target_id
       union all select x.teacher_id from public.class_posts x where x.id = i.target_id union all select x.teacher_id from public.gradebook_categories x where x.id = i.target_id) t on true
    where i.copy_id = $1`, [r.copy_id]);
  assert.ok(owners.length > 20);
  assert.deepEqual(owners.filter((o) => o.teacher !== next), []);
  const given = await s.owner('select distinct a.teacher_id from public.assignments a join public.classes c on c.id = a.class_id where c.course_id = $1', [mine.courseId]);
  assert.deepEqual(given.map((g) => g.teacher_id), [next]);

  // The class goes back, and the new teacher off it: the copy still works, pictures and files too.
  await s.as(next, 'select public.hand_over_class($1, $2)', [from, x.t]);
  const [{ id: left }] = await s.owner('select id from public.class_staff where course_id = $1 and teacher_id = $2 and ended_at is null', [from, next]);
  await s.as(x.t, 'select public.remove_class_teacher($1)', [left]);
  assert.deepEqual(await s.as(next, 'select id from public.units where course_id = $1', [from]), []);
  assert.deepEqual((await s.as(next, 'select teacher_id from public.question_pictures where path = $1', [pic.path])).map((p) => p.teacher_id), [next]);
  assert.equal((await one(next, 'select private.can_see_question_picture_file($1) as ok', [pic.path])).ok, true);
  const page = (await s.owner(`select r.id from public.resources r join public.activities a on a.resource_id = r.id where a.course_id = $1 and r.title = 'Notes'`, [mine.courseId]))[0].id;
  assert.equal((await s.as(next, 'select id from public.content_files where id = $1', [file])).length, 1);
  await s.owner('update public.resources set body_html = body_html || $2 where id = $1', [page, '<p>More</p>']);
  assert.equal((await s.as(next, 'select id from public.content_files where id = $1', [file])).length, 1, 'still there after a change to the page');
  await s.as(next, 'select public.undo_class_copy($1)', [r.copy_id]);
  assert.deepEqual(await list(mine.courseId), []);
  assert.equal((await list(from)).length, 9);
});

test('work that was only for some students comes without dates', async () => {
  const x = await setup();
  await s.owner(`insert into public.work_recipients (assignment_id, kind, class_id, teacher_id, mode) select a.id, 'practice', a.class_id, a.teacher_id, 'only' from public.assignments a where a.review_id = $1`, [x.review]);
  assert.equal((await copy(x)).dated, 0);
});

test('undo takes back everything the copy made; not once a student has started, or the teacher added to it', async () => {
  const x = await setup();
  const { copy_id: id } = await copy(x);
  await s.as(x.t, 'select public.undo_class_copy($1)', [id]);
  assert.deepEqual(await list(x.now.courseId), []);
  for (const table of ['units', 'gradebook_categories', 'learning_objectives', 'rubrics', 'course_syllabi', 'course_defaults']) {
    assert.deepEqual(await s.owner(`select 1 from public.${table} where course_id = $1`, [x.now.courseId]), [], table);
  }
  assert.equal((await s.owner('select grade_view from public.courses where id = $1', [x.now.courseId]))[0].grade_view, 'mixed');
  assert.equal((await list(x.old.courseId)).length, 9);
  await rejects(one(x.t, 'select public.undo_class_copy($1)', [id]), '42501');
  // And it can be copied again.
  const { copy_id: again } = await copy(x);
  const [unit] = await s.owner('select id from public.units where course_id = $1 order by position limit 1', [x.now.courseId]);
  const { id: extra } = await one(x.t, "select public.new_resource($1, $2, null, 'Mine') as id", [x.now.courseId, unit.id]);
  await rejects(one(x.t, 'select public.undo_class_copy($1)', [again]), '55000', /added things/);
  await s.as(x.t, 'select public.remove_resource($1)', [extra]);
  await s.owner('update public.units set hidden = false where course_id = $1', [x.now.courseId]);
  const student = await enrollStudent(s, x.now.periods[0].code);
  const [{ id: assignment }] = await s.owner('select a.id from public.assignments a where a.class_id = $1', [x.now.periods[0].id]);
  await s.owner('alter table public.assignments disable trigger user');
  await s.owner('update public.assignments set opens_at = now() - interval \'1 hour\' where id = $1', [assignment]);
  await s.owner('alter table public.assignments enable trigger user');
  await s.as(student, 'select public.start_attempt($1)', [assignment]);
  await rejects(one(x.t, 'select public.undo_class_copy($1)', [again]), '55000', /students have started/);
  // Nothing else may delete a practice or a skill.
  await rejects(s.owner('delete from public.reviews where id = $1', [x.review]), '55000');
});

test('one thing: into the unit with the same name, or a new hidden one, with its skill; not showing until the teacher says', async () => {
  const x = await setup();
  const act = async (column, id) => (await s.owner(`select id from public.activities where ${column} = $1`, [id]))[0].id;
  const item = async (id) => (await one(x.t, 'select public.copy_class($1, $2, null, true, array[$3::uuid]) as r', [x.old.courseId, x.now.courseId, id])).r;
  const page = await act('resource_id', x.page);
  const first = await item(page);
  assert.deepEqual([first.units, first.items], [1, 1]);
  assert.equal((await s.owner('select r.visible from public.activities a join public.resources r on r.id = a.resource_id where a.course_id = $1', [x.now.courseId]))[0].visible, false);
  const second = await item(await act('review_id', x.review));
  assert.deepEqual([second.units, second.items, second.unit_id], [0, 1, first.unit_id], 'the same unit again');
  assert.deepEqual((await list(x.now.courseId)).map((a) => [a.unit, a.kind, a.category]), [['Unit 1', 'resource', null], ['Unit 1', 'practice', 'Work']]);
  // Undoing one leaves the other, and the unit it's in.
  await s.as(x.t, 'select public.undo_class_copy($1)', [second.copy_id]);
  assert.deepEqual((await list(x.now.courseId)).map((a) => a.kind), ['resource']);
  await rejects(item(await act('review_id', (await setup()).review)), '22023', /choose something/);
});

test('an admin’s own work can copy a class for its teacher, who isn’t the one signed in', async () => {
  const x = await setup();
  await s.begin(null);
  const [{ r }] = await s.query('select private.copy_course($1, $2, null, false) as r', [x.old.courseId, x.now.courseId]).then((q) => q.rows ?? q);
  await s.commit();
  assert.deepEqual([r.units, r.items, r.dated], [2, 9, 0]);
  await rejects(one(x.t, 'select private.copy_course($1, $2)', [x.old.courseId, x.now.courseId]), '42501');
  // And take it back out.
  await rejects(one(x.t, 'select private.undo_copy($1)', [r.copy_id]), '42501');
  await s.begin(null);
  await s.query('select private.undo_copy($1)', [r.copy_id]);
  await s.commit();
  assert.deepEqual(await list(x.now.courseId), []);
});

test('My Classes: which classes are empty, what was copied in, and who to ask for one', async () => {
  const x = await setup();
  const read = async (uid) => (await one(uid, 'select public.my_class_years() as r')).r;
  const before = await read(x.t);
  assert.deepEqual(before.empty, [x.now.courseId]);
  assert.deepEqual(before.copied, {});
  assert.ok(before.admins.length >= 1 && before.admins.every((n) => typeof n === 'string'));
  await copy(x);
  const after = await read(x.t);
  assert.deepEqual(after.empty, []);
  assert.deepEqual(after.copied, { [x.now.courseId]: { name: 'Honors Chemistry', school_year: '2025-26' } });
  const other = await createTeacher(s, admin);
  assert.deepEqual((await read(other)).empty, []);
  await rejects(read(await enrollStudent(s, x.now.periods[0].code)), '42501');
});
