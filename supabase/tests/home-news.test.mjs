// Home, class news and the News list (docs/home-news-design.md; migration
// 20270620120000). Everything that limits a student, an observer or another
// teacher runs as them, and fails closed.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('home-news');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});

const at = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const call = async (uid, sql, params = []) => (await one(uid, `select public.${sql} as r`, params)).r;
const rejects = (promise, code) => assert.rejects(promise, (e) => (assert.equal(e.code, code, e.message), true));
const post = (uid, periods, { id = null, title = 'Bring goggles', body = '<p>Closed-toe shoes.</p>', when = 'now', on = null, shows = '7' } = {}) =>
  call(uid, 'save_class_post($1, $2, $3, $4::uuid[], $5, $6, $7)', [id, title, body, periods, when, on, shows]);
const news = async (uid) => await call(uid, 'my_class_news()');
const list = async (uid) => await call(uid, 'teacher_class_posts()');

async function triggersOff(tables, change) {
  for (const t of tables) await s.owner(`alter table public.${t} disable trigger user`);
  try {
    await change();
  } finally {
    for (const t of tables) await s.owner(`alter table public.${t} enable trigger user`);
  }
}

async function observer(...students) {
  const adult = await createUser(s, 'observer');
  for (const kid of students) await linkObserver(s, adult, kid);
  return adult;
}

/** Two classes: Chemistry (Periods 1 and 2) and Biology (Period 5); a student in each period. */
async function school() {
  const t = await createTeacher(s, admin);
  const chem = await createCourse(s, t, 'Chemistry', ['Period 1', 'Period 2']);
  const bio = await createCourse(s, t, 'Biology', ['Period 5']);
  const [p1, p2] = chem.periods;
  const [p5] = bio.periods;
  return { t, chem: chem.courseId, bio: bio.courseId, p1, p2, p5, ana: await enrollStudent(s, p1.code, 'ana'), ben: await enrollStudent(s, p2.code, 'ben'), cam: await enrollStudent(s, p5.code, 'cam') };
}

test('a post reaches the periods it is for, in one class or several, and nobody else', async () => {
  const x = await school();
  const id = await post(x.t, [x.p1.id, x.p5.id]);
  const [mine] = await news(x.ana);
  assert.deepEqual([mine.post_id, mine.title, mine.course, mine.seen, mine.showing], [id, 'Bring goggles', 'Chemistry', false, true]);
  assert.equal((await news(x.cam)).length, 1);
  assert.deepEqual(await news(x.ben), []);
  // Removed from the period: gone.
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.ana]);
  assert.deepEqual(await news(x.ana), []);
});

test('drafts and scheduled posts are the teacher\'s alone until their time', async () => {
  const x = await school();
  const draft = await post(x.t, [x.p1.id], { title: '', when: 'draft' });
  const later = await post(x.t, [x.p1.id], { title: 'Test Tuesday', when: 'later', on: at(2) });
  assert.deepEqual(await news(x.ana), []);
  assert.equal((await list(x.t)).posts.length, 2);
  await s.owner("update public.class_posts set appears_at = now() - interval '1 minute' where id = $1", [later]);
  assert.deepEqual((await news(x.ana)).map((p) => p.post_id), [later]);
  await post(x.t, [x.p1.id], { id: draft, title: 'Ready' });
  assert.equal((await news(x.ana)).length, 2);
});

test('what a post needs: a title, a period of your own, a time ahead; a showing post can\'t become a draft', async () => {
  const x = await school();
  const other = await createTeacher(s, admin);
  await rejects(post(x.t, [x.p1.id], { title: '  ' }), '22023');
  await rejects(post(x.t, []), '22023');
  await rejects(post(x.t, [x.p1.id], { when: 'later', on: at(-1) }), '22023');
  await rejects(post(x.t, [x.p1.id], { shows: '30' }), '22023');
  await rejects(post(x.t, [x.p1.id], { title: 'x'.repeat(201) }), '22023');
  await rejects(post(other, [x.p1.id]), '42501');
  await rejects(post(x.ana, [x.p1.id]), '42501');
  const id = await post(x.t, [x.p1.id]);
  await rejects(post(x.t, [x.p1.id], { id, when: 'draft' }), '22023');
  await rejects(post(other, [x.p1.id], { id, when: 'keep' }), '42501');
  await rejects(call(other, 'stop_class_post($1, true)', [id]), '42501');
  await rejects(call(other, 'delete_class_post($1)', [id]), '42501');
  await rejects(call(x.ana, 'delete_class_post($1)', [id]), '42501');
});

test('it leaves Home after its days, when stopped, or when the class moves on; it stays in the list', async () => {
  const x = await school();
  const day = await post(x.t, [x.p1.id], { title: 'A day', shows: '1' });
  await s.owner("update public.class_posts set ends_at = now() - interval '1 minute' where id = $1", [day]);
  const stopped = await post(x.t, [x.p1.id], { title: 'Stopped' });
  await call(x.t, 'stop_class_post($1, true)', [stopped]);
  const first = await call(x.t, "create_unit($1, 'Unit 1')", [x.chem]);
  const second = await call(x.t, "create_unit($1, 'Unit 2')", [x.chem]);
  await s.as(x.t, 'select public.set_current_unit($1, $2)', [x.chem, first]);
  const unit = await post(x.t, [x.p1.id, x.p5.id], { title: 'This unit', shows: 'unit' });
  const showing = async (uid) => Object.fromEntries((await news(uid)).map((p) => [p.title, p.showing]));
  assert.deepEqual(await showing(x.ana), { 'A day': false, Stopped: false, 'This unit': true });
  await s.as(x.t, 'select public.set_current_unit($1, $2)', [x.chem, second]);
  assert.equal((await showing(x.ana))['This unit'], false);
  assert.equal((await showing(x.cam))['This unit'], true, 'the other class is still in its unit');
  await call(x.t, 'stop_class_post($1, false)', [stopped]);
  assert.equal((await showing(x.ana)).Stopped, true);
  await call(x.t, 'delete_class_post($1)', [unit]);
  assert.equal((await news(x.ana)).length, 2);
});

test('seen: dismissing it, a change makes it new again, Undo; the count only while the switch is on, without the Test student', async () => {
  const x = await school();
  const id = await post(x.t, [x.p1.id, x.p2.id]);
  await s.as(x.t, 'select public.open_test_student($1)', [x.p1.id]);
  await call(x.ana, 'see_class_posts($1::uuid[])', [[id]]);
  await call(x.cam, 'see_class_posts($1::uuid[])', [[id]]);
  assert.equal((await s.owner('select count(*)::int as n from public.class_post_seen where post_id = $1', [id]))[0].n, 1, "a post that isn't theirs is skipped");
  assert.equal((await news(x.ana))[0].seen, true);

  let r = await list(x.t);
  assert.deepEqual([r.show_seen, r.posts[0].seen, r.posts[0].students], [false, null, null]);
  await rejects(call(x.t, 'class_post_unseen($1)', [id]), '42501');
  assert.deepEqual(await s.as(x.t, 'select * from public.class_post_seen'), [], 'the teacher never reads the rows');
  await call(x.t, 'set_show_seen(true)');
  r = await list(x.t);
  assert.deepEqual([r.posts[0].seen, r.posts[0].students], [1, 2]);
  assert.deepEqual((await call(x.t, 'class_post_unseen($1)', [id])).map((p) => [p.period, p.students.map((k) => k.id)]), [['Period 2', [x.ben]]]);
  await rejects(call(await createTeacher(s, admin), 'class_post_unseen($1)', [id]), '42501');

  // The same words: still seen. New words: new again.
  await post(x.t, [x.p1.id, x.p2.id], { id, when: 'keep' });
  assert.equal((await news(x.ana))[0].seen, true);
  await post(x.t, [x.p1.id, x.p2.id], { id, when: 'keep', title: 'Bring goggles and gloves' });
  assert.equal((await news(x.ana))[0].seen, false);
  await call(x.ana, 'see_class_posts($1::uuid[])', [[id]]);
  assert.equal((await news(x.ana))[0].seen, true);
  await call(x.ana, 'unsee_class_post($1)', [id]);
  assert.equal((await news(x.ana))[0].seen, false);
});

test('an observer sees each post once, with the students it is for; not other students\', and nothing once unlinked', async () => {
  const x = await school();
  await s.as(x.t, 'select 1');
  const both = await post(x.t, [x.p1.id, x.p5.id], { title: 'Both' });
  await post(x.t, [x.p2.id], { title: 'Ben only' });
  await post(x.t, [x.p1.id], { title: 'Not yet', when: 'later', on: at(1) });
  const adult = await observer(x.ana, x.cam);
  const seen = await call(adult, 'family_class_news()');
  assert.deepEqual(seen.map((p) => [p.post_id, p.students.map((k) => k.id).sort()]), [[both, [x.ana, x.cam].sort()]]);
  await rejects(call(x.ana, 'family_class_news()'), '42501');
  await s.owner('delete from public.parent_links where parent_id = $1', [adult]);
  assert.deepEqual(await call(adult, 'family_class_news()'), []);
});

test('files in a post open for its students and their observers once it appears', async () => {
  const x = await school();
  const file = crypto.randomUUID();
  await triggersOff(['content_files'], () =>
    s.owner("insert into public.content_files (id, teacher_id, path, name, mime, bytes, sha256) values ($1, $2, $3, 'map.pdf', 'application/pdf', 10, repeat('a', 64))", [file, x.t, `${x.t}/${file}.pdf`]));
  const body = `<p><a data-file="${file}" href="/files/${file}">Map</a></p>`;
  const [{ ids }] = await s.owner('select array(select private.content_file_ids($1)) as ids', [body]);
  if (!ids.includes(file)) assert.fail('the test\'s file link isn\'t one the app writes');
  const id = await post(x.t, [x.p1.id], { body, when: 'later', on: at(1) });
  const can = async (uid) => (await one(uid, 'select private.can_see_content_file($1) as ok', [file])).ok;
  const adult = await observer(x.ana);
  assert.deepEqual([await can(x.t), await can(x.ana), await can(adult)], [true, false, false]);
  await s.owner("update public.class_posts set appears_at = now() - interval '1 minute' where id = $1", [id]);
  assert.deepEqual([await can(x.ana), await can(adult), await can(x.ben)], [true, true, false]);
  await call(x.t, 'delete_class_post($1)', [id]);
  assert.equal(await can(x.ana), false);
});

test('News: read all, open one, and kinds turned off are each person\'s own', async () => {
  const x = await school();
  const mine = async (uid) => (await s.as(uid, 'select * from public.news_state'))[0];
  await call(x.ana, "open_news('new:1')");
  await call(x.ana, "open_news('new:2')");
  await call(x.ana, "open_news('new:1')");
  assert.deepEqual((await mine(x.ana)).opened, ['new:2', 'new:1']);
  await call(x.ana, 'read_all_news()');
  assert.deepEqual((await mine(x.ana)).opened, []);
  assert.ok((await mine(x.ana)).read_to);
  await call(x.ana, "save_news_choices(array['work', 'work'])");
  assert.deepEqual((await mine(x.ana)).off_kinds, ['work']);
  await rejects(call(x.ana, "save_news_choices(array['news'])"), '22023');
  await rejects(call(x.ana, 'set_show_seen(true)'), '42501');
  assert.equal(await mine(x.ben), undefined);
  for (let i = 0; i < 205; i += 1) await call(x.ben, 'open_news($1)', [`k${i}`]);
  const { opened } = await mine(x.ben);
  assert.deepEqual([opened.length <= 200, opened.at(-1)], [true, 'k204']);
});

test('Dismiss a student from Home clears everything listed about them; Put back restores exactly that', async () => {
  const x = await school();
  const skill = await createObjective(s, x.t, 10, 'Molar mass', x.chem);
  const review = await createPublishedReview(s, x.t, [skill.objectiveId], 'Problem set', x.chem);
  const two = await createPublishedReview(s, x.t, [skill.objectiveId], 'Second set', x.chem);
  const a = await createAssignment(s, x.t, { reviewId: review, classId: x.p1.id });
  const b = await createAssignment(s, x.t, { reviewId: two, classId: x.p1.id });
  await triggersOff(['assignments', 'class_enrollment_events'], async () => {
    await s.owner("update public.assignments set opens_at = now() - interval '3 days', due_at = now() - interval '1 day', original_due_at = now() - interval '1 day' where id in ($1, $2)", [a, b]);
    await s.owner("update public.class_enrollment_events set occurred_at = now() - interval '10 days' where student_id = $1", [x.ana]);
  });
  const missing = async () => (await s.as(x.t, 'select assignment_id from public.student_missing_work where student_id = $1 order by 1', [x.ana])).map((r) => r.assignment_id);
  const [first, second] = await missing();
  assert.ok(first && second);
  // One dismissed earlier, on the class page: Put back leaves it.
  await s.as(x.t, "select public.dismiss_attention($1, 'missing', $2, null)", [x.ana, first]);
  const targets = JSON.stringify([{ kind: 'missing', assignment_id: second }, { kind: 'inactive', class_id: x.p1.id }, { kind: 'watch', assignment_id: null }]);
  const dismiss = (uid, kid = x.ana, t = targets) => call(uid, "dismiss_student_from_home('help', $1, $2, $3::jsonb, '{\"name\": \"Ana\"}')", [kid, `${kid}`, t]);
  const id = await dismiss(x.t);
  assert.deepEqual(await missing(), []);
  await rejects(dismiss(await createTeacher(s, admin)), '42501');
  await rejects(dismiss(x.ana), '42501');
  await rejects(dismiss(x.t, x.ana, '[]'), '22023');
  await rejects(dismiss(x.t, x.ana, '[{"kind": "other"}]'), '22023');
  // Someone else's press, then the teacher's.
  await call(await createTeacher(s, admin), 'put_back_on_home($1)', [id]);
  assert.deepEqual(await missing(), []);
  await call(x.t, 'put_back_on_home($1)', [id]);
  assert.deepEqual(await missing(), [second]);
  assert.deepEqual(await s.as(x.t, 'select * from public.home_dismissals'), []);
  // Nothing else may remove a dismissal, owner included.
  await rejects(s.owner('delete from public.attention_dismissals'), '55000');
});

test('Dismiss grading (teachers) and scores or practice (students) is their own', async () => {
  const x = await school();
  const first = await call(x.t, "dismiss_from_home('grading', 'a1', '{}')");
  assert.equal(await call(x.t, "dismiss_from_home('grading', 'a1', '{}')"), first, 'again: the same row, later');
  await rejects(call(x.ana, "dismiss_from_home('grading', 'a1', '{}')"), '42501');
  await rejects(call(x.t, "dismiss_from_home('help', 'a1', '{}')"), '22023');
  await call(x.ana, "dismiss_from_home('score', 'a1', '{}')");
  assert.equal((await s.as(x.ana, 'select * from public.home_dismissals')).length, 1);
  assert.deepEqual(await s.as(x.ben, 'select * from public.home_dismissals'), []);
});

test("today's periods: the bell times of the school's day, or none typed in; work with a date and how many are done", async () => {
  const x = await school();
  let day = await s.as(x.t, 'select * from public.teacher_day()');
  assert.deepEqual(day.map((d) => [d.period, d.students, d.has_times, d.meets]), [['Period 1', 1, false, false], ['Period 2', 1, false, false], ['Period 5', 1, false, false]]);

  const [cal] = await s.owner(
    `insert into public.school_calendars (teacher_id, school_year, source, time_zone) values ($1, private.current_school_year(), 'manual', 'America/Los_Angeles') returning id`, [x.t]);
  const [sp] = await s.owner("insert into public.school_periods (school_calendar_id, name) values ($1, 'Period 1') returning id", [cal.id]);
  const [sp2] = await s.owner("insert into public.school_periods (school_calendar_id, name) values ($1, 'Period 2') returning id", [cal.id]);
  const [dt] = await s.owner("insert into public.day_types (school_calendar_id, title) values ($1, 'Day A') returning id", [cal.id]);
  const [set] = await s.owner('insert into public.day_type_time_sets (day_type_id) values ($1) returning id', [dt.id]);
  const [other] = await s.owner("insert into public.day_type_time_sets (day_type_id, weekdays) select $1, array[(extract(isodow from now() at time zone 'America/Los_Angeles')::int % 7 + 1)::smallint] returning id", [dt.id]);
  await s.owner("insert into public.day_type_times (day_type_id, school_period_id, starts_at, ends_at, set_id) values ($1, $2, '09:00', '09:50', $3), ($1, $4, '09:00', '09:50', $5)", [dt.id, sp.id, set.id, sp2.id, other.id]);
  await s.owner("insert into public.school_days (school_calendar_id, date, day_type_id, source) values ($1, (now() at time zone 'America/Los_Angeles')::date, $2, 'calendar')", [cal.id, dt.id]);
  await s.owner('update public.classes set school_period_id = $1 where id = $2', [sp.id, x.p1.id]);
  await s.owner('update public.classes set school_period_id = $1 where id = $2', [sp2.id, x.p2.id]);
  day = await s.as(x.t, "select period, has_times, meets, to_char(starts_at at time zone 'America/Los_Angeles', 'HH24:MI') as t from public.teacher_day()");
  assert.deepEqual(day.map((d) => [d.period, d.has_times, d.meets, d.t]), [['Period 1', true, true, '09:00'], ['Period 2', true, false, null], ['Period 5', false, false, null]]);

  const skill = await createObjective(s, x.t, 10, 'Molar mass', x.chem);
  const review = await createPublishedReview(s, x.t, [skill.objectiveId], 'Problem set', x.chem);
  await createAssignment(s, x.t, { reviewId: review, classId: x.p1.id });
  const { id: quiz } = await one(x.t, 'select public.new_assessment($1, null) as id', [x.chem]);
  await triggersOff(['assessments'], async () => {
    await s.owner("update public.assessments set title = 'Moles quiz', kind = 'quiz', status = 'published' where id = $1", [quiz]);
    await s.owner('insert into public.assessment_assignments (teacher_id, assessment_id, class_id, opens_at, closes_at, graded) values ($1, $2, $3, $4, $5, false)', [x.t, quiz, x.p2.id, at(1), at(1.5)]);
  });
  const work = await s.as(x.t, 'select kind, title, period, total, done, working from public.teacher_dated_work()');
  assert.deepEqual(work.map((w) => Object.values(w)), [['practice', 'Problem set', 'Period 1', 1, 0, 0], ['test', 'Moles quiz', 'Period 2', 1, 0, 0]]);
  assert.deepEqual(await s.as(await createTeacher(s, admin), 'select * from public.teacher_dated_work()'), []);
  await rejects(s.as(x.ana, 'select * from public.teacher_dated_work()'), '42501');
  await rejects(s.as(x.ana, 'select * from public.teacher_day()'), '42501');
  assert.deepEqual(await call(x.t, 'teacher_news_events()'), { left: [], imports: [], reminders: [], moves: [], choices: [] });
  await rejects(call(x.ana, 'teacher_news_events()'), '42501');
  assert.deepEqual(await s.as(x.ana, 'select * from public.my_scores()'), []);
});

test("a test's own due time, and one still being taken after its period closed", async () => {
  const x = await school();
  const make = async (title, opens, due, closes) => {
    const { id } = await one(x.t, 'select public.new_assessment($1, null) as id', [x.chem]);
    let placed;
    await triggersOff(['assessments'], async () => {
      await s.owner("update public.assessments set title = $2, kind = 'quiz', status = 'published' where id = $1", [id, title]);
      [placed] = await s.owner(
        `insert into public.assessment_assignments (teacher_id, assessment_id, class_id, opens_at, due_at, grade_locks_at, closes_at, graded)
         values ($1, $2, $3, $4, $5::timestamptz, case when $6::timestamptz > $5::timestamptz then $6::timestamptz end, $6, false) returning id`, [x.t, id, x.p1.id, opens, due, closes]);
    });
    return placed.id;
  };
  await make('Locks later', at(-3), at(-2), at(9));
  await make('Stays open', at(-5), null, null);
  const past = await make('Closed', at(-9), at(-8), at(-8));
  const list = async (who = x.t) => (await s.as(who, 'select title, due_at, test_due_at, working from public.teacher_dated_work()')).map((r) => [r.title, r.test_due_at === null ? null : new Date(r.test_due_at).toISOString() === new Date(r.due_at).toISOString(), r.working]);
  assert.deepEqual((await list()).sort(), [['Locks later', false, 0], ['Stays open', null, 0]]);

  // A make-up on another day: there only while they're taking it.
  const take = (student, deadline) => s.owner(
    `insert into public.assessment_attempts (assignment_id, class_id, teacher_id, student_id, status, started_at, deadline_at)
     values ($1, $2, $3, $4, 'in_progress', now() - interval '2 hours', $5) returning id`, [past, x.p1.id, x.t, student, deadline]);
  let attempt;
  await triggersOff(['assessment_attempts'], async () => {
    [attempt] = await take(x.ana, at(0.02));
  });
  assert.deepEqual((await list()).find((r) => r[0] === 'Closed'), ['Closed', true, 1]);
  assert.deepEqual(await list(await createTeacher(s, admin)), [], "another teacher sees none of it");
  await triggersOff(['assessment_attempts'], () => s.owner("update public.assessment_attempts set deadline_at = now() - interval '1 minute' where id = $1", [attempt.id]));
  assert.equal((await list()).some((r) => r[0] === 'Closed'), false, 'its time is up');
  await triggersOff(['assessment_attempts'], () => s.owner("update public.assessment_attempts set deadline_at = now() + interval '1 hour', paused_at = now() where id = $1", [attempt.id]));
  assert.equal((await list()).some((r) => r[0] === 'Closed'), false, 'paused with no dates of its own: Needs attention has it');

  // Their own dates, given the way a teacher does it: there before they begin, and while paused.
  const own = async () => {
    const r = (await s.as(x.t, 'select title, working, own_dates from public.teacher_dated_work()')).find((r) => r.title === 'Closed');
    return r && [r.working, r.own_dates?.length ?? 0];
  };
  const give = (from, to) => s.as(x.t, "select public.set_dates_for_students('test', $1, $2, $3, $4, null)", [past, [x.ana], from, to]);
  await give(at(-0.01), at(0.2));
  assert.deepEqual(await own(), [1, 1], 'paused, on their own day');
  await triggersOff(['assessment_attempts'], () => s.owner("update public.assessment_attempts set status = 'submitted', submitted_at = now(), paused_at = null where id = $1", [attempt.id]));
  assert.deepEqual(await own(), [0, 0], 'handed in: no try left');
  await triggersOff(['assessment_attempts'], () => s.owner('delete from public.assessment_attempts where id = $1', [attempt.id]));
  assert.deepEqual(await own(), [0, 1], 'not begun');
  await give(at(3), at(4));
  assert.equal(await own(), undefined, "days away: not yet");
  await give(at(-0.01), at(0.2));
  await s.as(x.t, 'select public.remove_student($1, $2)', [x.p1.id, x.ana]);
  assert.deepEqual(await own(), [0, 0], 'no longer in the class');
});
