// Co-teachers and helpers (docs/co-teachers-design.md): who may see and do
// what, above all what they may NOT. A school with two classes of one
// teacher, full of work, is read and changed by every kind of person, and
// every id that comes back is checked. Everything runs as the real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver, practice } from './lib/fixtures.mjs';

let s;
let admin;
let x; // the school, made once
before(async () => {
  s = await Session.open('co-teachers');
  admin = await createAdmin(s);
  x = await school();
});
after(async () => {
  await s.close();
});

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const rejects = (promise, code, message) => assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
/** Calls public.<call> as someone and gives back what it returns. */
const call = async (uid, sql, params = []) => (await one(uid, `select public.${sql} as r`, params)).r;
const hour = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const add = (main, course, who, role, periods = null, lastDay = null, show = true) =>
  call(main, 'add_class_teacher($1, $2, $3, $4::uuid[], $5, $6)', [course, who, role, periods, lastDay, show]);

async function handIn(uid, aid) {
  const path = `${uid}/${aid}/draft/${crypto.randomUUID()}.jpg`;
  await s.as(uid, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [path]);
  await call(uid, 'add_hand_in_page($1, $2::jsonb)', [aid, JSON.stringify({
    path, kind: 'image', source: 'file', width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000 })]);
  return { path, version: (await call(uid, 'hand_in_work($1)', [aid])).version_id };
}

/** A class with two periods, a student in each, and one of everything, assigned to both and done by both. */
async function classOf(t, name) {
  const c = await createCourse(s, t, name, ['Period 1', 'Period 2']);
  const students = [await enrollStudent(s, c.periods[0].code, 'ana'), await enrollStudent(s, c.periods[1].code, 'ben')];
  const unit = await call(t, 'create_unit($1, $2)', [c.courseId, 'Unit 1']);
  await call(t, 'set_current_unit($1, $2)', [c.courseId, unit]);
  const skill = await createObjective(s, t, 10, `${name} skill`, c.courseId);
  const review = await createPublishedReview(s, t, [skill.objectiveId], `${name} practice`, c.courseId);
  const quiz = await call(t, "create_test($1, $2, 'Quiz', 'quiz')", [c.courseId, unit]);
  const own = await call(t, "create_test_question($1, null, 'On the quiz only', array['Yes', 'No'], 1, null, 1)", [quiz]);
  const picked = skill.questionIds[0];
  const essay = await call(t, "create_test_spec_question($1, null, 'written', 'Explain', '{}'::jsonb, null, 5)", [quiz]);
  await call(t, 'set_test_items($1, $2::jsonb)', [quiz, JSON.stringify([
    { kind: 'question', question_id: own, points: 1 }, { kind: 'question', question_id: picked, points: 1 }, { kind: 'question', question_id: essay, points: 5 }])]);
  await call(t, 'publish_test($1)', [quiz]);
  const item = await call(t, "new_hand_in($1, $2, null, 'Write-up')", [c.courseId, unit]);
  await call(t, 'save_hand_in($1, $2::jsonb)', [item, '{"points": 10}']);
  const video = await call(t, "new_video($1, $2, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Clip', null, 300, null, null)", [c.courseId, unit]);
  await call(t, "add_video_question($1, 'choice', 10, $2::jsonb)", [video, JSON.stringify({ prompt: 'Which?', choices: ['A', 'B'], correct_index: 1, graded: false })]);
  await call(t, 'create_passage($1, $2, $3, $4)', [skill.objectiveId, 'Passage', '<p>Text.</p>', 'Text.']);
  await call(t, "save_syllabus($1, '<p>Bring a pencil.</p>', 'Bring a pencil.')", [c.courseId]);
  await call(t, "save_teacher_contact($1, false, 'owner@example.org', 'Room 1', 'Mornings', null, '')", [c.courseId]);
  await call(t, "create_print_set($1, 'versions', 2, '{}'::jsonb)", [quiz]);
  const lab = await call(t, "add_lab_activity($1, $2, 'titration')", [c.courseId, unit]);
  const page = await call(t, "new_resource($1, $2, null, 'Page')", [c.courseId, unit]);
  await call(t, "new_unit_note($1, $2, null, 'text', 'Read this', '<p>Hi</p>', 'Hi', null, null)", [c.courseId, unit]);
  const rubric = await call(t, 'create_rubric($1, $2::jsonb)', [c.courseId, JSON.stringify({ name: 'Lab rubric', scoring: 'points', order: 'high', range: false,
    rows: [{ title: 'Work', desc: '', kind: 'levels', points: 2, levels: [{ name: 'Yes', min: 2, max: 2, desc: '' }, { name: 'No', min: 0, max: 0, desc: '' }] }] })]);
  const post = await call(t, "save_class_post(null, 'Both', '<p>Hi</p>', $1::uuid[], 'now', null, '7')", [c.periods.map((p) => p.id)]);
  const posts = [];
  const work = [];
  for (const [i, p] of c.periods.entries()) {
    const student = students[i];
    const practiceId = await createAssignment(s, t, { reviewId: review, classId: p.id, questionsPerAttempt: 5 });
    await practice(s, student, practiceId, 5, (n) => n % 2 === 0);
    const testId = await call(t, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'after_close', false)", [quiz, p.id]);
    const attempt = (await call(student, 'start_assessment_attempt($1)', [testId])).attempt_id;
    await call(student, 'submit_assessment_attempt($1)', [attempt]);
    const handInId = await call(t, 'assign_hand_in($1, $2, $3, $4)', [item, p.id, at(-hour), at(24 * hour)]);
    const { path, version } = await handIn(student, handInId);
    const videoId = await call(t, 'assign_video($1, $2, $3, $4)', [video, p.id, at(-hour), at(24 * hour)]);
    const labId = await call(t, 'create_lab_assignment($1, $2, $3, $4, true)', [lab, p.id, at(-hour), at(24 * hour)]);
    const notes = await call(t, 'add_student_note($1, $2, $3, true)', [c.courseId, student, `About ${p.label}`]);
    posts.push(await call(t, "save_class_post(null, 'One', '<p>Hi</p>', $1::uuid[], 'now', null, '7')", [[p.id]]));
    work.push({ practiceId, testId, attempt, handInId, version, path, videoId, labId, notes });
    await call(t, 'open_test_student($1)', [p.id]);
    await call(t, 'set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: (await s.owner('select id from public.activities where hand_in_id = $1', [item]))[0].id, student_id: student, note: 'Ask about units' }])]);
  }
  // Groups in both periods, two who are kept apart, and work one student wasn't given.
  const tables = await call(t, "save_group_set($1, null, 'Lab tables', 'tables', true, null, null)", [c.courseId]);
  for (const [i, p] of c.periods.entries()) await call(t, 'save_groups($1, $2, $3::jsonb)', [tables, p.id, JSON.stringify([{ id: null, name: `Table of ${p.label}`, students: [students[i]] }])]);
  await enrollStudent(s, c.periods[0].code, 'cam');
  await call(t, 'set_keep_apart($1, $2, $3, true)', [c.courseId, ...students]);
  const extra = await call(t, "new_hand_in($1, $2, null, 'Extra')", [c.courseId, unit]);
  const extras = [];
  for (const [i, p] of c.periods.entries()) {
    await enrollStudent(s, p.code, 'dee');
    extras.push(await call(t, 'assign_hand_in($1, $2, $3, $4)', [extra, p.id, at(-hour), at(24 * hour)]));
    await call(t, "set_who_gets_it('handin', $1, 'except', $2::uuid[])", [extras[i], [students[i]]]);
  }
  const act = async (column, id) => (await s.owner(`select id from public.activities where ${column} = $1`, [id]))[0].id;
  return { ...c, unit, skill, review, quiz, own, picked, essay, item, video, lab, page, rubric, post, posts, work, students, tables, extras,
    handInItem: await act('hand_in_id', item), quizItem: await act('assessment_id', quiz), practiceItem: await act('review_id', review) };
}

async function school() {
  const t = await createTeacher(s, admin);
  const chem = await classOf(t, 'Chemistry');
  const physics = await classOf(t, 'Physics');
  const people = {};
  for (const who of ['all', 'one', 'helperAll', 'helperOne', 'past', 'stranger']) people[who] = await createTeacher(s, admin);
  await add(t, chem.courseId, people.all, 'co_teacher');
  await add(t, chem.courseId, people.one, 'co_teacher', [chem.periods[0].id]);
  await add(t, chem.courseId, people.helperAll, 'helper');
  await add(t, chem.courseId, people.helperOne, 'helper', [chem.periods[0].id]);
  const past = await add(t, chem.courseId, people.past, 'co_teacher');
  await s.owner("update public.class_staff set last_day = current_date - 2 where id = $1", [past]);
  // People with classes of their own too.
  for (const who of ['all', 'helperOne', 'stranger']) await createCourse(s, people[who], 'Biology');
  return { t, chem, physics, ...people };
}

const refs = () => s.owner('select kind, id, teacher_id, course_id, class_id, own from private.refs where teacher_id = $1', [x.t]);

test('every kind of thing with an id is known, so nothing can be named that isn\'t checked', async () => {
  // An id of these alone gives nobody anything, for the reason beside it.
  const exempt = {
    profiles: 'checked on its own in act_teacher', class_staff: 'its functions ask for the main teacher',
    hand_in_score_log: 'read with hand_in_history, by its version', content_files: 'belongs to a person; new_unit_file checks whose', question_pictures: 'a marker in a question', video_question_pictures: 'a marker in a question',
    school_calendars: 'the person\'s own', school_periods: 'the person\'s own calendar', day_types: 'the person\'s own calendar', day_type_time_sets: 'the person\'s own calendar',
    calendar_changes: 'the person\'s own calendar', teacher_saved_comments: 'the person\'s own', home_dismissals: 'the person\'s own', teacher_invitations: 'the office\'s',
    student_notes: 'its functions check who may read it', attention_dismissals: 'never given to a function', watch_dismissals: 'never given to a function',
    hand_in_phone_codes: 'the student\'s own', hand_in_phone_pages: 'the student\'s own', parent_family_codes: 'the student\'s own',
    result_discrepancy_reviews: 'never given to a function', semester_grades: 'the office\'s functions', semester_grade_requests: 'the office\'s functions', term_dates: 'the office\'s',
    assessment_assignment_changes: 'never given to a function', class_posts: 'known by the periods it is for',
    office_staff: 'the office\'s', observer_invitations: 'the office\'s', observer_invitation_students: 'the office\'s', observer_sign_in_links: 'the office\'s',
    observer_events: 'the office\'s', attendance_records: 'never given to a function', conduct_reports: 'never given to a function',
    class_copies: 'undo_class_copy asks for the class it was copied into', planned_classes: 'the office\'s',
    note_slides: 'its functions look for it only in the notes they are given',
    note_videos: 'its functions look for it only in the notes they are given',
    help_notes: 'the sender\'s own, and the office\'s', question_notes: 'its functions ask for each one\'s class', schools: 'its functions ask who is there', school_logos: 'a school\'s logo isn\'t private',
  };
  const tables = await s.owner(`select c.table_name as name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where table_schema = 'public' and table_type = 'BASE TABLE' and c.column_name = 'id' and c.data_type = 'uuid' order by 1`);
  const [{ def }] = await s.owner("select pg_get_viewdef('private.refs'::regclass) as def");
  const inRefs = new Set([...def.matchAll(/(?:FROM|JOIN) \(*(?:public\.)?(\w+)/g)].map((m) => m[1]));
  assert.deepEqual(tables.map((r) => r.name).filter((n) => !inRefs.has(n) && !(n in exempt)), [], 'add it to private.refs, or here with a reason');
});

test('every teacher function asks who the caller acts for with every id it is given, or is on this list', async () => {
  // These stay with the person signed in (or the class's owner) on purpose.
  const own = {
    'Canvas course import: the class\'s owner only': ['begin_course_import', 'cancel_course_import', 'claim_course_import', 'course_import_uploaded', 'fail_course_import',
      'fail_course_item', 'fill_course_page', 'finish_course_import', 'import_course_item', 'import_course_news', 'import_course_note', 'import_course_page', 'import_course_rubric', 'save_course_import_choices',
      'save_course_import_files', 'save_course_import_grades', 'save_course_import_options', 'save_course_import_pictures', 'stage_course_import', 'start_course_import'],
    'Their own calendar': ['link_school_period'],
    'Their own files, comments and choices': ['forget_content_file', 'my_file_cleanups', 'my_storage', 'register_content_file', 'remove_teacher_comment', 'save_teacher_comment', 'set_show_seen'],
    'Counts their own, at each of their schools': ['schools_waiting'],
    'Asks inside, for each class': ['class_copy_choices', 'copy_class', 'my_class_years', 'undo_class_copy', 'student_observers', 'dismiss_question_notes', 'dismiss_student_from_home', 'proofs_to_read', 'save_teacher_contact', 'student_emails', 'student_parents', 'teacher_class_posts', 'teacher_dated_work',
      'students_waiting_to_get_in', 'teacher_day', 'teacher_news_events', 'teacher_question_notes', 'work_to_grade'],
    'Rubrics shared with the school': ['other_teachers', 'share_rubric', 'shared_rubrics'],
    'The library\'s questions, the same for every teacher and about no class': ['library_practice_content', 'library_check_content', 'library_notes_content', 'library_test_content'],
    'When a class meets, for an admin who owns it': ['set_course_runs'],
    'Classes the office moved to them': ['my_moved_classes', 'set_moves_seen'],
    'Who teaches a class, and notes': ['class_access', 'delete_student_note', 'dismiss_class_notice', 'leave_class', 'my_shared_classes', 'set_class_work_on_home', 'show_note_while_grading'],
  };
  const fns = await s.owner(`select p.proname as name, p.prosrc as src, p.pronargs as n, p.proargnames as names,
      (select array_agg(t::regtype::text order by o) from unnest(p.proargtypes::oid[]) with ordinality u(t, o)) as types
    from pg_proc p where p.pronamespace = 'public'::regnamespace`);
  assert.deepEqual(fns.filter((f) => /require_role\('teacher'|require_still_teacher\(/.test(f.src)).map((f) => f.name).sort(), Object.values(own).flat().sort());

  // The ids it's given are all in the question.
  const asks = fns.filter((f) => /act_teacher\(/.test(f.src) && f.name !== 'save_teacher_contact');
  assert.ok(asks.length > 200, `${asks.length}`);
  for (const f of asks) {
    const question = f.src.match(/act_teacher\((?:'(\w+)'|case[^]*?end), jsonb_build_array\(([^)]*)\)\)/);
    assert.ok(question, f.name);
    const given = question[2].split(',').map((a) => a.trim());
    const ids = (f.names ?? []).slice(0, f.n).filter((_, i) => ['uuid', 'uuid[]', 'jsonb'].includes(f.types[i]));
    assert.deepEqual(given, ids, f.name);
  }
  // A function inside another needs no more than the one around it.
  const order = ['see', 'grade', 'edit', 'skill', 'all'];
  const level = new Map(asks.map((f) => [f.name, f.src.match(/act_teacher\('(\w+)'/)?.[1] ?? 'edit']));
  const wrong = [];
  for (const f of asks) {
    for (const [, inner] of f.src.matchAll(/public\.(\w+)\(/g)) {
      if (level.has(inner) && order.indexOf(level.get(inner)) > order.indexOf(level.get(f.name))) wrong.push(`${f.name} (${level.get(f.name)}) uses ${inner} (${level.get(inner)})`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('who acts for the owner: every id, every person, every level', async () => {
  const all = await refs();
  const P1 = x.chem.periods[0].id;
  const kinds = new Set(all.map((r) => r.kind));
  assert.ok(kinds.size >= 32, [...kinds].sort().join(' '));
  const byId = Map.groupBy(all, (r) => r.id);
  const people = {
    all: { edit: true, every: true }, one: { edit: true, every: false }, helperAll: { edit: false, every: true }, helperOne: { edit: false, every: false },
    past: null, stranger: null,
  };
  for (const [who, can] of Object.entries(people)) {
    for (const level of ['see', 'grade', 'edit', 'skill', 'all']) {
      const got = new Map((await s.owner(`select r.id, private.act_teacher($2, jsonb_build_array(r.id)) as acts
        from (select distinct id from private.refs where teacher_id = $1) r, set_config('request.jwt.claims', $3, true) c, set_config('request.jwt.claim.sub', $4, true) d`,
      [x.t, level, JSON.stringify({ sub: x[who], role: 'authenticated' }), x[who]])).map((r) => [r.id, r.acts]));
      for (const [id, rows] of byId) {
        const mine = rows.map((r) => r.course_id === x.chem.courseId && (can?.every || !r.class_id || r.class_id === P1));
        const allowed = Boolean(can) && (rows[0].kind === 'post' && level !== 'see' ? mine.every(Boolean) : mine.some(Boolean))
          && (level === 'see' || level === 'grade' || can.edit) && (level !== 'all' || can.every);
        assert.equal(got.get(id), allowed ? x.t : x[who], `${who} ${level} ${rows[0].kind}`);
      }
    }
  }
});

test('one id that isn\'t theirs among ones that are, and they act for nobody', async () => {
  const acts = async (who, level, ...ids) => {
    const [r] = await s.owner(`select private.act_teacher($1, $2::jsonb) as r from set_config('request.jwt.claims', $3, true) c, set_config('request.jwt.claim.sub', $4, true) d`,
      [level, JSON.stringify(ids), JSON.stringify({ sub: x[who], role: 'authenticated' }), x[who]]);
    return r.r === x.t;
  };
  const { chem, physics } = x;
  assert.equal(await acts('all', 'edit', chem.quiz, [chem.picked, chem.own]), true);
  assert.equal(await acts('all', 'edit', chem.quiz, { items: [{ question_id: physics.picked }] }), false, 'inside JSON');
  assert.equal(await acts('all', 'edit', chem.quiz, [chem.periods[0].id, physics.periods[0].id]), false);
  assert.equal(await acts('one', 'edit', chem.quiz, chem.periods[0].id), true);
  assert.equal(await acts('one', 'edit', chem.quiz, chem.periods[1].id), false, 'another period');
  assert.equal(await acts('one', 'grade', chem.handInItem, chem.students[0]), true);
  assert.equal(await acts('one', 'grade', chem.handInItem, chem.students[1]), false, 'a student of another period');
  assert.equal(await acts('one', 'grade', chem.handInItem, [{ student_id: chem.students[0] }, { student_id: chem.students[1] }]), false);
  assert.equal(await acts('all', 'grade', chem.handInItem, physics.students[0]), false);
  const [{ id: bio }] = await s.owner("select id from public.courses where teacher_id = $1 and name = 'Biology'", [x.all]);
  assert.equal(await acts('all', 'edit', chem.quiz, bio), false, 'their own class and this one');
  // A skill shared into the class: used here, changed only where it's from.
  await call(x.t, 'share_skill($1, $2, null)', [physics.skill.objectiveId, chem.courseId]);
  assert.equal(await acts('all', 'edit', chem.quiz, [physics.picked]), true);
  assert.equal(await acts('all', 'skill', physics.picked), false);
  await rejects(call(x.all, "update_objective($1, null, 'Mine now', null)", [physics.skill.objectiveId]), '42501');
  await call(x.t, 'unshare_skill($1, $2)', [physics.skill.objectiveId, chem.courseId]);
  assert.equal(await acts('all', 'see', physics.picked), false);
});

/** Every row of every table and view someone can read, as text. */
async function everything(uid, params = {}) {
  const names = (await s.owner(`select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
    and has_table_privilege('authenticated', c.oid, 'SELECT') order by 1`)).map((r) => r.name);
  const rows = {};
  await s.begin(uid);
  if (params.testStudent) await s.query("select set_config('request.headers', '{\"x-show-test-student\": \"1\"}', true)");
  for (const name of names) rows[name] = (await s.query(`select to_jsonb(r)::text as r from public.${name} r`)).map((r) => r.r);
  await s.rollback();
  return rows;
}

test('reading every table and view: only the class, and only their periods', async () => {
  const all = await refs();
  const inPhysics = all.filter((r) => r.course_id === x.physics.courseId).map((r) => r.id);
  const inP2 = all.filter((r) => r.class_id === x.chem.periods[1].id && r.kind !== 'post').map((r) => r.id);
  const [testStudent2] = (await s.owner('select student_id from public.test_students where class_id = $1', [x.chem.periods[1].id])).map((r) => r.student_id);
  const physicsStudents = [...x.physics.students, ...(await s.owner('select student_id from public.test_students where class_id = any ($1)', [x.physics.periods.map((p) => p.id)])).map((r) => r.student_id)];
  const p2Only = [...inP2, x.chem.students[1], testStudent2, x.chem.posts[1]];
  const none = [...inPhysics, ...physicsStudents];
  const leaks = (rows, forbidden) => {
    const bad = new Set(forbidden);
    return Object.entries(rows).flatMap(([name, list]) => list.filter((r) => (r.match(UUID) ?? []).some((id) => bad.has(id))).map((r) => `${name}: ${r.slice(0, 200)}`));
  };
  // The check finds what's there: the owner sees both classes.
  const owner = await everything(x.t, { testStudent: true });
  assert.ok(leaks(owner, none).length > 100 && leaks(owner, p2Only).length > 50);

  for (const who of ['all', 'helperAll', 'one', 'helperOne']) {
    for (const testStudent of [false, true]) {
      const rows = await everything(x[who], { testStudent });
      assert.deepEqual(leaks(rows, who.endsWith('One') || who === 'one' ? [...none, ...p2Only] : none), [], who);
    }
  }
  const everyId = [...all.map((r) => r.id), ...x.chem.students, ...physicsStudents, x.t];
  for (const who of ['past', 'stranger']) assert.deepEqual(leaks(await everything(x[who], { testStudent: true }), everyId).filter((l) => !l.startsWith('class_staff: ')), [], who);

  // And nothing is missing: a co-teacher of every period reads the class as its owner does.
  const mine = await everything(x.all, { testStudent: true });
  const [{ id: bio }] = await s.owner("select id from public.courses where teacher_id = $1 and name = 'Biology'", [x.all]);
  const personal = new Set(['class_staff', 'class_staff_periods', 'user_roles', 'profiles', 'content_file_uses', 'news_state', 'home_dismissals', 'rubric_starts', 'courses', 'classes', 'class_join_codes', 'teacher_contacts']);
  for (const [name, list] of Object.entries(owner)) {
    if (personal.has(name)) continue;
    const expected = list.filter((r) => !leaks({ [name]: [r] }, none).length && (r.match(UUID) ?? []).length > 0).sort();
    const got = mine[name].filter((r) => r.match(UUID) && !(r.match(UUID).includes(bio))).sort();
    assert.deepEqual(got, expected, name);
  }
});

test('reading a whole class through functions: students of other periods are left out', async () => {
  const { chem } = x;
  for (const who of ['one', 'helperOne']) {
    const text = JSON.stringify([
      await call(x[who], 'class_grade_setup($1)', [chem.courseId]), await call(x[who], 'semester_state($1)', [chem.courseId]),
      await call(x[who], 'get_assessment_live($1)', [chem.quiz]), await call(x[who], 'test_students_of($1)', [chem.courseId]),
      await s.as(x[who], 'select * from public.class_star_activity($1)', [chem.courseId]), await s.as(x[who], 'select * from public.star_extra_credit_grades($1)', [chem.courseId]),
      await s.as(x[who], 'select * from public.assessment_code_locks($1)', [chem.quiz]), await s.as(x[who], 'select * from public.work_to_grade()'),
      await s.as(x[who], 'select * from public.teacher_dated_work()'), await s.as(x[who], 'select * from public.teacher_day()'),
      await call(x[who], 'teacher_news_events()'), await call(x[who], 'teacher_class_posts()'), await s.as(x[who], 'select * from public.student_note_counts($1)', [chem.courseId]),
      await call(x[who], 'notes_while_grading($1)', [chem.courseId]), await call(x[who], 'my_shared_classes()'),
      await s.as(x[who], 'select * from public.student_emails($1)', [[...chem.students, ...x.physics.students]]),
    ]);
    assert.ok(text.includes(chem.students[0]) && text.includes(chem.periods[0].id));
    for (const id of [chem.students[1], chem.periods[1].id, x.physics.courseId, ...x.physics.students]) assert.ok(!text.includes(id), `${who} ${id}`);
    await rejects(call(x[who], 'student_class_grade($1, $2)', [chem.courseId, chem.students[1]]), '42501');
    assert.equal(await call(x[who], 'student_parents($1)', [chem.students[1]]), null);
    await call(x[who], 'student_class_grade($1, $2)', [chem.courseId, chem.students[0]]);
  }
  await rejects(call(x.all, 'class_grade_setup($1)', [x.physics.courseId]), '42501');
  await rejects(call(x.past, 'class_grade_setup($1)', [chem.courseId]), '42501');
  await rejects(call(x.stranger, 'class_teachers($1)', [chem.courseId]), '42501');
});

test('files: the students\' work in their periods, and pictures they add themselves', async () => {
  const sees = async (uid, name) => (await s.as(uid, "select 1 from storage.objects where bucket_id = 'hand-ins' and name = $1", [name])).length;
  const [p1, p2] = x.chem.work;
  assert.deepEqual([await sees(x.one, p1.path), await sees(x.one, p2.path), await sees(x.all, p2.path), await sees(x.all, x.physics.work[0].path), await sees(x.past, p1.path)], [1, 0, 1, 0, 0]);
  // A co-teacher's own upload, in a page of the class: everyone who reads the page sees it.
  const sha = 'a'.repeat(64);
  await s.as(x.all, "insert into storage.objects (bucket_id, name, metadata) values ('content-files', $1, '{\"size\": 10, \"mimetype\": \"image/png\"}')", [`${x.all}/${sha}`]);
  const file = await call(x.all, 'register_content_file($1, $2, 10, 10)', [sha, 'pic.png']);
  const note = await call(x.all, "new_unit_file($1, $2, null, $3, 'Worksheet')", [x.chem.courseId, x.chem.unit, file]);
  assert.equal((await s.as(x.t, 'select 1 from public.content_files where id = $1', [file])).length, 1);
  await call(x.all, 'remove_unit_note($1)', [note]);
});

test('a helper scores, excuses and gives time, and changes nothing else', async () => {
  const { chem } = x;
  const [w] = chem.work;
  const h = x.helperOne;
  await call(h, "save_hand_in_grade($1, '[]'::jsonb, 8, 'Good')", [w.version]);
  await call(h, 'grade_test_answer($1, $2, 4, null)', [w.attempt, chem.essay]);
  await call(h, 'set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: chem.handInItem, student_id: chem.students[0], mark: 'late', mark_percent: 10 }])]);
  await call(h, 'set_work_excused($1, $2, true)', [chem.handInItem, chem.students[0]]);
  await call(h, 'set_work_excused($1, $2, false)', [chem.handInItem, chem.students[0]]);
  await call(h, 'set_test_student_time($1, $2, 1.5)', [w.testId, chem.students[0]]);
  // Who did it, on the scores and in the history the owner reads.
  assert.equal((await s.owner('select done_by from public.hand_in_grades where version_id = $1', [w.version]))[0].done_by, h);
  assert.equal((await s.owner('select done_by from public.assessment_answer_grades where attempt_id = $1', [w.attempt]))[0].done_by, h);
  assert.ok((await s.as(x.t, 'select teacher_id from public.grade_log where activity_id = $1 and student_id = $2', [chem.handInItem, chem.students[0]])).some((r) => r.teacher_id === h));
  assert.ok((await s.as(h, 'select teacher_id from public.grade_log where activity_id = $1', [chem.handInItem])).length > 0);

  // Another period, another class.
  await rejects(call(h, "save_hand_in_grade($1, '[]'::jsonb, 8, null)", [chem.work[1].version]), '42501');
  await rejects(call(h, 'grade_test_answer($1, $2, 4, null)', [chem.work[1].attempt, chem.essay]), '42501');
  await rejects(call(h, 'set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: chem.handInItem, student_id: chem.students[1], mark: 'late' }])]), '42501');
  await rejects(call(x.helperAll, 'set_grade_entries($1::jsonb)', [JSON.stringify([
    { activity_id: chem.handInItem, student_id: chem.students[0], mark: 'late' }, { activity_id: x.physics.handInItem, student_id: x.physics.students[0], mark: 'late' }])]), '42501');

  // Not for helpers.
  for (const [sql, params] of [
    ['release_hand_in_results($1)', [w.handInId]], ['release_test_results($1)', [w.testId]], ['set_scores_hidden($1, $2, true)', [chem.handInItem, chem.periods[0].id]],
    ['create_unit($1, $2)', [chem.courseId, 'Mine']], ["save_hand_in($1, '{\"points\": 5}')", [chem.item]], ['assign_hand_in($1, $2, $3, $4)', [chem.item, chem.periods[0].id, at(0), at(hour)]],
    ["extend_student_deadline($1, $2, now() + interval '3 days', null)", [w.practiceId, chem.students[0]]], ['set_item_points($1, 5)', [chem.handInItem]],
    ["save_class_post(null, 'Hi', '', $1::uuid[], 'now', null, '7')", [[chem.periods[0].id]]], ['delete_class_post($1)', [chem.posts[0]]],
    ["update_course($1, 'Mine', 'chemistry', '2026-27')", [chem.courseId]], ['remove_student($1, $2)', [chem.periods[0].id, chem.students[0]]], ['rotate_join_code($1)', [chem.periods[0].id]],
    ["update_question($1, $2, 'New', array['a', 'b'], 1, null)", [chem.picked, chem.skill.objectiveId]], ['archive_class($1)', [chem.periods[0].id]],
    ["add_class_teacher($1, $2, 'helper', null, null, true)", [chem.courseId, x.stranger]], ['hand_over_class($1, $2)', [chem.courseId, h]],
  ]) await rejects(call(h, sql, params), '42501');
});

test('a co-teacher of some periods: the class\'s work, their own period\'s dates, and no class settings', async () => {
  const { chem } = x;
  const o = x.one;
  const unit = await call(o, 'create_unit($1, $2)', [chem.courseId, 'Unit 2']);
  assert.equal((await s.owner('select teacher_id from public.units where id = $1', [unit]))[0].teacher_id, x.t, 'still one owner');
  await call(o, 'rename_unit($1, $2)', [unit, 'Unit two']);
  await call(o, 'delete_unit($1)', [unit]);
  const item = await call(o, "new_hand_in($1, null, null, 'Extra')", [chem.courseId]);
  await call(o, 'assign_hand_in($1, $2, $3, $4)', [item, chem.periods[0].id, at(-hour), at(hour)]);
  await rejects(call(o, 'assign_hand_in($1, $2, $3, $4)', [item, chem.periods[1].id, at(-hour), at(hour)]), '42501');
  await rejects(call(o, 'release_hand_in_results($1)', [chem.work[1].handInId]), '42501');
  await rejects(call(o, "set_item_due_day('handin', $1, current_date + 3, 'end_of_day')", [chem.item]), '42501');
  await rejects(call(o, 'set_scores_hidden($1, null, true)', [chem.handInItem]), '42501');
  await call(o, 'set_scores_hidden($1, $2, true)', [chem.handInItem, chem.periods[0].id]);
  await call(o, 'set_scores_hidden($1, $2, false)', [chem.handInItem, chem.periods[0].id]);
  for (const [sql, params] of [["update_course($1, 'Mine', 'chemistry', '2026-27')", [chem.courseId]], ["save_categories($1, true, '[]', '{}')", [chem.courseId]],
    ['set_score_comparison($1, false)', [chem.courseId]], ["update_period($1, 'Mine')", [chem.periods[0].id]]]) {
    await rejects(call(o, sql, params), '42501');
  }
  // News for their period, and none that another period reads too.
  const post = await call(o, "save_class_post(null, 'Lab day', '', $1::uuid[], 'now', null, '7')", [[chem.periods[0].id]]);
  await rejects(call(o, 'delete_class_post($1)', [chem.post]), '42501');
  await rejects(call(o, "save_class_post($1, 'Lab day', '', $2::uuid[], 'keep', null, '7')", [post, chem.periods.map((p) => p.id)]), '42501');
  await call(o, 'delete_class_post($1)', [post]);
  await call(x.t, 'remove_hand_in($1)', [item]).catch(() => {});

  // With every period, the settings too; still not the class itself.
  await call(x.all, 'set_score_comparison($1, true)', [chem.courseId]);
  await call(x.all, "update_period($1, 'Period 1')", [chem.periods[0].id]);
  await rejects(call(x.all, 'archive_class($1)', [chem.periods[0].id]), '42501');
  await rejects(call(x.all, 'merge_courses($1, $2)', [chem.courseId, x.physics.courseId]), '42501');
  await rejects(call(x.all, "add_class_teacher($1, $2, 'helper', null, null, true)", [chem.courseId, x.stranger]), '42501');
});

test('unsaved changes stay with the person who typed them', async () => {
  const { chem } = x;
  const v = await call(x.t, "open_work_version('handin', $1)", [chem.item]);
  await call(x.t, "keep_unsaved_edits('handin', $1, '[{\"op\": \"owner\"}]', $2)", [chem.item, v]);
  await call(x.all, "keep_unsaved_edits('handin', $1, '[{\"op\": \"co\"}]', $2)", [chem.item, v]);
  const ops = async (uid) => (await s.as(uid, 'select edits from public.unsaved_edits where item_id = $1', [chem.item])).map((r) => r.edits[0].op);
  assert.deepEqual([await ops(x.t), await ops(x.all), await ops(x.one)], [['owner'], ['co'], []]);
  for (const uid of [x.t, x.all]) await call(uid, "keep_unsaved_edits('handin', $1, '[]', $2)", [chem.item, v]);
});

test('adding, changing and removing a teacher; the last day; leaving; and who hears about it', async () => {
  const [t, a, b] = [await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin)];
  const c = await createCourse(s, t, 'Honors', ['Period 1', 'Period 2']);
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  await rejects(add(t, c.courseId, t, 'helper'), '23505');
  await rejects(add(t, c.courseId, kid, 'helper'), '22023', /teacher at your school/);
  await rejects(add(t, c.courseId, a, 'main'), '22023');
  await rejects(add(t, c.courseId, a, 'helper', []), '22023', /at least one period/);
  await rejects(add(t, c.courseId, a, 'helper', [x.chem.periods[0].id]), '42501');
  await rejects(add(t, c.courseId, a, 'helper', null, '2020-01-01'), '22023', /last day/);
  const id = await add(t, c.courseId, a, 'helper', [c.periods[0].id], at(30 * 24 * hour).slice(0, 10));
  await rejects(add(t, c.courseId, a, 'co_teacher'), '23505', /already/);
  assert.deepEqual(await call(a, 'class_access($1)', [c.courseId]).then((r) => [r.role, r.all_periods, r.class_ids, r.owner_id]), ['helper', false, [c.periods[0].id], t]);

  let [mine] = await call(a, 'my_shared_classes()');
  assert.deepEqual([mine.name, mine.role, mine.told, mine.periods.map((p) => [p.label, p.students])], ['Honors', 'helper', false, [['Period 1', 1]]]);
  await call(a, 'dismiss_class_notice($1)', [c.courseId]);
  [mine] = await call(a, 'my_shared_classes()');
  assert.equal(mine.told, true);
  // Home: this class's periods, until they say not to.
  assert.deepEqual((await s.as(a, 'select class_id from public.teacher_day()')).map((r) => r.class_id), [c.periods[0].id]);
  await call(a, 'set_class_work_on_home($1, false)', [c.courseId]);
  assert.equal((await call(a, 'my_shared_classes()'))[0].work_on_home, false);

  await call(t, "change_class_teacher($1, 'co_teacher', null, null, false)", [id]);
  assert.deepEqual(await call(a, 'class_access($1)', [c.courseId]).then((r) => [r.role, r.all_periods]), ['co_teacher', true]);
  await rejects(call(a, "change_class_teacher($1, 'co_teacher', null, null, true)", [id]), '42501');
  await rejects(call(b, 'remove_class_teacher($1)', [id]), '42501');

  await call(t, 'remove_class_teacher($1)', [id]);
  assert.equal(await call(a, 'class_access($1)', [c.courseId]), null);
  assert.deepEqual(await call(a, 'my_shared_classes()'), []);
  await rejects(call(a, 'create_unit($1, $2)', [c.courseId, 'U']), '42501');
  await add(t, c.courseId, a, 'co_teacher');
  await call(a, 'leave_class($1)', [c.courseId]);
  await rejects(call(a, 'leave_class($1)', [c.courseId]), '42501');
  assert.equal(await call(a, 'class_access($1)', [c.courseId]), null);

  // The last day passes: nothing more for them, and they can be added again.
  const sub = await add(t, c.courseId, b, 'co_teacher', null, at(2 * 24 * hour).slice(0, 10));
  await s.owner('update public.class_staff set last_day = current_date - 2 where id = $1', [sub]);
  assert.equal(await call(b, 'class_access($1)', [c.courseId]), null);
  assert.equal((await call(t, 'class_teachers($1)', [c.courseId])).find((p) => p.teacher_id === b).ended, true);
  await add(t, c.courseId, b, 'helper');
  assert.equal((await call(t, 'class_teachers($1)', [c.courseId])).filter((p) => p.teacher_id === b).length, 1);
});

test('handing a class over: one main teacher, who alone can hand it back', async () => {
  const [t, a, b] = [await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin)];
  const c = await createCourse(s, t, 'Honors', ['Period 1', 'Period 2']);
  const kid = await enrollStudent(s, c.periods[0].code, 'kid');
  await rejects(call(t, 'hand_over_class($1, $2)', [c.courseId, a]), '42501');
  await add(t, c.courseId, a, 'co_teacher', [c.periods[0].id], at(5 * 24 * hour).slice(0, 10));
  await rejects(call(a, 'hand_over_class($1, $2)', [c.courseId, a]), '42501');
  await call(t, 'hand_over_class($1, $2)', [c.courseId, a]);
  assert.deepEqual((await call(t, 'class_teachers($1)', [c.courseId])).map((p) => [p.teacher_id, p.role, p.all_periods, p.last_day]), [[a, 'main', true, null], [t, 'co_teacher', true, null]]);
  // The first teacher is a co-teacher now.
  assert.equal((await call(t, 'class_access($1)', [c.courseId])).role, 'co_teacher');
  await call(t, 'create_unit($1, $2)', [c.courseId, 'Still mine to plan']);
  for (const [sql, params] of [['archive_class($1)', [c.periods[1].id]], ['hand_over_class($1, $2)', [c.courseId, t]], ["add_class_teacher($1, $2, 'helper', null, null, true)", [c.courseId, b]]]) {
    await rejects(call(t, sql, params), '42501');
  }
  // And the new one does what a main teacher does.
  await call(a, 'archive_class($1)', [c.periods[1].id]);
  await call(a, 'unarchive_class($1)', [c.periods[1].id]);
  const id = await add(a, c.courseId, b, 'helper');
  await call(a, 'remove_class_teacher($1)', [id]);
  await rejects(call(a, 'leave_class($1)', [c.courseId]), '42501');
  assert.deepEqual(await s.as(kid, 'select name from public.my_class_teachers()'), await s.owner('select display_name as name from public.profiles where id = $1', [a]));
  assert.deepEqual((await call(kid, 'my_class_overview($1)', [c.courseId])).teachers.map((p) => p.role), ['co_teacher']);
  // Everyone else is told the new one's name too.
  const [{ name }] = await s.owner('select display_name as name from public.profiles where id = $1', [a]);
  const observer = await createUser(s, 'parent');
  await linkObserver(s, observer, kid);
  assert.equal((await call(observer, 'parent_student_view($1)', [kid])).classes[0].teacher, name);
  await call(a, "save_class_post(null, 'Hello', '<p>Hi</p>', $1::uuid[], 'now', null, '7')", [[c.periods[0].id]]);
  assert.deepEqual((await s.owner('select teacher from private.student_posts($1)', [kid])).map((r) => r.teacher), [name]);
  await call(a, 'hand_over_class($1, $2)', [c.courseId, t]);
  assert.deepEqual((await call(t, 'class_teachers($1)', [c.courseId])).map((p) => [p.teacher_id, p.role]), [[t, 'main'], [a, 'co_teacher']]);
});

test('"Your teachers": who students see, and each teacher\'s own details', async () => {
  const { chem } = x;
  await call(x.helperOne, "save_teacher_contact($1, false, 'aide@example.org', 'Room 4', 'Lunch', null, '')", [chem.courseId]);
  const overview = async (i) => call(chem.students[i], 'my_class_overview($1)', [chem.courseId]);
  const cards = (o) => o.teachers.map((p) => [p.role, p.room, p.periods]);
  assert.deepEqual(cards(await overview(0)), [['co_teacher', '', null], ['co_teacher', '', ['Period 1']], ['helper', undefined, null], ['helper', undefined, ['Period 1']]], 'a helper is a name and their periods, never an address');
  assert.deepEqual(cards(await overview(1)), [['co_teacher', '', null], ['helper', undefined, null]]);
  // Not the owner's card, and not the helper's own class.
  assert.notEqual((await overview(0)).contact.room, 'Room 4');
  const [{ id }] = await s.owner("select id from public.class_staff where teacher_id = $1 and course_id = $2", [x.helperOne, chem.courseId]);
  await call(x.t, "change_class_teacher($1, 'helper', $2::uuid[], null, false)", [id, [chem.periods[0].id]]);
  assert.equal(cards(await overview(0)).length, 3);
  await call(x.t, "change_class_teacher($1, 'helper', $2::uuid[], null, true)", [id, [chem.periods[0].id]]);
});

test('private notes: the author, or the class\'s teachers; never the student or an observer', async () => {
  const { chem } = x;
  const [ana, ben] = chem.students;
  const read = async (uid, who = ana) => (await call(uid, 'student_notes_of($1, $2)', [chem.courseId, who])).map((n) => n.body);
  const mine = await call(x.t, "add_student_note($1, $2, ' Read directions aloud. ', false, true)", [chem.courseId, ana]);
  const shared = await call(x.helperOne, "add_student_note($1, $2, 'Moved to table 2.', true)", [chem.courseId, ana]);
  assert.deepEqual(await read(x.t), ['Moved to table 2.', 'Read directions aloud.', 'About Period 1']);
  assert.deepEqual(await read(x.all), ['Moved to table 2.', 'About Period 1']);
  assert.deepEqual(await read(x.one), ['Moved to table 2.', 'About Period 1']);
  await rejects(read(x.one, ben), '42501');
  await rejects(call(x.one, "add_student_note($1, $2, 'No', false)", [chem.courseId, ben]), '42501');
  await rejects(read(x.t, x.physics.students[0]), '42501');
  for (const who of [ana, x.past, x.stranger]) await rejects(read(who), '42501');
  assert.deepEqual((await s.as(x.one, 'select * from public.student_note_counts($1)', [chem.courseId])).map((r) => [r.student_id, r.notes]), [[ana, 2]]);
  // Nobody reads the table itself, and nothing a student or observer calls carries one.
  for (const who of [x.t, ana]) await rejects(s.as(who, 'select * from public.student_notes'), '42501');
  const observer = await createUser(s, 'parent');
  await linkObserver(s, observer, ana);
  // Who follows a student, with their email: the class's teachers, not helpers.
  const follows = async (who) => (await call(who, 'student_observers($1)', [ana]))?.joined.length ?? null;
  assert.deepEqual([await follows(x.t), await follows(x.all), await follows(x.one), await follows(x.helperOne), await follows(x.stranger)], [1, 1, 1, null, null]);
  assert.equal(await call(x.one, 'student_observers($1)', [ben]), null);
  const text = JSON.stringify([await call(observer, 'family_class_overview($1, $2)', [ana, chem.courseId]), await call(observer, 'observer_grades_page($1, $2)', [ana, chem.courseId]),
    await call(observer, 'parent_student_view($1)', [ana]), await call(ana, 'my_class_overview($1)', [chem.courseId]), await everything(ana), await everything(observer)]);
  for (const words of ['table 2', 'directions aloud', 'About Period']) assert.ok(!text.includes(words), words);
  for (const fn of ['notes_while_grading($1)', 'class_teachers($1)', 'class_access($1)']) for (const who of [ana, observer]) await rejects(call(who, fn, [chem.courseId]), '42501');

  // Beside the work: each person's own choice.
  const beside = async (uid) => (await call(uid, 'notes_while_grading($1)', [chem.courseId])).map((n) => n.body);
  assert.deepEqual([await beside(x.t), await beside(x.all)], [['Read directions aloud.'], []]);
  await call(x.all, 'show_note_while_grading($1, true)', [shared]);
  assert.deepEqual([await beside(x.t), await beside(x.all)], [['Read directions aloud.'], ['Moved to table 2.']]);
  await rejects(call(x.all, 'show_note_while_grading($1, true)', [mine]), '42501');
  // Only its author deletes it, and it's gone.
  await rejects(call(x.t, 'delete_student_note($1)', [shared]), '42501');
  await call(x.helperOne, 'delete_student_note($1)', [shared]);
  await call(x.t, 'delete_student_note($1)', [mine]);
  assert.equal((await s.owner('select count(*)::int as n from public.student_notes where id = any ($1)', [[mine, shared]]))[0].n, 0);
  const back = await call(x.t, "add_student_note($1, $2, 'Again', false, false, '2026-01-05T10:00:00Z')", [chem.courseId, ana]);
  assert.equal((await s.owner('select created_at from public.student_notes where id = $1', [back]))[0].created_at.toISOString(), '2026-01-05T10:00:00.000Z');
  await call(x.t, 'delete_student_note($1)', [back]);
  await rejects(call(x.t, "add_student_note($1, $2, '  ', false)", [chem.courseId, ana]), '22023');
});

test('questions students report reach the teachers who can fix them, for their own periods', async () => {
  const { chem } = x;
  for (const [i, student] of chem.students.entries()) {
    const [card] = await s.owner(`select i.id, i.attempt_id from public.attempt_items i join public.practice_attempts at on at.id = i.attempt_id
      where at.assignment_id = $1 and at.student_id = $2 limit 1`, [chem.work[i].practiceId, student]);
    await call(student, "report_question('practice', $1, $2, $3)", [card.attempt_id, card.id, `From period ${i + 1}`]);
  }
  const seen = async (who, dismissed = false) =>
    (await call(x[who], 'teacher_question_notes()')).filter((q) => q.dismissed === dismissed).flatMap((q) => q.notes.map((n) => n.body)).sort();
  const both = ['From period 1', 'From period 2'];
  assert.deepEqual([await seen('t'), await seen('all'), await seen('one')], [both, both, ['From period 1']]);
  for (const who of ['helperAll', 'helperOne', 'past', 'stranger']) assert.deepEqual(await seen(who), [], who);

  // Dismissing is for the class, and only for what they see.
  const ids = (await s.owner("select id from public.question_notes where body like 'From period _'")).map((r) => r.id);
  for (const who of ['helperAll', 'past', 'stranger']) await call(x[who], 'dismiss_question_notes($1, true)', [ids]);
  assert.deepEqual(await seen('t'), both);
  await call(x.one, 'dismiss_question_notes($1, true)', [ids]);
  assert.deepEqual([await seen('t'), await seen('t', true)], [['From period 2'], ['From period 1']]);
  await call(x.t, 'dismiss_question_notes($1, false)', [ids]);
  assert.deepEqual(await seen('all'), both);
});

test('groups and who gets it: co-teachers for their periods, and deleting groups takes every period', async () => {
  const { chem } = x;
  const [p1, p2] = chem.periods.map((p) => p.id);
  const [ana, ben] = chem.students;
  const without = async (id) => (await s.owner('select student_id from public.work_not_given where assignment_id = $1', [id])).map((r) => r.student_id);
  const give = (uid, i, on) => call(uid, "change_who_gets_it('handin', $1, $2::uuid[], $3)", [chem.extras[i], [chem.students[i]], on]);
  assert.deepEqual([await without(chem.extras[0]), await without(chem.extras[1])], [[ana], [ben]]);
  await give(x.one, 0, true);
  assert.deepEqual(await without(chem.extras[0]), []);
  await give(x.one, 0, false);
  for (const [who, i] of [['one', 1], ['helperAll', 0], ['helperOne', 0], ['past', 0], ['stranger', 0]]) await rejects(give(x[who], i, true), '42501');

  // Their period's groups; the class's other period's stay out of reach.
  const names = async (uid) => (await s.as(uid, 'select name from public.student_groups where set_id = $1 order by name', [chem.tables])).map((r) => r.name);
  assert.deepEqual([await names(x.all), await names(x.one)], [['Table of Period 1', 'Table of Period 2'], ['Table of Period 1']]);
  // Helpers look, for their periods.
  assert.deepEqual([await names(x.helperAll), await names(x.helperOne), await names(x.stranger)], [['Table of Period 1', 'Table of Period 2'], ['Table of Period 1'], []]);
  assert.deepEqual((await s.as(x.helperOne, 'select m.student_id from public.student_group_members m join public.student_groups g on g.id = m.group_id where g.set_id = $1', [chem.tables])).map((r) => r.student_id), [ana]);
  const save = (uid, period, name, student) => call(uid, 'save_groups($1, $2, $3::jsonb)', [chem.tables, period, JSON.stringify([{ id: null, name, students: [student] }])]);
  await save(x.one, p1, 'Window table', ana);
  assert.deepEqual(await names(x.t), ['Table of Period 2', 'Window table']);
  await save(x.one, p1, 'Table of Period 1', ana);
  await rejects(save(x.one, p2, 'No', ben), '42501');
  await rejects(save(x.helperAll, p1, 'No', ana), '42501');
  await rejects(call(x.one, 'set_keep_apart($1, $2, $3, false)', [chem.courseId, ana, ben]), '42501');
  await rejects(call(x.helperAll, 'set_keep_apart($1, $2, $3, false)', [chem.courseId, ana, ben]), '42501');
  await rejects(call(x.helperAll, "save_group_set($1, $2, 'No', 'tables', true, null, null)", [chem.courseId, chem.tables]), '42501');
  for (const who of ['one', 'helperAll', 'stranger']) await rejects(call(x[who], 'delete_group_set($1)', [chem.tables]), '42501');
  const mine = await call(x.all, "save_group_set($1, null, 'Helpers', 'list', false, null, null)", [chem.courseId]);
  await call(x.all, 'delete_group_set($1)', [mine]);
});

test('Admin > People lists the classes a teacher helps with, and only their periods', async () => {
  const teaches = async (who) => (await call(admin, 'admin_person($1)', [who])).teaches.filter((c) => c.class !== 'Biology').map((c) => [c.class, c.periods]);
  assert.deepEqual(await teaches(x.helperOne), [['Chemistry', ['Period 1']]]);
  assert.deepEqual((await teaches(x.all)).map(([name, p]) => [name, p.length]), [['Chemistry', 2]]);
  assert.deepEqual(await teaches(x.past), []);
  const [{ email }] = await s.owner('select email from auth.users where id = $1', [x.one]);
  const [row] = (await call(admin, 'admin_people($1, null, 10, 0)', [email])).people;
  assert.deepEqual([row.id, row.names, row.classes], [x.one, ['Chemistry'], 1]);
});

test('who is grading what right now', async () => {
  const { chem } = x;
  const [ana, ben] = chem.students;
  const open = (uid, who) => call(uid, 'grading_open($1, $2)', [chem.handInItem, who]);
  assert.deepEqual(await open(x.t, ana), []);
  assert.deepEqual((await open(x.one, ana)).map((r) => r.student_id), [ana]);
  await open(x.t, ben);
  assert.deepEqual(await open(x.one, ana), [], 'a student of another period isn\'t named');
  assert.deepEqual((await open(x.all, ana)).map((r) => r.student_id).sort(), [ana, ben].sort());
  await open(x.t, null);
  assert.deepEqual((await open(x.all, ana)).map((r) => r.student_id), [ana]);
  await s.owner("update public.grading_now set seen_at = now() - interval '2 minutes'");
  assert.deepEqual(await open(x.all, ana), []);
  for (const who of [x.past, x.stranger, ana]) await rejects(open(who, ana), '42501');
  await rejects(open(x.one, ben), '42501');
});

// ---------------------------------------------------------------------------
// The school office moves a class (20271025120000, docs/admin-pages-design.md §7).
// The owner on its rows stays, and must not be able to see or do anything there.
// ---------------------------------------------------------------------------

test('moving a class: the new teacher gets all of it, and the old one nothing', async () => {
  const [from, to] = [await createTeacher(s, admin), await createTeacher(s, admin)];
  const chem = await classOf(from, 'Moved');
  const kept = await classOf(from, 'Kept');
  // One of the kept class's skills is used in the moved class, and the other way round.
  await call(from, 'share_skill($1, $2, null)', [kept.skill.objectiveId, chem.courseId]);
  await call(from, 'share_skill($1, $2, null)', [chem.skill.objectiveId, kept.courseId]);
  const before = await everything(from, { testStudent: true });
  const keptBefore = await call(from, 'class_grade_setup($1)', [kept.courseId]).catch(() => null);

  const batch = await call(admin, 'admin_move_classes($1::uuid[], $2)', [[chem.courseId], to]);
  const rows = await s.owner('select r.kind, r.id, r.course_id from private.refs r where r.teacher_id = $1', [from]);
  const elsewhere = new Set(rows.filter((r) => r.course_id !== chem.courseId).map((r) => r.id));
  const moved = rows.filter((r) => r.course_id === chem.courseId && !elsewhere.has(r.id));
  // The Test students too.
  const students = (await s.owner('select student_id from public.class_enrollments where class_id = any ($1)', [chem.periods.map((p) => p.id)])).map((r) => r.student_id);
  const gone = new Set([...moved.map((r) => r.id), ...students]);
  assert.ok(gone.size > 60, `${gone.size}`);

  // Reading: not one of its ids comes back, from any table or view, and what's kept is all there.
  const after = await everything(from, { testStudent: true });
  // They keep a copy of its units and questions, in an archived class of their own. What it was copied from is only ids.
  const [copy] = await s.owner('select g.copy_id as id, k.course_id, co.name, co.archived_at from public.classes_given_away g join public.class_copies k on k.id = g.copy_id join public.courses co on co.id = k.course_id where g.course_id = $1', [chem.courseId]);
  assert.ok(copy.archived_at && copy.name.endsWith(' (copy)'), copy.name);
  assert.ok(after.class_copy_items.length > 10);
  delete after.class_copies;
  delete after.class_copy_items;
  const inCopy = new Set([copy.course_id, ...(await s.owner('select target_id as id from public.class_copy_items where copy_id = $1 and not kept', [copy.id])).map((r) => r.id),
    ...(await s.owner("select q.id from public.video_questions q join public.class_copy_items i on i.target_id = q.video_id and i.kind = 'video' where i.copy_id = $1", [copy.id])).map((r) => r.id)]);
  const ofCopy = (r) => (r.match(UUID) ?? []).some((id) => inCopy.has(id));
  assert.ok(after.questions.filter(ofCopy).length >= 10);
  const has = (r) => (r.match(UUID) ?? []).some((id) => gone.has(id));
  assert.deepEqual(Object.entries(after).flatMap(([name, list]) => list.filter((r) => has(r) && !elsewhere.has(JSON.parse(r).id)).map((r) => `${name}: ${r.slice(0, 220)}`)), []);
  // The skill both classes use stays in the one they kept, to use and not to change.
  assert.ok(after.learning_objectives.some((r) => JSON.parse(r).id === chem.skill.objectiveId));
  await rejects(call(from, "update_objective($1, null, 'Still mine', null)", [chem.skill.objectiveId]), '42501');
  for (const [name, list] of Object.entries(before)) {
    if (!after[name]) continue;
    after[name] = after[name].filter((r) => !ofCopy(r));
    const expected = list.filter((r) => !has(r) || (name === 'learning_objectives' && elsewhere.has(JSON.parse(r).id))).sort();
    assert.deepEqual(after[name].filter((r) => expected.length === 0 || !expected.includes(r)), name === 'class_staff' ? after[name].filter((r) => !expected.includes(r)) : [], `${name}: nothing new`);
    assert.deepEqual(expected.filter((r) => !after[name].includes(r)), [], `${name}: nothing of theirs is missing`);
  }

  // Doing: refused for every id, at every level, alone or beside their own.
  const claims = JSON.stringify({ sub: from, role: 'authenticated' });
  for (const id of gone) {
    for (const given of [[id], [kept.courseId, id]]) {
      const run = s.owner("select private.act_teacher('see', $1::jsonb) from set_config('request.jwt.claims', $2, true) c, set_config('request.jwt.claim.sub', $3, true) d", [JSON.stringify(given), claims, from]);
      await assert.rejects(run, (e) => e.code === '42501', id);
    }
  }
  for (const [sql, params] of [
    ['class_grade_setup($1)', [chem.courseId]], ['get_assessment_live($1)', [chem.quiz]], ['create_unit($1, $2)', [chem.courseId, 'x']], ['archive_class($1)', [chem.periods[0].id]],
    ['syllabus_of($1)', [chem.courseId]], ['class_teachers($1)', [chem.courseId]], ['set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: chem.handInItem, student_id: chem.students[0], score: 1 }])]],
    ["start_course_import($1, 'x.imscc', 10, 'imscc')", [chem.courseId]], ["share_rubric($1, 'school', null)", [chem.rubric]]]) {
    const out = await call(from, sql, params).catch((e) => e);
    assert.ok(out === null || out?.code === '42501' || out?.code === '42883', `${sql}: ${out?.code ?? JSON.stringify(out)}`);
  }
  assert.equal(await call(from, 'class_access($1)', [chem.courseId]), null);
  // Whole-teacher reads: Home, News, posts, emails.
  const reads = await s.owner(`select p.proname as name, p.pronargs - p.pronargdefaults as needs from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('teacher_day', 'teacher_news_events', 'work_to_grade', 'teacher_class_posts', 'my_shared_classes')`);
  for (const f of reads.filter((r) => Number(r.needs) === 0)) {
    const text = JSON.stringify(await s.as(from, `select to_jsonb(r) as r from public.${f.name}() r`));
    assert.deepEqual((text.match(UUID) ?? []).filter((id) => gone.has(id)), [], f.name);
  }
  assert.deepEqual(await call(from, 'class_grade_setup($1)', [kept.courseId]).catch(() => null), keptBefore, 'the class they kept');

  // The new teacher: the main teacher, with everything in it.
  assert.equal((await call(to, 'class_access($1)', [chem.courseId])).role, 'main');
  assert.deepEqual((await call(to, 'class_teachers($1)', [chem.courseId])).map((p) => [p.teacher_id, p.role]), [[to, 'main']]);
  const theirs = await everything(to, { testStudent: true });
  for (const name of ['activities', 'assessment_attempts', 'hand_in_versions', 'grade_marks', 'questions', 'classes', 'units', 'class_enrollments']) {
    const want = before[name].filter(has).length;
    assert.ok(want > 0 && theirs[name].filter(has).length === want, `${name}: ${theirs[name].filter(has).length} of ${want}`);
  }
  // Home says "is now yours" (not "added you") until it's dismissed; News tells them both.
  assert.ok((await call(to, 'my_shared_classes()')).some((c) => c.course_id === chem.courseId && c.told));
  const [now] = await call(to, 'my_moved_classes()');
  // Three more are in the class: the one kept apart, and those who weren’t left out.
  assert.deepEqual([now.course_id, now.students, now.periods.length], [chem.courseId, chem.students.length + 3, chem.periods.length]);
  assert.deepEqual(await call(from, 'my_moved_classes()'), []);
  const news = async (who) => (await call(who, 'teacher_news_events()')).moves.map((m) => [m.id, m.got, m.course_id]);
  assert.deepEqual(await news(to), [[now.id, true, chem.courseId]]);
  assert.deepEqual(await news(from), [[now.id, false, null]]);
  await call(from, 'set_moves_seen($1::bigint[], true)', [[now.id]]);
  assert.equal((await call(to, 'my_moved_classes()')).length, 1, 'only the new teacher can dismiss it');
  await call(to, 'set_moves_seen($1::bigint[], true)', [[now.id]]);
  assert.deepEqual(await call(to, 'my_moved_classes()'), []);
  await call(to, 'set_moves_seen($1::bigint[], false)', [[now.id]]);
  assert.equal((await call(to, 'my_moved_classes()')).length, 1);
  await call(to, 'set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: chem.handInItem, student_id: chem.students[0], note: 'From the new teacher' }])]);
  await call(to, "update_objective($1, null, 'Changed by the new teacher', null)", [chem.skill.objectiveId]);
  // Students see the new name, and only that one.
  assert.deepEqual((await s.as(chem.students[0], 'select name from public.my_class_teachers()')).map((r) => r.name), (await s.owner('select display_name as name from public.profiles where id = $1', [to])).map((r) => r.name));
  // The new teacher can't bring the old one back; the office can.
  await rejects(call(to, 'hand_over_class($1, $2)', [chem.courseId, from]), '42501');
  await rejects(add(to, chem.courseId, from, 'helper'), '22023', /school office/);

  // Undo: exactly as it was, but for what the new teacher did.
  await call(admin, 'admin_undo_move($1)', [batch]);
  await rejects(call(admin, 'admin_undo_move($1)', [batch]), '22023', /already undone/);
  assert.deepEqual(await s.owner('select 1 from public.courses where id = $1', [copy.course_id]), [], 'the copy goes too');
  const back = await everything(from, { testStudent: true });
  for (const [name, list] of Object.entries(before)) assert.equal(back[name].filter((r) => (r.match(UUID) ?? []).some((id) => gone.has(id))).length >= list.filter(has).length, true, name);
  assert.equal(await call(to, 'class_access($1)', [chem.courseId]), null);
  assert.deepEqual([await news(to), await news(from), await call(to, 'my_moved_classes()')], [[], [], []]);
});

test('moving a class: who may, when, and more than once', async () => {
  const [a, b, c] = [await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin)];
  const [one1, two] = [await createCourse(s, a, 'Algebra', ['Period 1']), await createCourse(s, a, 'Geometry', ['Period 2'])];
  const move = (who, courses, to) => call(who, 'admin_move_classes($1::uuid[], $2)', [courses, to]);
  const main = async (id) => (await s.owner('select private.main_teacher($1) as r', [id]))[0].r;
  await rejects(move(a, [one1.courseId], b), '42501');
  await rejects(move(admin, [], b), '22023', /at least one class/);
  await rejects(move(admin, [one1.courseId], a), '22023', /already has Algebra/);
  await rejects(move(admin, [one1.courseId], await createUser(s, 'kid')), '22023', /choose a teacher/);
  await rejects(move(admin, [one1.courseId, crypto.randomUUID()], b), '42501');
  await call(admin, 'admin_set_sign_in($1, false)', [c]);
  await rejects(move(admin, [one1.courseId], c), '22023', /sign-in is off/);
  assert.equal((await call(admin, 'admin_teachers()')).some((t) => t.id === c), false);
  await call(admin, 'admin_set_sign_in($1, true)', [c]);

  // Two at once; a co-teacher stays; b had a helper's place in one.
  await add(a, one1.courseId, b, 'helper');
  await add(a, one1.courseId, x.stranger, 'co_teacher');
  const first = await move(admin, [one1.courseId, two.courseId], b);
  assert.equal(await main(one1.courseId), b);
  assert.deepEqual((await call(b, 'class_teachers($1)', [one1.courseId])).map((p) => p.teacher_id), [b, x.stranger]);
  // On to a third teacher: the second is out, and the first stays out.
  await move(admin, [one1.courseId], c);
  assert.equal(await call(b, 'class_access($1)', [one1.courseId]), null);
  assert.equal(await call(a, 'class_access($1)', [one1.courseId]), null);
  await rejects(call(admin, 'admin_undo_move($1)', [first]), '22023', /different teacher since then/);
  assert.equal(await main(two.courseId), b, 'an undo that stops changes nothing');
  // Home again.
  await move(admin, [one1.courseId], a);
  assert.equal((await call(a, 'class_access($1)', [one1.courseId])).role, 'main');
  assert.deepEqual(await s.owner('select 1 from public.classes_given_away where course_id = $1', [one1.courseId]), []);

  // The list, and a person's page, name the teacher a class has now.
  const list = await call(admin, 'admin_classes(null, $1, null, 50)', ['geometry']);
  assert.deepEqual(list.classes.filter((k) => k.id === two.courseId).map((k) => [k.teacher_id, k.periods, k.students, k.teacher_off, k.test]), [[b, ['Period 2'], 0, false, null]]);
  assert.ok((await call(admin, 'admin_classes(null, null, $1, 50)', [b])).classes.every((k) => k.teacher_id === b));
  assert.deepEqual((await call(admin, 'admin_person($1)', [b])).teaches.map((k) => k.class), ['Geometry']);
  assert.deepEqual((await call(admin, 'admin_person($1)', [a])).teaches.map((k) => k.class), ['Algebra']);
  assert.deepEqual((({ classes, students }) => ({ classes, students }))((await call(admin, 'admin_teachers()')).find((t) => t.id === b)), { classes: 1, students: 0 });
  // A class whose teacher can't sign in is in the banner, wherever the list is.
  await call(admin, 'admin_set_sign_in($1, false)', [b]);
  assert.deepEqual((await call(admin, 'admin_classes(null, $1, null, 50)', ['no such class'])).need_teacher.filter((k) => k.teacher_id === b).map((k) => k.name), ['Geometry']);
  await call(admin, 'admin_set_sign_in($1, true)', [b]);
  await rejects(call(a, 'admin_classes()'), '42501');
  await rejects(call(a, 'admin_teachers()'), '42501');
});

test('moving a class: not while a period is taking a test', async () => {
  const [a, b] = [await createTeacher(s, admin), await createTeacher(s, admin)];
  const chem = await classOf(a, 'Testing');
  const quiz = await call(a, "create_test($1, $2, 'Unit 5 test', 'test')", [chem.courseId, chem.unit]);
  await call(a, 'set_test_items($1, $2::jsonb)', [quiz, JSON.stringify([{ kind: 'question', question_id: chem.picked, points: 1 }])]);
  await call(a, 'publish_test($1)', [quiz]);
  const period = await call(a, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'after_close', false)", [quiz, chem.periods[0].id]);
  const attempt = (await call(chem.students[0], 'start_assessment_attempt($1)', [period])).attempt_id;
  const [row] = (await call(admin, 'admin_classes(null, $1, null, 50)', ['testing'])).classes;
  assert.deepEqual([row.test.period, row.test.title], ['Period 1', 'Unit 5 test']);
  await rejects(call(admin, 'admin_move_classes($1::uuid[], $2)', [[chem.courseId], b]), '55000', /taking a test right now/);
  await call(chem.students[0], 'submit_assessment_attempt($1)', [attempt]);
  await call(admin, 'admin_move_classes($1::uuid[], $2)', [[chem.courseId], b]);
});

test('a hand-in score\'s history says who made each change', async () => {
  const { chem } = x;
  const [ana] = chem.students;
  const { version } = chem.work[0];
  const give = (uid, total) => s.as(uid, "select public.grade_hand_in($1, '[]'::jsonb, '[]'::jsonb, $2, '')", [version, total]);
  await s.owner('delete from public.hand_in_grades where version_id = $1', [version]);
  await s.owner('delete from public.hand_in_score_log where version_id = $1', [version]);
  const history = async (uid) => (await call(uid, 'hand_in_history($1)', [version])).map((l) => [l.id, l.total === null ? null : Number(l.total)]);
  assert.deepEqual(await history(x.t), []);
  await give(x.one, 1);
  await give(x.one, 2);
  assert.deepEqual(await history(x.t), [[x.one, 2]], 'one person\'s changes close together are one line');
  await give(x.t, 3);
  await give(x.t, null);
  await give(x.one, 1);
  assert.deepEqual(await history(x.one), [[x.one, 2], [x.t, null], [x.one, 1]]);
  // Scored before there was a history: the score is its first line.
  await s.owner('delete from public.hand_in_score_log where version_id = $1', [version]);
  assert.deepEqual(await history(x.t), [[x.one, 1]]);
  await give(x.t, 2);
  assert.deepEqual(await history(x.t), [[x.one, 1], [x.t, 2]]);
  for (const who of [x.past, x.stranger, ana]) await rejects(history(who), '42501');
  await rejects(s.as(x.t, 'select * from public.hand_in_score_log'), '42501');
});

test('a class\'s school year: who asks counts, not whose class it is', async () => {
  const boss = await createTeacher(s, admin);
  const helped = await createTeacher(s, admin);
  const c = await createCourse(s, boss, 'Marine Science', ['Period 1'], '2026-27');
  await add(boss, c.courseId, helped, 'co_teacher');
  const change = (uid, name, year) => s.as(uid, "select public.update_course($1, $2, 'biology', $3)", [c.courseId, name, year]);
  const is = async () => (await s.owner('select name, school_year from public.courses where id = $1', [c.courseId]))[0];
  const makeAdmin = (uid) => s.owner("insert into public.user_roles (user_id, role) values ($1, 'admin')", [uid]);
  // The class's main teacher is an admin; the co-teacher isn't.
  await makeAdmin(boss);
  await rejects(change(helped, 'Marine Science', '2027-28'), '42501', /admin chooses/);
  await change(helped, 'Oceans', '2026-27');
  assert.deepEqual(await is(), { name: 'Oceans', school_year: '2026-27' });
  await change(boss, 'Oceans', '2027-28');
  assert.equal((await is()).school_year, '2027-28');
  // The other way around: a co-teacher who is an admin, in a class of someone who isn't.
  const plain = await createCourse(s, helped, 'Geology', ['Period 1'], '2026-27');
  await add(helped, plain.courseId, boss, 'co_teacher');
  await rejects(s.as(helped, "select public.update_course($1, 'Geology', 'biology', '2027-28')", [plain.courseId]), '42501', /admin chooses/);
  await s.as(boss, "select public.update_course($1, 'Geology', 'biology', '2027-28')", [plain.courseId]);
});

test('who has seen class news: each teacher\'s own switch, and only their periods\' students', async () => {
  const { chem } = x;
  const [p1] = chem.periods.map((p) => p.id);
  const periods = async (uid) => (await call(uid, 'class_post_unseen($1)', [chem.post])).map((p) => p.class_id);
  const count = async (uid) => (await call(uid, 'teacher_class_posts()')).posts.find((p) => p.id === chem.post).students;
  await call(x.t, 'set_show_seen(true)');
  await rejects(periods(x.one), '42501');
  await call(x.one, 'set_show_seen(true)');
  await call(x.t, 'set_show_seen(false)');
  assert.deepEqual(await periods(x.one), [p1]);
  await rejects(periods(x.t), '42501');
  await call(x.t, 'set_show_seen(true)');
  assert.equal((await periods(x.t)).length, 2);
  const inPeriods = async (ids) => (await s.owner("select count(distinct student_id)::int as n from public.class_enrollments where class_id = any ($1::uuid[]) and status = 'active' and not private.is_test_student(student_id)", [ids]))[0].n;
  assert.deepEqual([await count(x.t), await count(x.one)], [await inPeriods(chem.periods.map((p) => p.id)), await inPeriods([p1])]);
});

test('teachers to add: the email is there only when two have the same name', async () => {
  const [me, a, b, c] = [await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin), await createTeacher(s, admin)];
  const tag = crypto.randomUUID().slice(0, 6);
  for (const [id, name] of [[me, `Me ${tag}`], [a, `Sam Lee ${tag}`], [b, `sam  lee ${tag} `], [c, `Sam Leeds ${tag}`]]) await s.owner('update public.profiles set display_name = $2 where id = $1', [id, name]);
  const people = new Map((await s.as(me, 'select * from public.other_teachers()')).map((r) => [r.id, r.email]));
  const email = async (id) => (await s.owner('select lower(email) as e from auth.users where id = $1', [id]))[0].e;
  assert.deepEqual([people.get(a), people.get(b), people.get(c)], [await email(a), await email(b), null]);
  assert.equal(people.has(me), false);
  // Someone with my name: theirs shows, so I don't take them for me.
  assert.equal(new Map((await s.as(a, 'select * from public.other_teachers()')).map((r) => [r.id, r.email])).get(b), await email(b));
});
