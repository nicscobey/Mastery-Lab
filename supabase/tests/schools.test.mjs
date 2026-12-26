// Many schools (docs/many-schools-design.md; migrations 20271215120000 to
// 20271217120000). Two full schools side by side: nobody at one can see or
// change anything of the other's, whatever function they call with whatever id.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './lib/db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver } from './lib/fixtures.mjs';

let s;
let A;
let B;
let staff;
const tag = crypto.randomUUID().slice(0, 6);
const rejects = (promise, code, part) => assert.rejects(promise, (e) => e.code === code && (!part || e.message.includes(part)), `expected ${code} ${part ?? ''}`);
const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
const call = async (uid, fn, params = []) => (await one(uid, `select public.${fn} as r`, params)).r;
const emailOf = async (id) => (await s.owner('select email from auth.users where id = $1', [id]))[0].email;
const signUp = async (email) => {
  const id = crypto.randomUUID();
  await s.owner(`insert into auth.users (id, aud, role, email, email_confirmed_at) values ($1, 'authenticated', 'authenticated', $2, now())`, [id, email]);
  return id;
};
const rename = (id, name) => s.owner('update public.profiles set display_name = $2 where id = $1', [id, name]);
const year = async () => (await s.owner('select private.current_school_year() as y'))[0].y;
const PDF = Buffer.from(`%PDF-1.4\n${' '.repeat(200)}`).toString('base64');
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(100, 1)]).toString('base64');
const CHOICES = {
  late: null, late_fixed: false, comparison_on: true, comparison_fixed: false, after_close_on: false, after_close_fixed: false,
  games_on: true, games_fixed: false, observers_on: true, teachers_make_classes: false,
};

/** Fills a school with one of everything an admin or a teacher can name. */
async function fill(school, admin, word) {
  const y = await year();
  const x = { school, admin, word };
  await rename(admin, `Admin ${word}`);
  x.teacher = await createTeacher(s, admin);
  await rename(x.teacher, `Teacher ${word}`);
  x.course = await createCourse(s, x.teacher, `Chemistry ${word}`, ['Period 1', 'Period 2'], y);
  x.old = await createCourse(s, x.teacher, `Old class ${word}`, ['Period 5'], '2024-25');
  x.student = await enrollStudent(s, x.course.periods[0].code, `student-${word}`);
  await rename(x.student, `Student ${word}`);
  x.observer = await createUser(s, `observer-${word}`);
  await rename(x.observer, `Observer ${word}`);
  await linkObserver(s, x.observer, x.student);
  const skill = await createObjective(s, x.teacher, 10, `Skill ${word}`, x.course.courseId);
  x.review = await createPublishedReview(s, x.teacher, [skill.objectiveId], `Practice ${word}`, x.course.courseId);
  x.assignment = await createAssignment(s, x.teacher, { reviewId: x.review, classId: x.course.periods[0].id });
  // A lesson, with an answer only this school's people may read.
  const lesson = (await s.as(x.teacher, "select public.add_lab_activity($1, null, 'lesson-mole-ratios') as id", [x.course.courseId]))[0].id;
  x.lesson = (await s.as(x.teacher, "select public.create_lab_assignment($1, $2, now() - interval '1 day', now() + interval '1 day', true, true) as id", [lesson, x.course.periods[0].id]))[0].id;
  x.attempt = (await call(x.student, "start_lab_attempt('lesson-mole-ratios', '1.0.0', 'guided', false, $1)", [x.lesson])).attempt_id;
  await call(x.student, "answer_lesson_question($1, 1, 'q1.a', $2::jsonb)", [x.attempt, JSON.stringify({ given: [word] })]);
  x.invite = await call(admin, 'create_teacher_invite($1)', [`newteacher-${word}@school.test`]);
  await call(admin, 'admin_make_classes($1, $2::jsonb)', [y, JSON.stringify([{ name: `Planned ${word}`, periods: ['Period 3'] }])]);
  await call(admin, 'add_office_staff($1)', [`office-${word}@school.test`]);
  await call(admin, "save_school_office($1, '555-0100', $2)", [`${word} High School`, `office-${word}@school.test`]);
  x.help = await call(x.teacher, "send_help('idea', $1, '/x', 'Home', 'Chrome', '', null)", [`An idea ${word}`]);
  await call(admin, 'make_observer_invitations($1::jsonb)', [JSON.stringify([{ name: `Waiting ${word}`, email: `waiting-${word}@school.test`, students: [x.student], waiting: [`notyet-${word}@school.test`] }])]);
  await call(admin, "save_term_dates(null, $1, $2, $3, $4, $5)", [`${y.slice(0, 4)}-08-14`, `${y.slice(0, 4)}-12-18`, `20${y.slice(5)}-01-05`, `20${y.slice(5)}-06-04`, y]);
  // Someone who teaches and is an admin, like the person who runs a small school.
  x.both = await createTeacher(s, admin);
  await rename(x.both, `Both ${word}`);
  await call(admin, 'admin_set_admin($1, true)', [x.both]);
  return x;
}

before(async () => {
  s = await Session.open('schools');
  const admin = await createAdmin(s);
  // The first admin there was is staff; in a fresh database there's no one yet.
  staff = await createAdmin(s);
  await s.owner('insert into public.stemwise_staff (user_id) values ($1) on conflict do nothing', [staff]);
  const [{ id: first }] = await s.owner("select id from public.schools where not practice order by created_at limit 1");
  A = await fill(first, admin, `Oakridge${tag}`);

  // A second school the way staff add one: empty, then an agreement and its first admin.
  const second = await call(staff, "staff_add_school($1, $2::text[], 'America/New_York')", [`Lakeside${tag} Middle School`, [`lakeside${tag}.org`]]);
  const code = await call(staff, 'staff_invite_admin($1, $2)', [second, `adminb-${tag}@school.test`]);
  const adminB = await signUp(`adminb-${tag}@school.test`);
  assert.equal((await call(adminB, 'redeem_teacher_invite($1)', [code])).status, 'redeemed');
  assert.equal((await s.owner('select opened_at from public.schools where id = $1', [second]))[0].opened_at, null, 'not open without its agreement');
  await call(staff, "staff_set_agreement($1, '2026-01-05', 'signed.pdf', $2)", [second, PDF]);
  assert.notEqual((await s.owner('select opened_at from public.schools where id = $1', [second]))[0].opened_at, null);
  B = await fill(second, adminB, `Lakeside${tag}`);
});
after(async () => {
  // The other files' tests are one school's: a practice school is nobody's by default.
  await s.owner('update public.schools set practice = true where id = $1', [B?.school]);
  await s.close();
});

test('everyone is at their own school, and an admin sees only theirs', async () => {
  for (const [me, other] of [[A, B], [B, A]]) {
    const at = await s.owner('select user_id from public.school_members where school_id = $1', [me.school]);
    const ids = at.map((r) => r.user_id);
    for (const p of [me.admin, me.teacher, me.student, me.observer]) assert.ok(ids.includes(p));
    for (const p of [other.admin, other.teacher, other.student, other.observer]) assert.ok(!ids.includes(p));
    const people = JSON.stringify(await call(me.admin, 'admin_people($1, null, 200, 0)', [tag]));
    assert.ok(people.includes(me.word));
    assert.ok(!people.includes(other.word));
    for (const p of [other.teacher, other.student, other.observer]) assert.equal(await call(me.admin, 'admin_person($1)', [p]), null);
    // Straight from the tables, too.
    for (const table of ['profiles', 'user_roles', 'parent_links', 'teacher_invitations', 'school_grading', 'term_dates', 'planned_classes', 'admin_changes', 'course_grading', 'courses', 'classes']) {
      const cols = table === 'teacher_invitations' ? 'id, email, created_by, accepted_by' : '*';
      const rows = JSON.stringify(await s.as(me.admin, `select ${cols} from public.${table}`));
      for (const secret of [other.word, other.admin, other.teacher, other.student, other.observer, other.course.courseId]) assert.ok(!rows.includes(secret), `${table} shows ${secret}`);
    }
  }
});

test('lesson answers stay at their school', async () => {
  for (const [me, other] of [[A, B], [B, A]]) {
    for (const uid of [me.admin, me.teacher, me.both, me.student, me.observer]) {
      assert.deepEqual(await s.as(uid, 'select 1 from public.lesson_answers where attempt_id = $1', [other.attempt]), []);
    }
    const own = await s.as(me.teacher, 'select answer from public.lesson_answers where attempt_id = $1', [me.attempt]);
    assert.deepEqual(own.map((r) => r.answer), [{ given: [me.word] }]);
    await assert.rejects(call(other.student, "answer_lesson_question($1, 2, 'q2.a', '{\"given\": [\"1\"]}')", [me.attempt]), (e) => e.code === '42501');
  }
});

/** Everything of a school's that has an id, by table. */
async function idsOf(x) {
  const tables = (await s.owner(`select t.table_name as name,
      array_agg(c.column_name::text) as cols from information_schema.tables t join information_schema.columns c using (table_schema, table_name)
     where t.table_schema = 'public' and t.table_type = 'BASE TABLE' group by 1`));
  const ids = new Map();
  for (const t of tables) {
    if (!t.cols.includes('id')) continue;
    const by = t.cols.includes('school_id') ? 'school_id = $1' : t.cols.includes('course_id') ? 'course_id in (select id from public.courses where school_id = $1)'
      : t.cols.includes('class_id') ? 'class_id in (select c.id from public.classes c join public.courses co on co.id = c.course_id where co.school_id = $1)' : null;
    if (!by) continue;
    const rows = await s.owner(`select id::text as id from public.${t.name} where ${by} limit 1`, [x.school]);
    if (rows[0] && /^[0-9a-f-]{36}$/.test(rows[0].id)) ids.set(t.name, rows[0].id);
  }
  for (const r of await s.owner('select distinct on (kind) kind, id::text as id from private.refs where teacher_id = $1 order by kind, id', [x.teacher])) ids.set(`ref ${r.kind}`, r.id);
  ids.set('course', x.course.courseId).set('old course', x.old.courseId).set('period', x.course.periods[0].id).set('teacher', x.teacher).set('student', x.student)
    .set('lesson', x.lesson).set('lesson attempt', x.attempt).set('observer', x.observer).set('admin', x.admin).set('review', x.review).set('assignment', x.assignment).set('school', x.school);
  return ids;
}

// Rows this connection has written, even if taken back since.
const WRITES_INTO = (v) => `select coalesce(sum(t.n_tup_ins + t.n_tup_upd + t.n_tup_del), 0)::int into ${v} from pg_catalog.pg_stat_xact_user_tables t where t.schemaname = 'public';`;

/** What each id gets from it: the answer or the refusal, and how many rows it wrote. Each is taken back before the next. */
async function tryIt(uid, f, ids, yes, y) {
  const value = (type) => {
    if (type === 'uuid') return '#';
    if (type === 'uuid[]') return '{#}';
    if (type === 'jsonb') return '["#"]';
    if (type.endsWith('[]')) return '{}';
    if (type === 'text') return y;
    if (type === 'boolean') return String(yes);
    if (['integer', 'smallint', 'bigint', 'numeric', 'double precision'].includes(type)) return '1';
    if (type === 'date') return '2026-10-01';
    if (type === 'timestamp with time zone') return '2026-10-01T12:00:00Z';
    return type === 'interval' ? '1 day' : null;
  };
  const args = (f.types ?? []).map((t) => (value(t) === null ? `null::${t}` : `'${value(t)}'::${t}`)).join(', ');
  return s.as(uid, 'select id, said, wrote from pg_temp.try_each($1, $2::text[])', [`select jsonb_agg(to_jsonb(x)) from public.${f.name}(${args}) x`, ids]);
}

const TRY_EACH = `
  create function pg_temp.try_each(p_sql text, p_ids text[]) returns table (id text, said text, wrote integer) language plpgsql as $$
  declare
    v_before integer;
    v_said   jsonb;
  begin
    foreach id in array p_ids loop
      said := null; wrote := 0; v_said := null;
      begin
        ${WRITES_INTO('v_before')}
        execute replace(p_sql, '#', id) into v_said;
        ${WRITES_INTO('wrote')}
        wrote := wrote - v_before;
        raise exception 'take it back';
      exception when others then
        said := case when sqlerrm = 'take it back' then coalesce(v_said::text, 'nothing') else sqlstate || ' ' || sqlerrm end;
      end;
      return next;
    end loop;
  end $$`;

// Different for a real id of another school's, and right that it is.
const KNOWN = new Set([
  // Removing a mark that's gone is fine (an Undo after a remove). Someone else's is refused, so a
  // teacher who has just left a class isn't told a mark was removed when it's still there.
  'remove_hand_in_mark',
]);

test('no function, given any id of the other school, shows or changes anything of theirs, or says it exists', async () => {
  const fns = await s.owner(`select p.proname as name,
      (select array_agg(t::regtype::text order by o) from unnest(p.proargtypes::oid[]) with ordinality u(t, o)) as types
    from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE') order by 1`);
  assert.ok(fns.length > 500);
  await s.query(TRY_EACH);
  await s.query('grant execute on function pg_temp.try_each(text, text[]) to authenticated');
  const y = await year();
  const problems = new Set();
  // What changes from one call to the next: ids it makes, times and codes.
  const plain = (r, id) => r.said.replaceAll(id, '#').replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d{4}-\d\d-\d\dT[\d:.+Z-]+|"[0-9a-f]{32,}"/g, '*');
  for (const [me, other] of [[A, B], [B, A]]) {
    const ids = await idsOf(other);
    assert.ok(ids.size > 24, [...ids.keys()].join(' '));
    const everyId = [...ids.values()];
    for (const uid of me === A ? [me.both, me.teacher] : [me.admin]) {
      for (const f of fns) {
        const takesId = (f.types ?? []).some((t) => ['uuid', 'uuid[]', 'jsonb'].includes(t));
        for (const yes of f.types?.includes('boolean') ? [true, false] : [true]) {
          const nobody = crypto.randomUUID();
          const kinds = takesId ? [...ids] : [];
          const [usual, ...rest] = await tryIt(uid, f, [nobody, ...kinds.map(([, id]) => id)], yes, y);
          if (usual.said.includes(other.word) || everyId.some((v) => usual.said.includes(v))) problems.add(`${f.name}: shows ${usual.said.slice(0, 200)}`);
          rest.forEach((r, i) => {
            const [kind, id] = kinds[i];
            if (r.said.includes(other.word) || everyId.some((v) => v !== id && r.said.includes(v))) problems.add(`${f.name} (${kind}): shows ${r.said.slice(0, 200)}`);
            if (r.wrote !== usual.wrote) problems.add(`${f.name} (${kind}): wrote ${r.wrote} rows, not ${usual.wrote}`);
            if (plain(r, id) !== plain(usual, nobody)) problems.add(`${f.name} (${kind}): ${r.said.slice(0, 120)}, not ${usual.said.slice(0, 120)}`);
          });
        }
      }
    }
  }
  assert.deepEqual([...problems].filter((p) => !KNOWN.has(p.split(/[ :]/)[0])), []);
});

/** A class an admin makes for a teacher at their school. */
async function classFor(admin, teacher, name) {
  const y = await year();
  await call(admin, 'admin_make_classes($1, $2::jsonb)', [y, JSON.stringify([{ name, periods: ['Period 1'], teacher_id: teacher }])]);
  return { courseId: (await s.owner('select id from public.courses where teacher_id = $1 and name = $2', [teacher, name]))[0].id };
}

/** A teacher at both schools. */
async function teachesAtBoth() {
  const id = await createTeacher(s, A.admin);
  await rename(id, `Osei ${tag}`);
  const code = await call(B.admin, 'create_teacher_invite($1)', [await emailOf(id)]);
  assert.equal((await call(id, 'redeem_teacher_invite($1)', [code])).status, 'redeemed');
  return id;
}

test('a teacher at two schools works in one at a time, and changes between them', async () => {
  const osei = await teachesAtBoth();
  const at = async () => (await call(osei, 'my_schools()')).school.id;
  assert.equal(await at(), B.school, 'the school they just joined opens');
  const lake = await classFor(B.admin, osei, `Lake physics ${tag}`);
  await call(osei, 'choose_school($1)', [A.school]);
  assert.equal(await at(), A.school);
  const oak = await classFor(A.admin, osei, `Oak physics ${tag}`);
  const schoolOf = async (id) => (await s.owner('select school_id from public.courses where id = $1', [id]))[0].school_id;
  assert.deepEqual([await schoolOf(lake.courseId), await schoolOf(oak.courseId)], [B.school, A.school]);
  const seen = async () => (await s.as(osei, 'select id from public.courses')).map((r) => r.id);
  assert.deepEqual(await seen(), [oak.courseId]);
  assert.equal((await call(osei, 'class_elsewhere($1)', [lake.courseId])).name, `Lakeside${tag} High School`);
  assert.equal(await call(osei, 'class_elsewhere($1)', [oak.courseId]), null);
  assert.equal(await call(osei, 'class_elsewhere($1)', [B.course.courseId]), null, 'not theirs');
  assert.equal(await call(osei, 'class_access($1)', [lake.courseId]), null, 'out of sight until they change to it');
  await call(osei, 'choose_school($1)', [B.school]);
  assert.deepEqual(await seen(), [lake.courseId]);
  assert.equal((await call(osei, 'class_access($1)', [lake.courseId])).role, 'main');
  const list = (await call(osei, 'my_schools()')).schools;
  assert.equal((await call(osei, 'my_schools()')).staff, false);
  assert.deepEqual(list.map((x) => [x.id, x.teacher, x.admin]).sort(), [[A.school, true, false], [B.school, true, false]].sort());
  assert.deepEqual(await call(osei, 'schools_waiting()'), { [A.school]: 0, [B.school]: 0 });
  assert.equal(await at(), B.school, 'counting doesn’t change where they are');
  // Copying from one school to the other isn't possible.
  await rejects(call(osei, 'copy_class($1, $2)', [lake.courseId, oak.courseId]), '22023', 'another school');
  // Each admin sees them as a teacher, with only their own school's classes, and can't change an account that's also the other's.
  for (const [x, own, not] of [[A, oak, lake], [B, lake, oak]]) {
    const person = await call(x.admin, 'admin_person($1)', [osei]);
    assert.equal(person.elsewhere, true);
    const said = JSON.stringify(person);
    assert.ok(said.includes(own.courseId) && !said.includes(not.courseId));
    await rejects(call(x.admin, 'admin_set_sign_in($1, false)', [osei]), '55000', 'also at another school');
    await rejects(call(x.admin, 'admin_rename_person($1, $2)', [osei, 'X']), '55000');
    await rejects(call(x.admin, 'admin_change_email($1, $2)', [osei, 'x@y.test']), '55000');
  }
  await rejects(call(A.teacher, 'choose_school($1)', [B.school]), '42501');
  // An admin at one of them isn't one at the other.
  await call(A.admin, 'admin_set_admin($1, true)', [osei]);
  await rejects(call(osei, 'admin_people(null, null, 10, 0)'), '42501');
  await call(osei, 'choose_school($1)', [A.school]);
  assert.ok(!JSON.stringify(await call(osei, 'admin_people($1, null, 200, 0)', [tag])).includes(B.word));
  await call(A.admin, 'admin_set_admin($1, false)', [osei]);
  await rejects(call(osei, 'admin_people(null, null, 10, 0)'), '42501');
});

test('a student at two schools sees both classes together; an observer sees all their students', async () => {
  const kim = await enrollStudent(s, A.course.periods[1].code, 'kim');
  assert.equal((await call(kim, 'join_class($1)', [B.course.periods[1].code])).status, 'joined');
  assert.deepEqual((await s.as(kim, 'select id from public.courses')).map((r) => r.id).sort(), [A.course.courseId, B.course.courseId].sort());
  const dana = await createUser(s, 'dana');
  await linkObserver(s, dana, A.student);
  await linkObserver(s, dana, B.student);
  assert.equal((await call(dana, 'my_linked_students()')).length, 2);
  assert.deepEqual((await call(dana, 'my_linked_students()')).map((x) => x.schools.length), [1, 1]);
  // Each office sees the observer with its own student only, and can't make a sign-in link that opens both.
  for (const [x, o] of [[A, B], [B, A]]) {
    const office = JSON.stringify(await call(x.admin, 'office_observers()'));
    assert.ok(office.includes(x.student) && !office.includes(o.student) && !office.includes(o.word));
    await rejects(call(x.admin, 'make_observer_sign_in_link($1)', [dana]), '23514', 'another school');
  }
  // Off for a school, and its students are out of sight; on again, and they're back.
  await call(B.admin, 'save_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, observers_on: false })]);
  assert.deepEqual((await call(dana, 'my_linked_students()')).map((x) => x.id), [A.student]);
  assert.equal(await call(dana, 'parent_student_view($1)', [B.student]), null);
  await rejects(call(B.admin, 'make_observer_invitations($1::jsonb)', [JSON.stringify([{ name: 'X', students: [B.student] }])]), '55000');
  await call(B.admin, 'undo_school_choices()');
  assert.equal((await call(dana, 'my_linked_students()')).length, 2);
});

test('each school has its own grading, dates, office and years', async () => {
  const y = await year();
  const before = await call(B.admin, 'admin_grading()');
  await s.owner(`update public.school_grading set settings = jsonb_set(settings, '{a_marker}', '1') where school_id = $1`, [A.school]);
  assert.deepEqual(await call(B.admin, 'admin_grading()'), before);
  await s.owner(`update public.school_grading set settings = settings - 'a_marker' where school_id = $1`, [A.school]);
  await call(A.admin, 'save_term_dates(null, $1, $2, $3, $4, $5)', [`${y.slice(0, 4)}-08-20`, `${y.slice(0, 4)}-12-18`, `20${y.slice(5)}-01-05`, `20${y.slice(5)}-06-04`, y]);
  assert.equal((await call(A.admin, 'admin_terms($1)', [y])).dates.starts_on, `${y.slice(0, 4)}-08-20`);
  assert.equal((await call(B.admin, 'admin_terms($1)', [y])).dates.starts_on, `${y.slice(0, 4)}-08-14`);
  const anon = async (slug) => {
    await s.begin();
    try {
      await s.query('set local role anon');
      return (await s.query('select public.school_office_contact($1) as r', [slug]))[0].r;
    } finally {
      await s.rollback();
    }
  };
  assert.equal(await anon(null), null, 'with two schools, the main sign-in page names neither');
  await call(staff, "staff_save_school($1, $2, $3, $4::text[], 'America/New_York')", [B.school, `Lakeside${tag} High School`, `lakeside-${tag}`, [`lakeside${tag}.org`]]);
  assert.equal((await anon(`Lakeside-${tag}`)).phone, '555-0100');
  assert.equal(await anon('nowhere'), null);
  // Someone with the school's email belongs to it from their first sign-in.
  const id = await signUp(`new.person@lakeside${tag}.org`);
  assert.equal((await call(id, 'my_schools()')).school.id, B.school);
  const nobody = await signUp(`someone-${tag}@gmail.com`);
  assert.equal((await call(nobody, 'my_schools()')).school, null);
});

test('name, color and logo: an admin’s own school, checked', async () => {
  const look = await call(A.admin, 'save_school_look($1, $2, $3, $4)', [`Oakridge${tag} High School`, 'Oakridge High', '#6B1A2B', PNG]);
  assert.deepEqual([look.short, look.color], ['Oakridge High', '#6b1a2b']);
  assert.equal((await call(A.student, 'my_schools()')).school.color, '#6b1a2b');
  assert.equal((await call(B.student, 'my_schools()')).school.color, null);
  assert.equal(await call(B.student, 'school_logo($1)', [look.logo]), PNG);
  await rejects(call(A.admin, 'save_school_look($1, $2, $3)', ['X', '', 'maroon']), '22023', 'color code');
  await rejects(call(A.admin, 'save_school_look($1, $2, $3, $4)', ['X', '', null, Buffer.from('<svg onload="x"></svg>'.repeat(9)).toString('base64')]), '22023', 'picture');
  await rejects(call(A.teacher, 'save_school_look($1, $2, $3)', ['X', '', null]), '42501');
  assert.equal((await call(A.admin, 'save_school_look($1, $2, $3, null, true)', [`Oakridge${tag} High School`, '', null])).logo, null);
});

test('one calendar for the whole school: every teacher’s is the same as it, and their own marks stay', async () => {
  const y = await year();
  const y0 = y.slice(0, 4);
  // Ana kept her own, with a field trip; Bo never made one.
  const [ana, bo] = [A.teacher, A.both];
  const own = await call(ana, "save_school_calendar($1, 'manual', null, 'America/Los_Angeles', $2, $3)", [y, `${y0}-08-14`, `${y0}-12-18`]);
  const dayA = await call(ana, "add_day_type($1, 'Day A')", [own]);
  const times = (h) => JSON.stringify([{ period: 'Period 1', starts_at: `0${h}:15`, ends_at: `0${h}:45` }, { period: 'Period 2', starts_at: '10:00', ends_at: '10:50' }]);
  await call(ana, 'save_day_type_times($1, $2::jsonb)', [dayA, times(8)]);
  await call(ana, 'fill_school_year($1, $2::uuid[])', [own, [dayA, dayA, dayA, dayA, dayA]]);
  const [{ id: sp }] = await s.owner("select id from public.school_periods where school_calendar_id = $1 and name = 'Period 1'", [own]);
  await call(ana, 'link_school_period($1, $2)', [A.course.periods[0].id, sp]);
  const boClass = await createCourse(s, bo, `Bo ${tag}`, ['Per. 2'], y);

  const offered = await call(A.admin, 'teachers_calendars($1)', [y]);
  // Other tests' calendars are at the same school.
  assert.deepEqual(offered.filter((c) => c.id === own).map((c) => [c.id, c.kinds, c.with_times]), [[own, 1, 1]]);
  assert.deepEqual(await call(B.admin, 'teachers_calendars($1)', [y]), []);
  await rejects(call(B.admin, 'use_calendar_for_school($1)', [own]), '42501');
  const school = await call(A.admin, 'use_calendar_for_school($1)', [own]);
  const mine = async (uid) => (await s.as(uid, 'select * from public.school_calendars where school_year = $1 and teacher_id = $2', [y, uid]))[0];
  const boCal = await mine(bo);
  assert.equal(boCal.from_id, school);
  assert.equal((await mine(ana)).from_id, school);
  assert.equal((await call(ana, 'school_calendar_keeper()')), (await s.owner('select display_name as n from public.profiles where id = $1', [A.admin]))[0].n);
  // Ana's class keeps its link, and Bo's "Per. 2" finds Period 2.
  const [{ n }] = await s.owner('select sp.name as n from public.classes c join public.school_periods sp on sp.id = c.school_period_id where c.id = $1', [boClass.periods[0].id]);
  assert.equal(n, 'Period 2');
  const meets = async (uid, period) => (await s.as(uid, 'select starts_at from public.period_meeting($1, $2)', [period, `${y0}-10-05`]))[0]?.starts_at.toISOString();
  assert.equal(await meets(ana, A.course.periods[0].id), new Date(`${y0}-10-05T08:15:00-07:00`).toISOString());
  assert.equal(await meets(bo, boClass.periods[0].id), new Date(`${y0}-10-05T10:00:00-07:00`).toISOString());

  // A teacher marks a day for their own classes, and can't change the rest.
  await call(ana, 'mark_school_days($1, $2, $2, null)', [own, `${y0}-10-06`]);
  await rejects(call(ana, "add_day_type($1, 'Day B')", [own]), '55000', 'comes from your school');
  await rejects(call(ana, "save_school_calendar($1, 'manual', null, 'America/New_York')", [y]), '55000');
  const [{ id: anaDayA }] = await s.owner('select id from public.day_types where school_calendar_id = $1', [own]);
  await rejects(call(ana, 'save_day_type_times($1, $2::jsonb)', [anaDayA, times(9)]), '55000');
  await rejects(call(ana, 'mark_school_days($1, $2, $2, null)', [school, `${y0}-10-06`]), '42501');

  // An admin changes the times and a day: everyone has it.
  const [{ id: schoolDayA }] = await s.as(A.admin, 'select id from public.day_types where school_calendar_id = $1', [school]);
  await call(A.admin, 'save_day_type_times($1, $2::jsonb)', [schoolDayA, times(9)]);
  await call(A.admin, 'mark_school_days($1, $2, $2, null)', [school, `${y0}-10-07`]);
  assert.equal(await meets(ana, A.course.periods[0].id), new Date(`${y0}-10-05T09:15:00-07:00`).toISOString());
  const off = async (id, date) => (await s.owner('select private.school_day_type($1, $2) as t', [id, date]))[0].t === null;
  assert.deepEqual([await off(own, `${y0}-10-06`), await off(boCal.id, `${y0}-10-06`), await off(own, `${y0}-10-07`), await off(boCal.id, `${y0}-10-07`)], [true, false, true, true]);
  // The other school's admin can't see or touch it.
  assert.deepEqual(await s.as(B.admin, 'select * from public.school_calendars'), []);
  await rejects(call(B.admin, 'stop_school_calendar($1)', [school]), '42501');
  await rejects(call(A.admin, 'mark_school_days($1, $2, $2, null)', [own, `${y0}-10-08`]), '42501', '');

  // Someone who joins later has it too.
  const late = await createTeacher(s, A.admin);
  assert.equal((await mine(late)).from_id, school);
  // Every teacher at the school, other tests' among them, and nobody else.
  const [{ n: teachers }] = await s.owner('select count(*)::int as n from public.school_members m where m.school_id = $1 and m.teacher', [A.school]);
  assert.equal((await call(A.admin, 'school_calendar_use($1)', [school])).teachers, teachers);

  // Back to each keeping their own, as it is now.
  await call(A.admin, 'stop_school_calendar($1)', [school]);
  assert.equal((await mine(ana)).from_id, null);
  assert.equal(await meets(ana, A.course.periods[0].id), new Date(`${y0}-10-05T09:15:00-07:00`).toISOString());
  await call(ana, "add_day_type($1, 'Day B')", [own]);
});

test('choices: usual for new classes, or the same for every class, with one Undo', async () => {
  const y = await year();
  const save = (c) => call(A.admin, 'save_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, ...c })]);
  const of = async (id) => (await s.owner(`select co.show_score_comparison as comparison, co.show_questions_after_close as after_close, co.game_quest as quest, co.game_race as race,
      (select case when lp.late_on then lp.late_percent::float end from public.course_late_policy lp where lp.course_id = co.id) as late from public.courses co where co.id = $1`, [id]))[0];
  const chem = A.course.courseId;
  const was = await of(chem);
  await call(A.teacher, 'set_score_comparison($1, false)', [chem]);

  // The usual for new classes changes nothing in the ones there are.
  const late = { late_percent: 10, late_interval: 'day', lowest_percent: 50 };
  assert.deepEqual(await save({ late, games_on: false }), []);
  assert.deepEqual(await of(chem), { ...was, comparison: false });
  const fresh = await createCourse(s, A.teacher, `Fresh ${tag}`, ['Period 9'], y);
  assert.deepEqual(await of(fresh.courseId), { comparison: true, after_close: false, quest: false, race: false, late: 10 });
  await call(A.teacher, `save_game_settings($1, '{"quest": true}')`, [fresh.courseId]);

  // The same for every class: they change, their teachers are told, and can't change it back.
  const plan = { late, late_fixed: true, comparison_fixed: true, games_on: false };
  const told = await call(A.admin, 'check_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, ...plan })]);
  assert.ok(told.some((t) => t.choice === 'late' && t.course_id === chem) && told.some((t) => t.choice === 'comparison' && t.course_id === chem));
  assert.ok(!told.some((t) => t.course_id === A.old.courseId || t.course_id === B.course.courseId), 'not an old class, nor the other school’s');
  assert.deepEqual(await save(plan), told);
  assert.deepEqual([(await of(chem)).late, (await of(chem)).comparison, (await of(fresh.courseId)).quest], [10, true, true]);
  assert.equal((await of(B.course.courseId)).late, null);
  await rejects(call(A.teacher, 'set_score_comparison($1, false)', [chem]), '55000', 'every class');
  assert.deepEqual((await call(A.teacher, 'class_choices_fixed($1)', [chem])), { late: true, comparison: true, after_close: false, games: false });
  // Their grade for missing work is still theirs to set.
  await call(A.teacher, 'save_late_policy_draft($1, $2::jsonb)', [chem, JSON.stringify({ missing_on: true, missing_percent: 0, late_on: false, late_percent: 10, late_interval: 'day', lowest_percent: 0 })]);
  await call(A.teacher, 'apply_late_policy($1)', [chem]);
  const [lp] = await s.owner('select missing_on, late_on, late_percent::float as p from public.course_late_policy where course_id = $1', [chem]);
  assert.deepEqual(lp, { missing_on: true, late_on: true, p: 10 });
  const news = (await call(A.teacher, 'teacher_news_events()')).choices;
  assert.deepEqual(news.map((x) => x.choice).sort(), ['comparison', 'late']);
  assert.deepEqual((await call(B.teacher, 'teacher_news_events()')).choices, []);

  await call(A.admin, 'undo_school_choices()');
  assert.deepEqual([(await of(chem)).late, (await of(chem)).comparison], [null, false]);
  assert.deepEqual((await call(A.teacher, 'teacher_news_events()')).choices, []);
  await rejects(call(A.admin, 'undo_school_choices()'), 'P0001');
  await save({});
  // No credit until the teacher changes it is the same as no late rule at all; full credit isn't.
  const plain = await createCourse(s, A.teacher, `Plain ${tag}`, ['Period 8'], y);
  assert.ok(!(await call(A.admin, 'check_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, late: null, late_fixed: true })])).some((t) => t.course_id === plain.courseId));
  assert.ok((await call(A.admin, 'check_school_choices($1::jsonb)', [JSON.stringify({ ...CHOICES, late: { late_percent: 0, late_interval: 'day', lowest_percent: 0 }, late_fixed: true })])).some((t) => t.course_id === plain.courseId));

  // Who makes classes.
  await rejects(call(A.teacher, "create_course($1, 'chemistry', $2, array['Period 7'])", [`Mine ${tag}`, y]), '42501');
  await save({ teachers_make_classes: true });
  await call(A.teacher, "create_course($1, 'chemistry', $2, array['Period 7'])", [`Mine ${tag}`, y]);
  await rejects(call(B.teacher, "create_course($1, 'chemistry', $2, array['Period 7'])", [`Mine ${tag}`, y]), '42501');
  await save({});
});

test('staff: only staff, never a student’s name, and every change on the record', async () => {
  for (const uid of [A.admin, A.teacher, A.student]) {
    for (const f of ['staff_schools()', 'staff_list()', 'staff_record_list()', 'staff_help()', "staff_add('x@y.test')", "staff_add_school('X', '{}', 'America/New_York')"]) await rejects(call(uid, f), '42501');
    assert.equal(await call(uid, 'am_i_staff()'), false);
  }
  const all = await call(staff, 'staff_schools()');
  const lake = all.schools.find((x) => x.id === B.school);
  assert.ok(lake.teachers >= 2 && lake.students >= 1);
  const said = JSON.stringify(all);
  for (const hidden of [`Student ${A.word}`, `Student ${B.word}`, `Observer ${B.word}`, `Chemistry ${B.word}`, B.student]) assert.ok(!said.includes(hidden));
  // A note reaches staff only when an admin passes it on, and doesn't say who wrote it.
  assert.deepEqual((await call(staff, 'staff_help()')).filter((n) => n.id === A.help), []);
  await rejects(call(B.admin, 'pass_help_on($1, true)', [A.help]), '42501');
  await call(A.admin, 'pass_help_on($1, true)', [A.help]);
  const [note] = (await call(staff, 'staff_help()')).filter((n) => n.id === A.help);
  assert.equal(note.body, `An idea ${A.word}`);
  assert.ok(!JSON.stringify(note).includes(`Teacher ${A.word}`));
  await call(staff, 'staff_help_done($1, true)', [A.help]);

  await rejects(call(staff, "staff_add_school($1, array['gmail.com'], 'America/New_York')", [`Third ${tag}`]), '22023', 'anyone');
  await rejects(call(staff, "staff_add_school($1, $2::text[], 'America/New_York')", [`Third ${tag}`, [`lakeside${tag}.org`]]), '23505');
  await rejects(call(staff, 'staff_remove($1)', [staff]), '55000');
  await call(staff, 'staff_add($1)', [await emailOf(A.admin)]);
  assert.equal(await call(A.admin, 'am_i_staff()'), true);
  await call(staff, 'staff_remove($1)', [A.admin]);
  const record = await call(staff, 'staff_record_list($1)', [B.school]);
  assert.deepEqual([...new Set(record.map((r) => r.what))].sort(), ['added', 'agreement', 'changed', 'invited_admin']);
  await assert.rejects(s.owner('delete from public.staff_record'));
});

test('a school that isn’t open takes no students; one turned off can’t be signed in to, and comes back whole', async () => {
  const id = await call(staff, "staff_add_school($1, '{}', 'America/Denver', $2)", [`Waiting ${tag}`, A.school]);
  const code = await call(staff, 'staff_invite_admin($1, $2)', [id, `first-${tag}@school.test`]);
  const first = await signUp(`first-${tag}@school.test`);
  await call(first, 'redeem_teacher_invite($1)', [code]);
  // A teacher at one school who is invited as another's first admin is an admin only there.
  const taught = await createTeacher(s, A.admin);
  await call(taught, 'redeem_teacher_invite($1)', [await call(staff, 'staff_invite_admin($1, $2)', [id, await emailOf(taught)])]);
  assert.deepEqual((await call(taught, 'my_schools()')).schools.map((x) => [x.id, x.teacher, x.admin]).sort(), [[A.school, true, false], [id, true, true]].sort());
  await call(taught, 'choose_school($1)', [A.school]);
  await rejects(call(taught, 'admin_people(null, null, 10, 0)'), '42501');

  const early = await createCourse(s, first, `Early ${tag}`, ['Period 1'], await year());
  await assert.rejects(enrollStudent(s, early.periods[0].code, 'early'), (e) => e.message.includes('isn\'t open yet'));

  const request = async (uid) => {
    await s.begin(uid);
    try {
      await s.query('select public.check_sign_in()');
      return 'ok';
    } catch (e) {
      return e.code;
    } finally {
      await s.rollback();
    }
  };
  await rejects(call(staff, 'staff_turn_off($1, $2, $3)', [B.school, 'Lakeside', 'Left']), '22023', 'exactly');
  await call(staff, 'staff_turn_off($1, $2, $3)', [B.school, `Lakeside${tag} High School`, 'Left']);
  // On another school's list with nothing to do there isn't being at it.
  await s.owner('insert into public.school_members (school_id, user_id) values ($1, $2)', [A.school, B.student]);
  assert.deepEqual([await request(B.admin), await request(B.student), await request(A.student), await request(staff)], ['PT401', 'PT401', 'ok', 'ok']);
  await rejects(call(B.admin, 'admin_people(null, null, 10, 0)'), '42501');
  await call(staff, 'staff_turn_on($1)', [B.school]);
  assert.equal(await request(B.student), 'ok');
  await s.owner('delete from public.school_members where school_id = $1 and user_id = $2', [A.school, B.student]);
  assert.ok((await call(B.admin, 'admin_people($1, null, 50, 0)', [tag])).people.length > 3);
  await s.owner('update public.schools set practice = true where id = $1', [id]);
});
