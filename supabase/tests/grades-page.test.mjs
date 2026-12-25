// The Grades page for students and observers (docs/grades-page-design.md;
// migration 20270601120000): what comes with a grade, how the class did on a
// score, and that an observer gets exactly what the student does. Run as the
// real roles.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver, practice } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('grades-page');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const at = (ms) => new Date(Date.now() + ms).toISOString();
const hour = 3600_000;
const page = async (uid, course) => (await one(uid, 'select public.my_grades_page($1) as r', [course])).r;
const compare = async (uid, course, activity) => (await one(uid, 'select public.my_score_comparison($1, $2) as r', [course, activity])).r;
const watched = async (uid, student, course) => (await one(uid, 'select public.observer_grades_page($1, $2) as r', [student, course])).r;
const watchedScore = async (uid, student, course, activity) =>
  (await one(uid, 'select public.observer_score_comparison($1, $2, $3) as r', [student, course, activity])).r;

async function observe(student, label = 'observer') {
  const id = await createUser(s, label);
  await linkObserver(s, id, student);
  return id;
}

/** A class of two periods with a published quiz, open now, whose scores show at once (or as `release`). */
async function setup(release = 'on_submit') {
  const t = await createTeacher(s, admin);
  const c = await createCourse(s, t, 'Chem', ['P1', 'P2']);
  const [p1, p2] = c.periods;
  const quiz = (await one(t, "select public.create_test($1, null, 'Quiz', 'quiz') as id", [c.courseId])).id;
  const qs = [];
  for (let i = 0; i < 10; i += 1) {
    qs.push((await one(t, 'select public.create_test_question($1, null, $2, $3, 1, null, 1) as id', [quiz, `Q${i}`, ['Right', 'W1', 'W2', 'W3']])).id);
  }
  await s.as(t, 'select public.publish_test($1)', [quiz]);
  const assign = async (p) => (await one(t, "select public.assign_test($1, $2, $3, $4, true, '{}', $5, false) as id", [quiz, p.id, at(-hour), at(24 * hour), release])).id;
  const [a1, a2] = [await assign(p1), await assign(p2)];
  const activity = (await s.owner('select id from public.activities where assessment_id = $1', [quiz]))[0].id;
  /** Takes the quiz with `right` of 10 right. */
  const sit = async (student, aa, right) => {
    const { r } = await one(student, 'select public.start_assessment_attempt($1) as r', [aa]);
    for (const [i, q] of qs.entries()) {
      const [{ id }] = await s.owner(
        `select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
          where ch.question_id = $1 and (ch.id = k.correct_choice_id) = $2 order by ch.position limit 1`, [q, i < right]);
      await s.as(student, 'select public.save_assessment_answer($1, $2, $3, false)', [r.attempt_id, q, id]);
    }
    await s.as(student, 'select public.submit_assessment_attempt($1)', [r.attempt_id]);
    return r.attempt_id;
  };
  return { t, c, course: c.courseId, p1, p2, quiz, a1, a2, activity, sit };
}

test('what a score counts as is the same here as on the page (lib/class-grade.ts)', async () => {
  const cases = JSON.parse(readFileSync(new URL('./fixtures/score-cases.json', import.meta.url), 'utf8'));
  assert.ok(cases.length > 100);
  for (const c of cases) {
    const [{ v }] = await s.owner('select private.score_that_counts($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)::float as v', [
      c.status, c.grade, c.score, c.late, c.policy, c.filled, c.curve, c.over, c.set, c.mark, c.markPercent, c.markOver]);
    assert.equal(v, c.counts, JSON.stringify(c));
  }
});

test('how the class did: ten shared scores from every period, five numbers, no one else\'s score', async () => {
  const x = await setup();
  const students = [];
  // 1 to 9 right, across both periods.
  for (let i = 1; i <= 9; i += 1) {
    const p = i % 2 ? x.p1 : x.p2;
    const id = await enrollStudent(s, p.code, `s${i}`);
    students.push(id);
    await x.sit(id, i % 2 ? x.a1 : x.a2, i);
  }
  assert.deepEqual(await compare(students[0], x.course, x.activity), { state: 'few' }, 'nine is too few, and it says no number');
  // One who never took it adds nothing.
  const away = await enrollStudent(s, x.p1.code, 'away');
  assert.deepEqual(await compare(away, x.course, x.activity), { state: 'none' }, 'and gets nothing');
  const last = await enrollStudent(s, x.p1.code, 'last');
  await x.sit(last, x.a1, 10);
  const shown = await compare(students[0], x.course, x.activity);
  assert.deepEqual(shown, { state: 'shown', count: 10, low: 10, q1: 32.5, middle: 55, q3: 77.5, high: 100 });
  assert.deepEqual(await compare(last, x.course, x.activity), shown, 'the same for everyone');

  // A curve moves it as it moves the grade; a typed score replaces one.
  await s.as(x.t, "select public.set_score_changes($1, 'curve', $2::jsonb)", [x.activity, JSON.stringify([{ student_id: students[0], percent: 5, allow_over: false }])]);
  assert.equal((await compare(last, x.course, x.activity)).low, 15);

  // The teacher's switch.
  await rejects(s.as(students[0], 'select public.set_score_comparison($1, false)', [x.course]), '42501');
  await rejects(s.as(await createTeacher(s, admin), 'select public.set_score_comparison($1, false)', [x.course]), '42501');
  assert.equal((await page(last, x.course)).comparisons, true, 'on to start with');
  await s.as(x.t, 'select public.set_score_comparison($1, false)', [x.course]);
  assert.deepEqual(await compare(last, x.course, x.activity), { state: 'off' });
  assert.equal((await page(last, x.course)).comparisons, false);
  await s.as(x.t, 'select public.set_score_comparison($1, true)', [x.course]);

  // Someone who leaves the class isn't counted, and can't ask.
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, last]);
  await rejects(compare(last, x.course, x.activity), '42501');
  assert.deepEqual(await compare(students[0], x.course, x.activity), { state: 'few' });
});

test('how the class did: never the Test student, a hidden score, or another class', async () => {
  const x = await setup();
  const students = [];
  for (let i = 1; i <= 9; i += 1) {
    const id = await enrollStudent(s, x.p1.code, `s${i}`);
    students.push(id);
    await x.sit(id, x.a1, 5);
  }
  // The Test student is the tenth to take it, and still isn't counted.
  await s.as(x.t, 'select public.open_test_student($1)', [x.p1.id]);
  const [{ student_id: tester }] = await s.owner('select student_id from public.test_students where teacher_id = $1', [x.t]);
  await x.sit(tester, x.a1, 0);
  assert.deepEqual(await compare(students[0], x.course, x.activity), { state: 'few' });
  const tenth = await enrollStudent(s, x.p1.code, 's10');
  await x.sit(tenth, x.a1, 6);
  assert.deepEqual([(await compare(tenth, x.course, x.activity)).count, (await compare(tenth, x.course, x.activity)).low], [10, 50]);

  // Hidden scores: nobody has one to compare.
  await s.as(x.t, 'select public.set_scores_hidden($1, $2, true)', [x.activity, x.p1.id]);
  assert.deepEqual(await compare(tenth, x.course, x.activity), { state: 'none' });

  // Another class's item, or a class they aren't in.
  const y = await setup();
  assert.deepEqual(await compare(tenth, x.course, y.activity), { state: 'none' });
  await rejects(compare(tenth, y.course, y.activity), '42501');
  await rejects(compare(x.t, x.course, x.activity), '42501');
});

test('when things happened: nothing says that a score not shared yet is there', async () => {
  const x = await setup('manual');
  const a = await enrollStudent(s, x.p1.code, 'ana');
  await x.sit(a, x.a1, 7);
  let r = await page(a, x.course);
  assert.equal(r.items.find((i) => i.item_id === x.a1).status, 'score_hidden');
  assert.ok(r.times[x.a1].handed_at, 'they know they handed it in');
  await s.as(x.t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: x.activity, student_id: a, set: 90 }])]);
  r = await page(a, x.course);
  assert.deepEqual([r.times[x.a1].counted_at, r.times[x.a1].changed_at], [null, null]);
  await s.as(x.t, 'select public.release_test_results($1)', [x.a1]);
  r = await page(a, x.course);
  assert.ok(r.times[x.a1].counted_at >= r.times[x.a1].handed_at);
  assert.ok(r.times[x.a1].changed_at);
});

test('missing work: whether it can still be handed in, and the most it can earn', async () => {
  const x = await setup();
  const a = await enrollStudent(s, x.p1.code, 'ana');
  const work = (await one(x.t, 'select public.new_hand_in($1, null, null, $2) as id', [x.course, 'Write-up'])).id;
  const aid = (await one(x.t, 'select public.assign_hand_in($1, $2, $3, $4) as id', [work, x.p1.id, at(-hour), at(24 * hour)])).id;
  await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '9 days' where student_id = $1", [a]).catch(() => {});
  const due = (text) => s.owner(`update public.hand_in_assignments set opens_at = now() - interval '5 days', due_at = now() - interval '${text}' where id = $1`, [aid]);
  await due('30 minutes');
  const times = async () => (await page(a, x.course)).times[aid];
  const status = async () => (await page(a, x.course)).items.find((i) => i.item_id === aid)?.status;
  // Joined just now, so the due date has to be after that for it to be Missing.
  if ((await status()) !== 'missing') await s.owner("update public.hand_in_assignments set due_at = now() where id = $1", [aid]);
  assert.equal(await status(), 'missing');
  assert.deepEqual([(await times()).can_hand_in, (await times()).most], [true, 100], 'no late policy: a hand-in keeps its score');
  await s.owner(`insert into public.course_late_policy (course_id, teacher_id, missing_on, missing_percent, late_on, late_percent, late_interval, lowest_percent, applied_at)
                 values ($1, $2, true, 0, true, 10, 'day', 0, now())
                 on conflict (course_id) do update set late_on = true, late_percent = 10, late_interval = 'day', lowest_percent = 0, applied_at = now()`, [x.course, x.t]);
  assert.equal(Number((await times()).most), 90);
  await s.owner('update public.hand_in_assignments set closes_at = due_at where id = $1', [aid]);
  assert.deepEqual([(await times()).can_hand_in, (await times()).most], [false, null], 'closed');
});

test('practice: skills proficient so far, and when it was finished', async () => {
  const x = await setup();
  const a = await enrollStudent(s, x.p1.code, 'ana');
  const [k1, k2] = [await createObjective(s, x.t, 12, 'One', x.course), await createObjective(s, x.t, 12, 'Two', x.course)];
  const both = await createAssignment(s, x.t, { reviewId: await createPublishedReview(s, x.t, [k1.objectiveId, k2.objectiveId], 'Both', x.course), classId: x.p1.id });
  const single = await createAssignment(s, x.t, { reviewId: await createPublishedReview(s, x.t, [k1.objectiveId], 'Single', x.course), classId: x.p1.id });
  await practice(s, a, single, 10);
  const { times } = await page(a, x.course);
  assert.deepEqual([times[single].skills, times[single].skills_done], [1, 1]);
  assert.ok(times[single].handed_at && times[single].counted_at);
  assert.deepEqual([times[both].skills, times[both].skills_done, times[both].handed_at], [2, 0, null]);
});

test('still to come: a test in a shown unit before it opens, once, and not one in a hidden unit', async () => {
  const x = await setup();
  const a = await enrollStudent(s, x.p1.code, 'ana');
  const later = async (unit) => {
    const id = (await one(x.t, "select public.create_test($1, $2, 'Final', 'test') as id", [x.course, unit])).id;
    await s.as(x.t, 'select public.create_test_question($1, null, $2, $3, 1, null, 50)', [id, 'Q', ['Right', 'W1', 'W2', 'W3']]);
    await s.as(x.t, 'select public.publish_test($1)', [id]);
    return (await one(x.t, "select public.assign_test($1, $2, $3, $4, true, '{}', 'manual', false) as id", [id, x.p1.id, at(200 * hour), at(224 * hour)])).id;
  };
  const shown = await later(null);
  const unit = (await one(x.t, "select public.create_unit($1, 'Secret') as id", [x.course])).id;
  const hidden = await later(unit);
  await s.as(x.t, 'select public.set_unit_visibility($1, true, null)', [unit]);
  const r = await page(a, x.course);
  assert.deepEqual(r.to_come.map((i) => [i.item_id, i.kind, Number(i.points), i.status]), [[shown, 'test', 50, 'not_started']]);
  assert.ok(!JSON.stringify(r).includes(hidden));
  assert.ok(!r.items.some((i) => i.item_id === shown));
});

test('an observer gets exactly what the student does, and only for a student they\'re linked to', async () => {
  const x = await setup('manual');
  const [a, b] = [await enrollStudent(s, x.p1.code, 'ana'), await enrollStudent(s, x.p1.code, 'ben')];
  await x.sit(a, x.a1, 7);
  const o = await observe(a);
  const same = async () => {
    const [mine, theirs] = [await page(a, x.course), await watched(o, a, x.course)];
    assert.deepEqual({ ...theirs, seen_at: null }, { ...mine, seen_at: null, hide_comparisons: false });
    return theirs;
  };
  const hidden = await same();
  assert.deepEqual([hidden.items[0].status, hidden.items[0].score_pct], ['score_hidden', null], 'not before the student');
  await s.as(x.t, 'select public.release_test_results($1)', [x.a1]);
  assert.equal(Number((await same()).items[0].score_pct), 70);
  assert.deepEqual(Object.keys((await one(o, 'select public.observer_class_grades($1) as r', [a])).r), [x.course]);
  assert.deepEqual(await watchedScore(o, a, x.course, x.activity), { state: 'few' });

  // Nobody else: another student, a stranger, the student's teacher, an observer of someone else.
  const other = await observe(b, 'other');
  for (const who of [b, await createUser(s, 'stranger'), x.t, other]) {
    assert.equal(await watched(who, a, x.course), null);
    assert.equal(await watchedScore(who, a, x.course, x.activity), null);
    assert.deepEqual((await one(who, 'select public.observer_class_grades($1) as r', [a])).r, {});
  }
  await rejects(s.as(o, 'select private.ask_as_student($1, $2, null)', [a, x.course]), '42501');
  // A class the student isn't in; and once the link goes, nothing.
  const y = await setup();
  assert.equal(await watched(o, a, y.course), null);
  await s.as(admin, 'select public.remove_parent_link($1, $2)', [o, a]);
  assert.equal(await watched(o, a, x.course), null);
  // An observer can't use the student's functions themselves.
  await rejects(page(o, x.course), '42501');
});

test('asking as the student ends with the function: afterwards the observer is still themselves', async () => {
  const x = await setup();
  const a = await enrollStudent(s, x.p1.code, 'ana');
  await x.sit(a, x.a1, 7);
  const o = await observe(a);
  await s.begin(o);
  try {
    await s.query('select public.observer_grades_page($1, $2)', [a, x.course]);
    await s.query('select public.observer_score_comparison($1, $2, $3)', [a, x.course, x.activity]);
    await s.query('select public.observer_class_grades($1)', [a]);
    const [{ uid }] = await s.query('select auth.uid() as uid');
    assert.equal(uid, o);
    assert.equal((await s.query('select 1 from public.assessment_attempts')).length, 0);
    assert.equal((await s.query('select 1 from public.class_enrollments')).length, 0);
  } finally {
    await s.rollback();
  }
});

test('an observer with two students gets each one\'s own', async () => {
  const x = await setup();
  const [a, b] = [await enrollStudent(s, x.p1.code, 'ana'), await enrollStudent(s, x.p2.code, 'ben')];
  await x.sit(a, x.a1, 9);
  await x.sit(b, x.a2, 4);
  const o = await observe(a);
  await linkObserver(s, o, b);
  assert.equal(Number((await watched(o, a, x.course)).items[0].score_pct), 90);
  assert.equal(Number((await watched(o, b, x.course)).items[0].score_pct), 40);
});

test('last looked, and hiding comparisons: each person\'s own', async () => {
  const x = await setup();
  const a = await enrollStudent(s, x.p1.code, 'ana');
  const o = await observe(a);
  assert.deepEqual([(await page(a, x.course)).seen_at, (await page(a, x.course)).hide_comparisons], [null, false]);
  await s.as(a, 'select public.mark_grades_seen($1)', [x.course]);
  assert.ok((await page(a, x.course)).seen_at);
  assert.equal((await watched(o, a, x.course)).seen_at, null, 'an observer isn\'t told when they looked');
  await rejects(s.as(o, 'select public.mark_grades_seen($1)', [x.course]), '42501');
  await s.as(a, 'select public.set_hide_comparisons(true)');
  assert.equal((await page(a, x.course)).hide_comparisons, true);
  assert.equal((await watched(o, a, x.course)).hide_comparisons, false);
  await s.as(o, 'select public.set_hide_comparisons(true)');
  await s.as(a, 'select public.set_hide_comparisons(false)');
  assert.deepEqual([(await page(a, x.course)).hide_comparisons, (await watched(o, a, x.course)).hide_comparisons], [false, true]);
  assert.equal((await s.as(a, 'select * from public.grade_page_views')).length, 1, 'only their own row');
  const y = await setup();
  await rejects(s.as(a, 'select public.mark_grades_seen($1)', [y.course]), '42501');
});

test('over time: what the teacher changed, never on a score not shared, and never before the share', async () => {
  const x = await setup('manual');
  const a = await enrollStudent(s, x.p1.code, 'ana');
  const b = await enrollStudent(s, x.p1.code, 'ben');
  await x.sit(a, x.a1, 7);
  await x.sit(b, x.a1, 2);
  const o = await observe(a);
  const change = (kind, student, percent) => s.as(x.t, 'select public.set_score_changes($1, $2, $3::jsonb)', [x.activity, kind, JSON.stringify([{ student_id: student, percent, allow_over: false }])]);
  await change('curve', a, 5);
  await change('curve', b, 9);
  const hidden = (await page(a, x.course)).history[x.a1];
  assert.ok(hidden.first_at, 'they know they handed it in');
  assert.deepEqual(hidden.log, [], 'nothing says there is a score');
  assert.deepEqual((await watched(o, a, x.course)).history[x.a1], hidden, 'an observer the same');

  await s.as(x.t, 'select public.release_test_results($1)', [x.a1]);
  let r = await page(a, x.course);
  const [line, ...rest] = r.history[x.a1].log;
  assert.deepEqual([line.kind, Number(line.value), rest.length], ['curve', 5, 0], 'only their own, and no name');
  assert.deepEqual(Object.keys(line).sort(), ['at', 'kind', 'value']);
  assert.equal(line.at, r.times[x.a1].counted_at, 'the first time they could see it');

  // After the share, the time it was made; a note isn't in it.
  await s.as(x.t, 'select public.set_grade_entries($1::jsonb)', [JSON.stringify([{ activity_id: x.activity, student_id: a, set: 90, note: '<p>Secret</p>' }])]);
  r = await page(a, x.course);
  assert.deepEqual(r.history[x.a1].log.map((l) => l.kind), ['curve', 'set']);
  assert.ok(r.history[x.a1].log[1].at > r.times[x.a1].counted_at);
  assert.deepEqual((await watched(o, a, x.course)).history, r.history);
  // Hidden again: gone again.
  await s.as(x.t, 'select public.set_scores_hidden($1, $2, true)', [x.activity, x.p1.id]);
  assert.deepEqual((await page(a, x.course)).history[x.a1].log, []);
});

test('over time: practice at its due date, and what missing work counts as', async () => {
  const x = await setup();
  const a = await enrollStudent(s, x.p1.code, 'ana');
  const { objectiveId } = await createObjective(s, x.t, 12, 'One', x.course);
  const work = await createAssignment(s, x.t, { reviewId: await createPublishedReview(s, x.t, [objectiveId], 'Single', x.course), classId: x.p1.id });
  await practice(s, a, work, 10);
  const r = await page(a, x.course);
  assert.equal(Number(r.history[work].at_due), 100);
  assert.deepEqual([Number(r.missing_percent), Boolean(r.joined_at), r.extra_at], [0, true, {}]);
});

test('every class at once: the student\'s own, and nobody else\'s', async () => {
  const [x, y] = [await setup(), await setup()];
  const a = await enrollStudent(s, x.p1.code, 'ana');
  await s.as(a, 'select public.join_class($1)', [y.p1.code]);
  await x.sit(a, x.a1, 7);
  const all = async (uid) => (await one(uid, 'select public.my_class_grades() as r')).r;
  const mine = await all(a);
  assert.deepEqual(Object.keys(mine).sort(), [x.course, y.course].sort());
  assert.deepEqual(mine[x.course], await page(a, x.course));
  assert.deepEqual(await all(await createUser(s, 'nobody')), {}, 'in no class');
  // A class they left, and an archived period.
  await s.as(y.t, 'select public.remove_student($1, $2)', [y.p1.id, a]);
  assert.deepEqual(Object.keys(await all(a)), [x.course]);
  // The Test student has only its own.
  await s.as(x.t, 'select public.open_test_student($1)', [x.p1.id]);
  const [{ student_id: tester }] = await s.owner('select student_id from public.test_students where teacher_id = $1', [x.t]);
  const theirs = await all(tester);
  assert.deepEqual(theirs[x.course].items.filter((i) => i.score_pct !== null), []);
  // A teacher or an observer is in no class: nothing, whoever they teach or follow.
  for (const who of [x.t, await observe(a)]) {
    const got = await all(who).catch((e) => { assert.equal(e.code, '42501'); return {}; });
    assert.deepEqual(got, {});
  }
});
