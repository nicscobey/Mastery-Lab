// Attendance and conduct for observers (docs/attendance-conduct-design.md;
// migration 20271214160000). Who may read what is the point of it, so every
// read runs as the person asking.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let admin;
let year;
before(async () => {
  s = await Session.open('attendance-conduct');
  admin = await createAdmin(s);
  [{ year }] = await s.owner('select private.current_school_year() as year');
});
after(async () => {
  await s.close();
});

const call = async (uid, sql, params = []) => (await s.as(uid, `select public.${sql} as r`, params))[0].r;
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const record = (uid, student) => call(uid, 'student_record($1)', [student]);
const emailOf = async (id) => (await s.owner('select email from auth.users where id = $1', [id]))[0].email;
const newEmail = (who) => `${who}-${Math.random().toString(36).slice(2, 10)}@mail.test`;
const relation = async (observer, student) => (await s.owner('select relation from public.parent_links where parent_id = $1 and student_id = $2', [observer, student]))[0]?.relation;

/** Two classes with Kim in both and Leo in one; a guardian, a tutor and someone the office hasn't said, all following Kim. */
async function school() {
  const teacher = await createTeacher(s, admin);
  const chem = await createCourse(s, teacher, 'Chemistry', ['Period 2'], year);
  const art = await createCourse(s, teacher, 'Art', ['Period 5'], year);
  const kim = await enrollStudent(s, chem.periods[0].code, 'kim');
  await s.as(kim, 'select public.join_class($1)', [art.periods[0].code]);
  const leo = await enrollStudent(s, chem.periods[0].code, 'leo');
  await s.as(kim, "select public.update_my_profile('Kim Poole')");
  await s.as(leo, "select public.update_my_profile('Leo Park')");
  const follow = async (rel, student = kim) => {
    const id = await createUser(s, 'observer');
    await linkObserver(s, id, student);
    await s.owner('update public.parent_links set relation = $3 where parent_id = $1 and student_id = $2', [id, student, rel]);
    return id;
  };
  const office = await createUser(s, 'office');
  await call(admin, 'add_office_staff($1)', [await emailOf(office)]);
  return { teacher, chem, art, chemClass: chem.periods[0].id, artClass: art.periods[0].id, kim, leo, office, follow, guardian: await follow('guardian'), tutor: await follow('tutor'), unsaid: await follow(null), leos: await follow('guardian', leo) };
}
const TODAY = "(now() at time zone 'America/Los_Angeles')::date";
const real = (student) => s.owner(`insert into public.student_records (student_id, source, through) values ($1, 'blackbaud', ${TODAY} + 30)`, [student]);
const away = (student, cls, daysAgo, kind = 'absent', reason = 'Ill') =>
  s.owner(`insert into public.attendance_records (student_id, class_id, on_date, kind, excused, reason, place)
           values ($1, $2, ${TODAY} - $3::int, $4, case when $4 <> 'left' then true end, case when $4 <> 'left' then $5 else '' end, case when $4 = 'left' then 'nurse' end)`, [student, cls, daysAgo, kind, reason]);
const conduct = (student, cls, daysAgo, title, contacted = 'now()') =>
  s.owner(`insert into public.conduct_reports (student_id, class_id, on_date, title, description, home_contacted_at) values ($1, $2, ${TODAY} - $3::int, $4, 'Secret words', ${contacted})`, [student, cls, daysAgo, title]);

test('a guardian and the student see everything; a tutor gets no conduct, no reasons, no places', async () => {
  const x = await school();
  await real(x.kim);
  await away(x.kim, x.chemClass, 1);
  await away(x.kim, x.artClass, 2, 'left');
  await conduct(x.kim, x.chemClass, 1, 'Phone use');
  await conduct(x.kim, null, 3, 'Hallway');

  for (const [who, as] of [[x.guardian, 'guardian'], [x.kim, 'student']]) {
    const r = await record(who, x.kim);
    assert.equal(r.reader, as);
    assert.deepEqual(r.attendance.map((a) => [a.kind, a.reason, a.place]), [['absent', 'Ill', null], ['left', '', 'nurse']]);
    assert.deepEqual(r.conduct.map((c) => [c.title, c.class_id]), [['Phone use', x.chemClass], ['Hallway', null]]);
    assert.deepEqual(r.classes.map((c) => [c.course, c.period]), [['Art', 'Period 5'], ['Chemistry', 'Period 2']]);
  }
  // A tutor, and anyone nobody has said: the same, and it's not even in what's sent.
  for (const who of [x.tutor, x.unsaid]) {
    const r = await record(who, x.kim);
    assert.equal(r.reader, 'tutor');
    assert.deepEqual(r.attendance.map((a) => a.kind), ['absent', 'left']);
    assert.ok(!('conduct' in r));
    assert.deepEqual([...new Set(r.attendance.flatMap((a) => Object.keys(a)))].sort(), ['class_id', 'excused', 'id', 'kind', 'on']);
    assert.doesNotMatch(JSON.stringify([r, await call(who, 'student_missed_days($1)', [x.kim])]), /Ill|nurse|Phone|Hallway|Secret|reason|place|conduct/);
  }
});

test('nobody else sees anything, and nobody reads the tables', async () => {
  const x = await school();
  await real(x.kim);
  await away(x.kim, x.chemClass, 1);
  await conduct(x.kim, x.chemClass, 1, 'Phone use');
  // Another student's observer, another student, the teacher, the office, an admin.
  for (const who of [x.leos, x.leo, x.teacher, x.office, admin]) {
    assert.equal(await record(who, x.kim), null);
    assert.deepEqual(await call(who, 'student_missed_days($1)', [x.kim]), []);
  }
  assert.equal(await record(x.guardian, x.leo), null);
  assert.equal(await record(x.guardian, null), null);
  // Not following any more: at once.
  await call(x.office, 'set_observer_student($1, $2, false)', [x.guardian, x.kim]);
  assert.equal(await record(x.guardian, x.kim), null);
  for (const who of [x.tutor, x.kim, x.teacher, admin]) {
    for (const t of ['student_records', 'attendance_records', 'conduct_reports']) {
      await rejects(s.as(who, `select 1 from public.${t}`), '42501');
      await rejects(s.as(who, `delete from public.${t}`), '42501');
    }
    await rejects(s.as(who, "select private.make_up_records($1, 'Kim Poole')", [x.kim]), '42501');
    await rejects(s.as(who, 'select private.record_reader($1)', [x.kim]), '42501');
  }
  // An observer can't make themselves a guardian.
  await rejects(s.as(x.tutor, "update public.parent_links set relation = 'guardian' where parent_id = auth.uid()"), '42501');
  await rejects(call(x.tutor, "set_observer_relation($1, $2, 'guardian')", [x.tutor, x.kim]), '42501');
  await s.begin();
  await s.query('set local role anon');
  await assert.rejects(s.query('select public.student_record($1)', [x.kim]), (e) => e.code === '42501');
  await s.rollback();
});

test('never today, never the future, never before the semester, never a day not brought in yet', async () => {
  const x = await school();
  await real(x.kim); // Says it goes 30 days past today: it can't.
  for (const d of [-3, 0, 1, 2, 400]) await away(x.kim, x.chemClass, d);
  const [{ today, yesterday }] = await s.owner(`select ${TODAY}::text as today, (${TODAY} - 1)::text as yesterday`);
  const on = async (who) => (await record(who, x.kim)).attendance.map((a) => a.on);
  for (const who of [x.guardian, x.tutor, x.kim]) {
    const r = await record(who, x.kim);
    assert.deepEqual([r.today, r.through, r.attendance.length], [today, yesterday, 2]);
    assert.ok(!(await on(who)).includes(today));
    assert.ok(!(await call(who, 'student_missed_days($1)', [x.kim])).some((d) => d.on >= today));
  }
  // The last import covered only up to two days ago.
  await s.owner(`update public.student_records set through = ${TODAY} - 2, failed_at = now() + interval '1 second' where student_id = $1`, [x.kim]);
  assert.equal((await on(x.guardian)).length, 1);
  assert.equal((await record(x.guardian, x.kim)).failed, true);
  // A class with semester dates: nothing from before this one, and the earliest "today" counts.
  await s.owner(`insert into public.term_dates (school_year, course_id, starts_on, s1_ends_on, s2_starts_on, ends_on, time_zone)
                 values ($1, $2, ${TODAY} - 100, ${TODAY} - 2, ${TODAY} - 1, ${TODAY} + 100, 'America/Los_Angeles')`, [year, x.chem.courseId]);
  const r = await record(x.guardian, x.kim);
  assert.deepEqual([r.span, r.starts_on, r.attendance.length], ['semester', yesterday, 0]);
});

test('the day at school decides, not the day where the server is', async () => {
  const x = await school();
  await real(x.kim);
  // Far enough apart that these two are never on the same day.
  for (const c of [x.chem, x.art]) {
    await s.owner(`insert into public.term_dates (school_year, course_id, starts_on, s1_ends_on, s2_starts_on, ends_on, time_zone)
                   values ($1, $2, ${TODAY} - 100, ${TODAY} + 50, ${TODAY} + 51, ${TODAY} + 100, $3)`, [year, c.courseId, c === x.chem ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago']);
  }
  const [{ here }] = await s.owner("select (now() at time zone 'Pacific/Pago_Pago')::date::text as here");
  await s.owner('insert into public.attendance_records (student_id, class_id, on_date, kind, excused) values ($1, $2, $3::date, $4, false)', [x.kim, x.artClass, here, 'absent']);
  const r = await record(x.guardian, x.kim);
  assert.equal(r.today, here);
  assert.equal(r.attendance.length, 0);
});

test('conduct waits until home has been contacted', async () => {
  const x = await school();
  await real(x.kim);
  await conduct(x.kim, x.chemClass, 1, 'Not told yet', 'null');
  await conduct(x.kim, x.chemClass, 1, 'Told tomorrow', "now() + interval '1 day'");
  await conduct(x.kim, x.chemClass, 0, 'Told today');
  for (const who of [x.guardian, x.kim]) assert.deepEqual((await record(who, x.kim)).conduct.map((c) => c.title), ['Told today']);
});

test('no records is null, never zeros; a class left behind is gone', async () => {
  const x = await school();
  assert.equal(await record(x.guardian, x.kim), null);
  assert.equal(await record(x.kim, x.kim), null);
  await real(x.kim);
  assert.deepEqual((await record(x.guardian, x.kim)).attendance, []);
  await away(x.kim, x.artClass, 1);
  await conduct(x.kim, x.artClass, 1, 'In art');
  await call(x.teacher, 'remove_student($1, $2)', [x.artClass, x.kim]);
  const r = await record(x.guardian, x.kim);
  assert.deepEqual([r.classes.length, r.attendance.length, r.conduct.length], [1, 0, 0]);
});

test('what a class did on a missed day: only what the student can see', async () => {
  const x = await school();
  await real(x.kim);
  await away(x.kim, x.chemClass, 2);
  await away(x.kim, x.artClass, 2);
  const [{ id: work }] = await s.as(x.teacher, "select public.new_hand_in($1, null, null, 'Balancing worksheet') as id", [x.chem.courseId]);
  const [{ id: given }] = await s.as(x.teacher, "select public.assign_hand_in($1, $2, now() - interval '1 hour', now() + interval '1 day') as id", [work, x.chemClass]);
  await s.owner(`update public.hand_in_assignments set opens_at = ((${TODAY} - 2) + time '10:00') at time zone 'America/Los_Angeles' where id = $1`, [given]);
  const [{ id: unit }] = await s.as(x.teacher, "select public.create_unit($1, 'Moles') as id", [x.chem.courseId]);
  await s.as(x.teacher, 'select public.set_current_unit($1, $2)', [x.chem.courseId, unit]);
  const [{ id: date }] = await s.owner("insert into public.course_dates (teacher_id, unit_id, title) values ($1, $2, 'Review day') returning id", [x.teacher, unit]);
  await s.owner(`insert into public.course_date_periods (date_id, class_id, on_date) values ($1, $2, ${TODAY} - 2)`, [date, x.chemClass]);
  const day = async (who, cls) => (await call(who, 'student_missed_days($1)', [x.kim])).find((d) => d.class_id === cls);
  for (const who of [x.guardian, x.tutor, x.kim]) {
    const d = await day(who, x.chemClass);
    assert.deepEqual([d.work.map((w) => w.title), d.dates, d.unit], [['Balancing worksheet'], ['Review day'], 'Moles']);
    assert.deepEqual((await day(who, x.artClass)).work, []);
  }
  // A hidden unit says nothing.
  await s.owner('update public.units set hidden = true where id = $1', [unit]);
  const d = await day(x.tutor, x.chemClass);
  assert.deepEqual([d.dates, d.unit], [[], null]);
});

test('the office says who an observer is: on the invitation, and later', async () => {
  const x = await school();
  const email = newEmail('dana');
  const invite = (row, who = x.office) => call(who, 'invite_observers($1)', [JSON.stringify([row])]);
  await rejects(invite({ name: 'Dana', email, students: [x.kim] }), '22023', /who each observer is/);
  await rejects(invite({ name: 'Dana', email, students: [x.kim], relation: 'boss' }), '22023');
  await rejects(invite({ name: 'Dana', email, students: [x.kim], relation: 'guardian' }, x.guardian), '42501');

  // Kim's guardian and, on a newer invitation that takes over from it, Leo's tutor.
  await invite({ name: 'Dana Park', email, students: [x.kim], relation: 'guardian' });
  const [made] = await invite({ name: 'Dana Park', email, students: [x.leo], waiting: [`later-${email}`], relation: 'tutor' });
  assert.deepEqual([made.status, made.replaced, made.students], ['invited', true, ['Kim Poole', 'Leo Park']]);
  const dana = await createUser(s, 'dana');
  assert.equal((await call(dana, 'accept_observer_invitation($1)', [made.code])).status, 'joined');
  assert.deepEqual([await relation(dana, x.kim), await relation(dana, x.leo)], ['guardian', 'tutor']);
  // Another address than the invited one: said to be fine, so other tests' lists have nothing to check.
  await call(x.office, 'confirm_observer_email($1)', [dana]);

  // Changed, then off and on again: the change stays.
  await call(x.office, "set_observer_relation($1, $2, 'tutor')", [dana, x.kim]);
  await call(x.office, 'set_observer_student($1, $2, false)', [dana, x.kim]);
  await call(x.office, 'set_observer_student($1, $2, true)', [dana, x.kim]);
  assert.equal(await relation(dana, x.kim), 'tutor');
  const rel = await call(x.office, 'office_observer_relations()');
  assert.deepEqual(rel.links[dana], { [x.kim]: 'tutor', [x.leo]: 'tutor' });
  // Already has an account: the newest word counts, for these students only.
  const [added] = await invite({ name: 'Dana Park', email: await emailOf(dana), students: [x.kim], relation: 'guardian' });
  assert.equal(added.status, 'added');
  assert.deepEqual([await relation(dana, x.kim), await relation(dana, x.leo)], ['guardian', 'tutor']);
  // Added by the office with nothing said: nothing is known, so a tutor's view.
  const luis = await createUser(s, 'luis');
  await linkObserver(s, luis, x.leo);
  await call(x.office, 'set_observer_student($1, $2, true)', [luis, x.kim]);
  assert.equal(await relation(luis, x.kim), null);

  for (const who of [x.teacher, x.kim, dana]) {
    await rejects(call(who, "set_observer_relation($1, $2, 'guardian')", [dana, x.leo]), '42501');
    await rejects(call(who, "set_invited_relation($1, 'guardian')", [x.leo]), '42501');
    await rejects(call(who, 'office_observer_relations()'), '42501');
  }
  await rejects(call(x.office, "set_observer_relation($1, $2, 'guardian')", [x.leos, x.kim]), '42501');
});

test('a student who hasn\'t signed in yet: what the office said is kept for when they do', async () => {
  const x = await school();
  const mia = await createUser(s, 'mia');
  const miaEmail = await emailOf(mia);
  // Known by email only until their first class.
  await s.owner("update auth.users set email_confirmed_at = null where id = $1", [mia]);
  const [made] = await call(x.office, 'invite_observers($1)', [JSON.stringify([{ name: 'Ana', students: [], waiting: [miaEmail], relation: 'guardian' }])]);
  const ana = await createUser(s, 'ana');
  await call(ana, 'accept_observer_invitation($1)', [made.code]);
  const { lines } = await call(x.office, 'office_observer_relations()');
  const [{ id: line }] = await s.owner('select id from public.observer_invitation_students where student_email = $1', [miaEmail]);
  assert.equal(lines[line], 'guardian');
  await call(x.office, "set_invited_relation($1, 'tutor')", [line]);
  await call(x.office, "set_invited_relation($1, 'guardian')", [line]);
  await s.owner('update auth.users set email_confirmed_at = now() where id = $1', [mia]);
  await s.as(mia, 'select public.join_class($1)', [x.chem.periods[0].code]);
  assert.equal(await relation(ana, mia), 'guardian');
});

test('made-up records: one named student, starts over, never on top of real ones', async () => {
  const x = await school();
  const fill = (id, name) => s.owner('select private.make_up_records($1, $2)', [id, name]);
  await rejects(fill(x.kim, 'Kim Poole'), '22023', /only for a test student/);
  await s.as(x.kim, "select public.update_my_profile('Kim Test')");
  await s.as(x.leo, "select public.update_my_profile('Leo Test')");
  await rejects(fill(x.kim, 'Leo Test'), '22023');
  await rejects(fill(x.teacher, 'Teacher Test'), '22023');
  await fill(x.kim, 'Kim Test');
  await fill(x.kim, 'Kim Test');
  const r = await record(x.guardian, x.kim);
  assert.equal(r.source, 'made_up');
  assert.equal((await s.owner("select count(*)::int as n from public.attendance_records where student_id = $1 and kind = 'left'", [x.kim]))[0].n, 7);
  assert.ok(r.attendance.every((a) => a.on < r.today));
  assert.equal(await record(x.leos, x.leo), null, 'and nobody else gets any');
  await real(x.leo);
  await rejects(fill(x.leo, 'Leo Test'), '55000', /real records/);
});

// The office's newest answer counts, wherever it was given, and however the
// person came to follow the student (found by the retest, Dec 28).
const inviteTo = async (x, row) => (await call(x.office, 'invite_observers($1)', [JSON.stringify([{ name: 'Dana', email: newEmail('d'), students: [], ...row }])]))[0];
const accept = async (who, made) => {
  await call(who, 'accept_observer_invitation($1)', [made.code]);
  // They used another address; other test files look for people nobody has checked.
  await s.owner('update public.observer_invitations set email_ok_at = now() where accepted_by = $1', [who]);
};
const linesOf = (made) => s.owner('select id, student_id, student_email from public.observer_invitation_students where invitation_id = $1 order by student_id nulls last', [made.id]);
const offAndOn = async (x, who, student) => {
  for (const on of [false, true]) await call(x.office, 'set_observer_student($1, $2, $3)', [who, student, on]);
};
const unproven = async () => {
  const mia = await createUser(s, 'mia');
  await s.owner('update auth.users set email_confirmed_at = null where id = $1', [mia]);
  return { mia, email: await emailOf(mia), prove: () => s.owner('update auth.users set email_confirmed_at = now() where id = $1', [mia]) };
};

test('an out-of-date Observers page: the answer counts for someone who has joined by now', async () => {
  const x = await school();
  await real(x.kim);
  await conduct(x.kim, x.chemClass, 1, 'Phone use');
  const made = await inviteTo(x, { students: [x.kim], relation: 'guardian' });
  const [{ id: line }] = await linesOf(made);
  const dana = await createUser(s, 'dana');
  await accept(dana, made);
  assert.ok('conduct' in (await record(dana, x.kim)));
  await call(x.office, "set_invited_relation($1, 'tutor')", [line]);
  assert.ok(!('conduct' in (await record(dana, x.kim))));
  await offAndOn(x, dana, x.kim);
  assert.equal(await relation(dana, x.kim), 'tutor');

  // The same when the student is the one who has signed in since.
  const { mia, email, prove } = await unproven();
  const waiting = await inviteTo(x, { waiting: [email], relation: 'guardian' });
  const [{ id: waitingLine }] = await linesOf(waiting);
  const ana = await createUser(s, 'ana');
  await accept(ana, waiting);
  await prove();
  await s.as(mia, 'select public.join_class($1)', [x.chem.periods[0].code]);
  assert.equal(await relation(ana, mia), 'guardian');
  await call(x.office, "set_invited_relation($1, 'tutor')", [waitingLine]);
  assert.equal(await relation(ana, mia), 'tutor');

  // One that a newer invitation took over from: said, not "Saved".
  const to = newEmail('rob');
  const older = await inviteTo(x, { email: to, students: [x.kim], relation: 'guardian' });
  const [{ id: gone }] = await linesOf(older);
  await inviteTo(x, { email: to, students: [x.leo], relation: 'guardian' });
  await rejects(call(x.office, "set_invited_relation($1, 'tutor')", [gone]), 'P0002');
});

test('a second invitation used by the same person: the newest answer, never the last one used', async () => {
  const x = await school();
  const dana = await createUser(s, 'dana');
  await accept(dana, await inviteTo(x, { students: [x.kim], relation: 'guardian' }));
  await accept(dana, await inviteTo(x, { students: [x.kim], relation: 'tutor' }));
  assert.equal(await relation(dana, x.kim), 'tutor');
  // Unsaid, then said.
  assert.equal(await relation(x.unsaid, x.kim), null);
  await accept(x.unsaid, await inviteTo(x, { students: [x.kim], relation: 'guardian' }));
  assert.equal(await relation(x.unsaid, x.kim), 'guardian');
  // An older invitation, used after the office changed its answer: also after they were taken off.
  const rob = await createUser(s, 'rob');
  const [first, older, oldest] = [await inviteTo(x, { students: [x.kim], relation: 'tutor' }), await inviteTo(x, { students: [x.kim], relation: 'guardian' }), await inviteTo(x, { students: [x.kim], relation: 'guardian' })];
  await accept(rob, first);
  await call(x.office, "set_observer_relation($1, $2, 'tutor')", [rob, x.kim]);
  await accept(rob, older);
  assert.equal(await relation(rob, x.kim), 'tutor');
  await call(x.office, 'set_observer_student($1, $2, false)', [rob, x.kim]);
  await accept(rob, oldest);
  assert.equal(await relation(rob, x.kim), 'tutor');
  // Another student's answer is their own.
  await accept(rob, await inviteTo(x, { students: [x.leo], relation: 'guardian' }));
  assert.deepEqual([await relation(rob, x.kim), await relation(rob, x.leo)], ['tutor', 'guardian']);
});

test('one student on an invitation twice, by account and by email: one answer', async () => {
  const x = await school();
  for (const how of ['joined', 'by account', 'by email']) {
    const { mia, email, prove } = await unproven();
    const made = await inviteTo(x, { students: [mia], waiting: [email], relation: 'guardian' });
    const lines = await linesOf(made);
    assert.equal(lines.length, 2);
    const dana = await createUser(s, 'dana');
    if (how !== 'joined') await call(x.office, "set_invited_relation($1, 'tutor')", [lines[how === 'by account' ? 0 : 1].id]);
    await accept(dana, made);
    if (how === 'joined') await call(x.office, "set_observer_relation($1, $2, 'tutor')", [dana, mia]);
    await prove();
    await offAndOn(x, dana, mia);
    assert.equal(await relation(dana, mia), 'tutor', how);
    // Their first class tidies the two lines into one.
    await s.as(mia, 'select public.join_class($1)', [x.chem.periods[0].code]);
    await offAndOn(x, dana, mia);
    assert.equal(await relation(dana, mia), 'tutor', how);
  }
});

test("an answer by a school email that isn't confirmed yet counts for a student they follow already", async () => {
  const x = await school();
  for (const how of ['invited again', 'another invitation']) {
    const { mia, email } = await unproven();
    const dana = await createUser(s, 'dana');
    await accept(dana, await inviteTo(x, { students: [mia], relation: 'guardian' }));
    assert.equal(await relation(dana, mia), 'guardian');
    const tutor = { waiting: [email], relation: 'tutor' };
    if (how === 'invited again') await inviteTo(x, { ...tutor, email: await emailOf(dana) });
    else await accept(dana, await inviteTo(x, tutor));
    assert.equal(await relation(dana, mia), 'tutor', how);
  }
});

test('two answers for one person in one call: tutor', async () => {
  const x = await school();
  const dana = await createUser(s, 'dana');
  await linkObserver(s, dana, x.leo);
  const email = await emailOf(dana);
  for (const order of [['guardian', 'tutor'], ['tutor', 'guardian']]) {
    await call(x.office, 'invite_observers($1)', [JSON.stringify(order.map((r) => ({ name: 'Dana', email, students: [x.kim], relation: r })))]);
    assert.equal(await relation(dana, x.kim), 'tutor');
    await call(x.office, "set_observer_relation($1, $2, 'guardian')", [dana, x.kim]);
  }
});
