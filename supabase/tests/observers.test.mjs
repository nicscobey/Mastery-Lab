// The school office invites observers (docs/observers-design.md; migration
// 20270816120000). Everything runs as the person doing it: the office, an
// observer, a student, a teacher, or someone with no session at all.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';
import { createAdmin, createCourse, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let admin;
before(async () => {
  s = await Session.open('observers');
  admin = await createAdmin(s);
});
after(async () => {
  await s.close();
});
// A test may use up the tries from one place: each starts fresh.
test.beforeEach(() => s.owner('delete from public.observer_join_tries'));

const call = async (uid, sql, params = []) => (await s.as(uid, `select public.${sql} as r`, params))[0].r;
const rejects = (promise, code, message) =>
  assert.rejects(promise, (e) => e.code === code && (!message || message.test(e.message)), `expected ${code} ${message ?? ''}`);
const emailOf = async (id) => (await s.owner('select email from auth.users where id = $1', [id]))[0].email;
const newEmail = (who) => `${who}-${Math.random().toString(36).slice(2, 10)}@mail.test`;

/** Someone with no session, from an address of their own. */
async function anon(sql, params = [], from = '203.0.113.1') {
  await s.begin();
  try {
    await s.query('set local role anon');
    await s.query("select set_config('request.headers', $1, true)", [JSON.stringify({ 'cf-connecting-ip': from })]);
    const [{ r }] = await s.query(`select public.${sql} as r`, params);
    await s.commit();
    return r;
  } catch (e) {
    await s.rollback().catch(() => {});
    throw e;
  }
}

async function officePerson() {
  const id = await createUser(s, 'office');
  await call(admin, 'add_office_staff($1)', [(await emailOf(id)).toUpperCase()]);
  return id;
}

/** A class with two students (named), and office staff. */
async function school() {
  const teacher = await createTeacher(s, admin);
  const c = await createCourse(s, teacher, 'Chemistry', ['Period 2']);
  const kid = async (name) => {
    const id = await enrollStudent(s, c.periods[0].code, 'kid');
    await s.as(id, 'select public.update_my_profile($1)', [name]);
    return id;
  };
  return { teacher, c, kim: await kid('Kim Park'), leo: await kid('Leo Park'), office: await officePerson() };
}
const invite = async (x, row) => (await call(x.office, 'make_observer_invitations($1)', [JSON.stringify([row])]))[0];
const join = (code, email, extra = {}) =>
  anon('join_as_observer($1, $2, $3, $4)', [code, extra.name ?? 'Dana Park', email, extra.password ?? 'long enough 1']);
const idOf = async (email) => (await s.owner('select id from auth.users where email = $1', [email]))[0]?.id;
const links = async (observer) => (await s.owner('select student_id from public.parent_links where parent_id = $1', [observer])).map((r) => r.student_id).sort();
const line = async (x, name) => (await call(x.office, 'office_observers()')).filter((r) => r.name === name);

test('the office: added by an admin, by email; sees names and emails, and nobody else can do any of it', async () => {
  const x = await school();
  assert.equal(await call(x.office, 'am_i_office()'), true);
  assert.equal(await call(admin, 'am_i_office()'), true);
  for (const who of [x.teacher, x.kim]) assert.equal(await call(who, 'am_i_office()'), false);

  const found = await call(x.office, 'office_students($1)', ['kim park']);
  assert.ok(found.some((f) => f.id === x.kim));
  assert.deepEqual(Object.keys(found[0]).sort(), ['email', 'id', 'name']);
  // By school email too. Teachers and the office aren't students.
  assert.deepEqual((await call(x.office, 'office_students($1)', [await emailOf(x.leo)])).map((f) => f.id), [x.leo]);
  assert.deepEqual(await call(x.office, 'office_students($1)', [await emailOf(x.teacher)]), []);
  assert.deepEqual(await call(x.office, 'office_students($1)', [await emailOf(x.office)]), []);

  const row = JSON.stringify([{ name: 'Someone', students: [x.kim] }]);
  const made = await invite(x, { name: 'Someone', students: [x.kim] });
  for (const who of [x.teacher, x.kim]) {
    await rejects(call(who, 'office_students($1)', ['kim']), '42501');
    await rejects(call(who, 'office_observers()'), '42501');
    await rejects(call(who, 'make_observer_invitations($1)', [row]), '42501');
    await rejects(call(who, 'remake_observer_invitation($1)', [made.id]), '42501');
    await rejects(call(who, 'cancel_observer_invitation($1)', [made.id]), '42501');
    await rejects(call(who, 'add_invited_student($1, $2)', [made.id, x.leo]), '42501');
    await rejects(call(who, 'set_observer_student($1, $2, true)', [who, x.leo]), '42501');
    await rejects(call(who, 'make_observer_sign_in_link($1)', [who]), '42501');
    await rejects(call(who, 'confirm_observer_email($1)', [who]), '42501');
  }
  // Who is in the office, and its phone number: admins only.
  for (const who of [x.teacher, x.kim, x.office]) {
    await rejects(call(who, 'add_office_staff($1)', ['x@school.test']), '42501');
    await rejects(call(who, 'office_staff_list()'), '42501');
    await rejects(call(who, "save_school_office('S', '1', '2')"), '42501');
  }
  // The office is no teacher or admin: no grades, no classes, no class list.
  for (const t of ['class_enrollments', 'classes', 'courses', 'practice_attempts', 'parent_links', 'user_roles']) {
    const rows = await s.as(x.office, `select 1 from public.${t}${t === 'user_roles' ? ' where user_id <> auth.uid()' : ''}`);
    assert.equal(rows.length, 0, t);
  }
  await rejects(call(x.office, 'student_class_grade($1, $2)', [x.c.courseId, x.kim]), '42501');
  // Nobody reads the new tables themselves.
  for (const t of ['office_staff', 'school_office', 'observer_invitations', 'observer_invitation_students', 'observer_sign_in_links', 'observer_join_tries', 'observer_events']) {
    await rejects(s.as(admin, `select 1 from public.${t}`), '42501');
  }
  // Removed: at once.
  const staff = (await call(admin, 'office_staff_list()')).find((p) => p.name.startsWith('office-') && true);
  assert.ok(staff.email);
  const mine = await emailOf(x.office);
  await call(admin, 'remove_office_staff($1)', [(await call(admin, 'office_staff_list()')).find((p) => p.email === mine).id]);
  assert.equal(await call(x.office, 'am_i_office()'), false);
  await rejects(call(x.office, 'office_observers()'), '42501');
});

test('an invitation: one code for two students, used once, makes the account and both links', async () => {
  const x = await school();
  const email = newEmail('dana');
  const made = await invite(x, { name: ' Dana  Park ', email: email.toUpperCase(), students: [x.kim, x.leo] });
  assert.equal(made.status, 'invited');
  assert.match(made.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.deepEqual([made.name, made.email, made.students], ['Dana Park', email, ['Kim Park', 'Leo Park']]);
  const days = (new Date(made.expires_at) - Date.now()) / 86_400_000;
  assert.ok(days > 29.9 && days <= 30);
  const [stored] = await s.owner('select * from public.observer_invitations where id = $1', [made.id]);
  assert.ok(!JSON.stringify(stored).includes(made.code), 'only the hash is kept');

  // Before joining, the code says who and which first names, and no more.
  const info = await anon('observer_invitation_info($1)', [`${made.code.slice(0, 4).toLowerCase()} ${made.code.slice(4)}`]);
  assert.deepEqual({ ...info, expires_at: null }, { status: 'ok', name: 'Dana Park', email, students: ['Kim', 'Leo'], waiting: 0, expires_at: null });

  // What was typed is checked before the code is used up.
  assert.equal((await join(made.code, 'nope')).status, 'bad_email');
  assert.equal((await join(made.code, email, { password: 'short' })).status, 'short_password');
  assert.equal((await join(made.code, email, { password: 'é'.repeat(40) })).status, 'long_password');
  assert.equal((await join(made.code, email, { name: ' ' })).status, 'no_name');
  assert.equal((await join(made.code, await emailOf(x.teacher))).status, 'email_taken');
  assert.equal((await join('ZZZZZZZZ', email)).status, 'invalid');

  assert.equal((await join(made.code, email)).status, 'joined');
  const dana = await idOf(email);
  assert.deepEqual(await links(dana), [x.kim, x.leo].sort());
  assert.equal((await call(dana, 'parent_student_view($1)', [x.kim])).name, 'Kim Park');
  // The password they typed is the one that's kept.
  const [{ ok }] = await s.owner("select encrypted_password = extensions.crypt('long enough 1', encrypted_password) as ok from auth.users where id = $1", [dana]);
  assert.equal(ok, true);
  // Used: nobody else.
  assert.equal((await anon('observer_invitation_info($1)', [made.code])).status, 'used');
  assert.equal((await join(made.code, newEmail('other'))).status, 'used');

  const [row] = (await line(x, 'Dana Park')).filter((r) => r.id === dana);
  assert.deepEqual([row.kind, row.email, row.different_email, row.can_link, row.students.map((k) => k.name)], ['joined', email, false, true, ['Kim Park', 'Leo Park']]);
  // Every start and stop is written down, with who did it.
  await call(x.office, 'set_observer_student($1, $2, false)', [dana, x.leo]);
  const log = await s.owner('select event, student_id, actor_id from public.observer_events where observer_id = $1 order by id', [dana]);
  assert.equal(log.length, 3);
  assert.deepEqual(log[2], { event: 'removed', student_id: x.leo, actor_id: x.office });
  assert.equal(await call(dana, 'parent_student_view($1)', [x.leo]), null);
  await call(x.office, 'set_observer_student($1, $2, true)', [dana, x.leo]);
  assert.equal((await call(dana, 'parent_student_view($1)', [x.leo])).name, 'Leo Park');
});

test('expired, lost, replaced and canceled invitations', async () => {
  const x = await school();
  const first = await invite(x, { name: 'Omar Nair', students: [x.kim] });
  await s.owner("update public.observer_invitations set invited_at = now() - interval '31 days', expires_at = now() - interval '1 day' where id = $1", [first.id]);
  assert.equal((await anon('observer_invitation_info($1)', [first.code])).status, 'expired');
  assert.equal((await join(first.code, newEmail('omar'))).status, 'expired');
  const again = await call(x.office, 'remake_observer_invitation($1)', [first.id]);
  assert.equal((await anon('observer_invitation_info($1)', [first.code])).status, 'invalid', 'the old one stops working');
  assert.equal((await anon('observer_invitation_info($1)', [again.code])).status, 'ok');

  // Taking the only student off: nothing to join for. Then added back, and one more.
  const [row] = (await line(x, 'Omar Nair')).filter((r) => r.id === first.id);
  await call(x.office, 'set_invited_student($1, false)', [row.students[0].line_id]);
  assert.deepEqual((await anon('observer_invitation_info($1)', [again.code])).students, []);
  await call(x.office, 'set_invited_student($1, true)', [row.students[0].line_id]);
  await call(x.office, 'add_invited_student($1, $2)', [first.id, x.leo]);
  assert.deepEqual((await anon('observer_invitation_info($1)', [again.code])).students, ['Kim', 'Leo']);
  await call(x.office, 'cancel_observer_invitation($1)', [first.id]);
  assert.equal((await join(again.code, newEmail('omar'))).status, 'invalid');
  await rejects(call(x.office, 'remake_observer_invitation($1)', [first.id]), 'P0002');
  assert.equal((await line(x, 'Omar Nair')).filter((r) => r.id === first.id).length, 0);

  // Invited again before joining: one invitation, for both students.
  const email = newEmail('sara');
  const one = await invite(x, { name: 'Sara Marsh', email, students: [x.kim] });
  const two = await invite(x, { name: 'Sara Marsh', email, students: [x.leo] });
  assert.deepEqual([one.replaced, two.replaced], [false, true]);
  assert.equal((await anon('observer_invitation_info($1)', [one.code])).status, 'invalid');
  assert.deepEqual((await anon('observer_invitation_info($1)', [two.code])).students, ['Kim', 'Leo']);
});

test('someone who already observes needs no invitation; someone signed in can use one', async () => {
  const x = await school();
  const dana = await createUser(s, 'dana');
  await linkObserver(s, dana, x.kim);
  const r = await invite(x, { name: 'Dana', email: await emailOf(dana), students: [x.leo] });
  assert.deepEqual([r.status, r.code, r.students], ['added', undefined, ['Leo Park']]);
  assert.deepEqual(await links(dana), [x.kim, x.leo].sort());

  // A teacher with a child here, signed in.
  const made = await invite(x, { name: 'Ms. Marsh', students: [x.kim] });
  assert.equal((await call(x.teacher, 'accept_observer_invitation($1)', [made.code])).status, 'joined');
  assert.deepEqual(await links(x.teacher), [x.kim]);
  // The student it's about, on their own account: refused, and the code still works.
  const two = await invite(x, { name: 'Pat', students: [x.kim, x.leo] });
  assert.equal((await call(x.kim, 'accept_observer_invitation($1)', [two.code])).status, 'own_student');
  const pat = await createUser(s, 'pat');
  assert.equal((await call(pat, 'accept_observer_invitation($1)', [two.code])).status, 'joined');
  assert.equal((await s.owner('select display_name from public.profiles where id = $1', [pat]))[0].display_name, 'Pat', 'their name from the office');
  // Guessing while signed in is limited too.
  const guesser = await createUser(s, 'guesser');
  for (let i = 0; i < 5; i += 1) assert.equal((await call(guesser, 'accept_observer_invitation($1)', [`ZZZZZZZ${i}`])).status, 'invalid');
  assert.equal((await call(guesser, 'accept_observer_invitation($1)', ['ZZZZZZZ9'])).status, 'rate_limited');
});

test('guessing with no account is limited, by place and in all', async () => {
  const x = await school();
  const made = await invite(x, { name: 'Dana', students: [x.kim] });
  for (let i = 0; i < 60; i += 1) await anon('observer_invitation_info($1)', ['ZZZZZZZZ'], '198.51.100.7');
  assert.equal((await anon('observer_invitation_info($1)', [made.code], '198.51.100.7')).status, 'rate_limited');
  assert.equal((await anon('join_as_observer($1, $2, $3, $4)', [made.code, 'Dana', newEmail('d'), 'long enough 1'], '198.51.100.7')).status, 'rate_limited');
  assert.equal((await anon('observer_invitation_info($1)', [made.code], '198.51.100.8')).status, 'ok', 'someone else is fine');
  await s.owner("insert into public.observer_join_tries (from_hash) select 'x' || n from generate_series(1, 1000) n");
  assert.equal((await anon('observer_invitation_info($1)', [made.code], '198.51.100.8')).status, 'rate_limited');
});

test('a student who has not signed in yet: linked when they first join a class with that email', async () => {
  const x = await school();
  const kidEmail = newEmail('ada');
  const email = newEmail('jean');
  const made = await invite(x, { name: 'Jean Webb', email, students: [], waiting: [kidEmail.toUpperCase()] });
  assert.deepEqual([made.students, made.waiting], [[], [kidEmail]]);
  assert.equal((await anon('observer_invitation_info($1)', [made.code])).waiting, 1);
  assert.equal((await join(made.code, email, { name: 'Jean Webb' })).status, 'joined');
  const jean = await idOf(email);
  assert.deepEqual(await links(jean), []);
  let [row] = (await line(x, 'Jean Webb')).filter((r) => r.id === jean);
  assert.deepEqual(row.students.map((k) => [k.name, Boolean(k.line_id)]), [[kidEmail, true]]);

  const [{ id: ada }] = await s.owner(
    `insert into auth.users (id, aud, role, email, email_confirmed_at) values (gen_random_uuid(), 'authenticated', 'authenticated', $1, now()) returning id`, [kidEmail]);
  assert.deepEqual(await links(jean), [], 'an account alone changes nothing');
  await s.as(ada, 'select public.join_class($1)', [x.c.periods[0].code]);
  assert.deepEqual(await links(jean), [ada]);
  [row] = (await line(x, 'Jean Webb')).filter((r) => r.id === jean);
  assert.deepEqual(row.students.map((k) => k.id), [ada], 'listed once, by name');

  // Joined after the student did: linked at once. And taken off before: never.
  const late = newEmail('late');
  const kid2 = newEmail('kid2');
  const m2 = await invite(x, { name: 'Late', email: late, students: [], waiting: [kid2, kidEmail] });
  assert.equal(m2.students.length, 1, 'Ada has signed in since');
  const [l2] = (await line(x, 'Late')).filter((r) => r.id === m2.id);
  await call(x.office, 'set_invited_student($1, false)', [l2.students.find((k) => k.name === kid2).line_id]);
  await join(m2.code, late, { name: 'Late' });
  const [{ id: second }] = await s.owner(
    `insert into auth.users (id, aud, role, email, email_confirmed_at) values (gen_random_uuid(), 'authenticated', 'authenticated', $1, now()) returning id`, [kid2]);
  await s.as(second, 'select public.join_class($1)', [x.c.periods[0].code]);
  assert.deepEqual(await links(await idOf(late)), [ada]);
});

test('an email address nobody has checked opens nothing', async () => {
  const x = await school();
  // Invited with no email: they type a teacher's address, before that teacher ever signs up.
  const victim = newEmail('new-teacher');
  const made = await invite(x, { name: 'Mallory', students: [x.kim] });
  assert.equal((await join(made.code, victim)).status, 'joined');
  const mallory = await idOf(victim);
  // Not a teacher, even with the invitation; not office staff; not a student someone else is waiting for.
  const code = await call(admin, 'create_teacher_invite($1)', [victim]);
  assert.equal((await call(mallory, 'redeem_teacher_invite($1)', [code])).status, 'invalid');
  await call(admin, 'add_office_staff($1)', [victim]);
  assert.equal(await call(mallory, 'am_i_office()'), false);
  // An invitation for that address goes to whoever has the code, never straight to the account.
  assert.equal((await invite(x, { name: 'New Teacher', email: victim, students: [x.leo] })).status, 'invited');
  assert.deepEqual(await links(mallory), [x.kim]);

  // With Google, the address's owner takes the account over: the old password goes.
  assert.equal(await call(mallory, 'prove_my_email()'), false);
  await s.owner(`insert into auth.identities (user_id, provider_id, provider, identity_data) values ($1, 'g1', 'google', $2)`, [mallory, JSON.stringify({ email: victim, email_verified: true })]);
  assert.equal(await call(mallory, 'prove_my_email()'), true);
  assert.equal((await s.owner('select encrypted_password from auth.users where id = $1', [mallory]))[0].encrypted_password, '');
  assert.equal(await call(mallory, 'prove_my_email()'), false, 'once');
  assert.equal((await call(mallory, 'redeem_teacher_invite($1)', [code])).status, 'redeemed');
});

test('joined with a different email: the office is told, and can say it is right', async () => {
  const x = await school();
  const made = await invite(x, { name: 'Mina Cho', email: newEmail('mina'), students: [x.kim] });
  const other = newEmail('mcho88');
  await join(made.code, other, { name: 'Mina Cho' });
  const mina = await idOf(other);
  const look = async () => (await line(x, 'Mina Cho')).find((r) => r.id === mina);
  assert.deepEqual([(await look()).different_email, (await look()).email], [true, other]);
  await call(x.office, 'confirm_observer_email($1)', [mina]);
  assert.equal((await look()).different_email, false);
  // An admin who changes the address knows whose it is: nothing to check.
  await s.owner('update public.observer_invitations set email_ok_at = null where accepted_by = $1', [(await look()).id]);
  assert.equal((await look()).different_email, true);
  await call(admin, 'admin_change_email($1, $2)', [(await look()).id, newEmail('moved')]);
  assert.equal((await call(x.office, 'office_observers()')).some((o) => o.different_email), false);
});

test('a sign-in link: for observers only, once, for a day', async () => {
  const x = await school();
  const email = newEmail('dana');
  const made = await invite(x, { name: 'Dana Park', email, students: [x.kim] });
  await join(made.code, email);
  const dana = await idOf(email);
  const first = await call(x.office, 'make_observer_sign_in_link($1)', [dana]);
  const second = await call(x.office, 'make_observer_sign_in_link($1)', [dana]);
  assert.match(second.token, /^[0-9a-f]{64}$/);
  assert.equal(await anon('observer_sign_in_link_name($1)', [first.token]), null, 'the new one stops the last');
  assert.equal(await anon('observer_sign_in_link_name($1)', [second.token]), 'Dana Park');
  assert.equal(await anon('observer_sign_in_link_name($1)', [second.token]), 'Dana Park', 'looking uses nothing up');
  const used = await anon('use_observer_sign_in_link($1)', [second.token]);
  assert.equal(used.email, email);
  const [{ ok }] = await s.owner('select encrypted_password = extensions.crypt($2, encrypted_password) as ok from auth.users where id = $1', [dana, used.password]);
  assert.equal(ok, true);
  assert.equal(await anon('use_observer_sign_in_link($1)', [second.token]), null);
  const third = await call(x.office, 'make_observer_sign_in_link($1)', [dana]);
  await s.owner("update public.observer_sign_in_links set expires_at = now() - interval '1 minute' where observer_id = $1 and used_at is null", [dana]);
  assert.equal(await anon('use_observer_sign_in_link($1)', [third.token]), null, 'a day old');

  // Never into a teacher's, an admin's, the office's or a student's account.
  const boss = await createAdmin(s);
  for (const who of [x.teacher, boss, x.office, x.leo]) {
    await linkObserver(s, who, x.kim);
    await rejects(call(x.office, 'make_observer_sign_in_link($1)', [who]), '23514');
  }
  await rejects(call(x.office, 'make_observer_sign_in_link($1)', [await createUser(s, 'nobody')]), '42501');
  // Their sign-in is off (Admin › People): no new link, and one already made is dead until it's back on.
  const off = await call(x.office, 'make_observer_sign_in_link($1)', [dana]);
  await call(admin, 'admin_set_sign_in($1, false)', [dana]);
  await rejects(call(x.office, 'make_observer_sign_in_link($1)', [dana]), '23514', /turned off/);
  assert.equal(await anon('use_observer_sign_in_link($1)', [off.token]), null);
  await call(admin, 'admin_set_sign_in($1, true)', [dana]);
  assert.equal(await anon('observer_sign_in_link_name($1)', [off.token]), 'Dana Park');
  // Made, and then they became office staff: refused when used.
  const fourth = await call(x.office, 'make_observer_sign_in_link($1)', [dana]);
  await call(admin, 'add_office_staff($1)', [email]);
  assert.equal(await anon('use_observer_sign_in_link($1)', [fourth.token]), null);
});

test('what the office may not do: a non-student, the student as their own observer, too many', async () => {
  const x = await school();
  await rejects(invite(x, { name: 'A', students: [x.teacher] }), '42501');
  await rejects(invite(x, { name: 'A', students: [] }), '22023');
  await rejects(invite(x, { name: '', students: [x.kim] }), '22023');
  await rejects(invite(x, { name: 'A', email: 'nope', students: [x.kim] }), '22023');
  await rejects(invite(x, { name: 'A', email: await emailOf(x.kim), students: [x.kim] }), '22023', /own/);
  await rejects(call(x.office, 'make_observer_invitations($1)', ['[]']), '22023');
  const dana = await createUser(s, 'dana');
  await linkObserver(s, dana, x.kim);
  await rejects(call(x.office, 'set_observer_student($1, $2, true)', [dana, x.teacher]), '42501');
  await rejects(call(x.office, 'set_observer_student($1, $2, true)', [x.kim, x.leo]), '42501', undefined);
  // All or nothing: one bad line leaves no invitations behind.
  const before = (await s.owner('select count(*)::int as n from public.observer_invitations'))[0].n;
  await rejects(call(x.office, 'make_observer_invitations($1)', [JSON.stringify([{ name: 'Good', students: [x.kim] }, { name: 'Bad', students: [] }])]), '22023');
  assert.equal((await s.owner('select count(*)::int as n from public.observer_invitations'))[0].n, before);
});

test('students and teachers see who follows, and who was invited; only a student\'s own teachers', async () => {
  const x = await school();
  const email = newEmail('dana');
  await join((await invite(x, { name: 'Dana Park', email, students: [x.kim] })).code, email);
  const chris = await invite(x, { name: 'Chris Doyle', email: newEmail('chris'), students: [x.kim] });
  const mine = await call(x.kim, 'my_family()');
  assert.deepEqual([mine.parents.map((p) => p.name), mine.invited.map((p) => p.name)], [['Dana Park'], ['Chris Doyle']]);
  assert.ok(!JSON.stringify(mine).includes('@'), 'a student gets names, not addresses');
  const seen = await call(x.teacher, 'student_observers($1)', [x.kim]);
  assert.deepEqual([seen.joined.map((p) => [p.name, p.email]), seen.invited.map((p) => p.name)], [[['Dana Park', email]], ['Chris Doyle']]);
  assert.equal(await call(await createTeacher(s, admin), 'student_observers($1)', [x.kim]), null);
  await rejects(call(x.kim, 'student_observers($1)', [x.kim]), '42501');
  await rejects(call(x.office, 'student_observers($1)', [x.kim]), '42501');
  // An expired one isn't listed.
  await s.owner("update public.observer_invitations set invited_at = now() - interval '31 days', expires_at = now() - interval '1 day' where id = $1", [chris.id]);
  assert.deepEqual((await call(x.kim, 'my_family()')).invited, []);
});

test('Home: new scores and Dismiss are for a linked observer only', async () => {
  const x = await school();
  const dana = await createUser(s, 'dana');
  await linkObserver(s, dana, x.kim);
  assert.deepEqual(await call(dana, 'observer_new_scores($1)', [x.kim]), []);
  assert.equal(await call(dana, 'observer_new_scores($1)', [x.leo]), null);
  assert.equal(await call(x.leo, 'observer_new_scores($1)', [x.kim]), null);
  assert.deepEqual(await call(dana, 'observer_work($1)', [x.kim]), []);
  assert.equal(await call(dana, 'observer_work($1)', [x.leo]), null);
  assert.equal(await call(x.kim, 'observer_work($1)', [x.kim]), null);
  // Asked as the student, then the observer is themselves again.
  await s.begin(dana);
  await s.query('select public.observer_new_scores($1)', [x.kim]);
  assert.equal((await s.query('select auth.uid() as id'))[0].id, dana);
  await s.rollback();
  const id = await call(dana, "dismiss_from_home('observed', $1, '{}')", [`${x.kim}:abc`]);
  assert.ok(id);
  await rejects(call(x.kim, "dismiss_from_home('observed', 'x', '{}')"), '42501');
  await call(dana, 'put_back_on_home($1)', [id]);
  assert.equal((await s.as(dana, 'select 1 from public.home_dismissals')).length, 0);
});

test('the office\'s phone and email: anyone reads them, an admin sets them', async () => {
  await call(admin, "save_school_office('Test School', ' 555-0100 ', 'office@school.test')");
  const { look, ...office } = await anon('school_office_contact()');
  assert.deepEqual(office, { school_name: 'Test School', phone: '555-0100', email: 'office@school.test' });
  // No color or logo yet: it looks as STEMwise does.
  assert.deepEqual([look.name, look.color, look.logo], ['Test School', null, null]);
});
