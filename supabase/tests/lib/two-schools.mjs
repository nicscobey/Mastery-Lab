// Two full schools side by side, for supabase/tests/schools*.test.mjs.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Session } from './db.mjs';
import { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview, createTeacher, createUser, enrollStudent, linkObserver } from './fixtures.mjs';

export let s;
export let A;
export let B;
export let staff;
export const tag = crypto.randomUUID().slice(0, 6);
export const rejects = (promise, code, part) => assert.rejects(promise, (e) => e.code === code && (!part || e.message.includes(part)), `expected ${code} ${part ?? ''}`);
export const one = async (uid, sql, params = []) => (await s.as(uid, sql, params))[0];
export const call = async (uid, fn, params = []) => (await one(uid, `select public.${fn} as r`, params)).r;
export const emailOf = async (id) => (await s.owner('select email from auth.users where id = $1', [id]))[0].email;
export const signUp = async (email) => {
  const id = crypto.randomUUID();
  await s.owner(`insert into auth.users (id, aud, role, email, email_confirmed_at) values ($1, 'authenticated', 'authenticated', $2, now())`, [id, email]);
  return id;
};
export const rename = (id, name) => s.owner('update public.profiles set display_name = $2 where id = $1', [id, name]);
export const year = async () => (await s.owner('select private.current_school_year() as y'))[0].y;
export const PDF = Buffer.from(`%PDF-1.4\n${' '.repeat(200)}`).toString('base64');
export const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(100, 1)]).toString('base64');
export const BONES = { list: 'essentials', add: ['ulna'], drop: [] };
export const CHOICES = {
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
  // A lab with a proof waiting to be read.
  x.jar = (await s.as(x.teacher, "select public.add_lab_activity($1, null, 'unlabeled-jar') as id", [x.course.courseId]))[0].id;
  const jarGiven = (await s.as(x.teacher, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id", [x.jar, x.course.periods[0].id]))[0].id;
  x.proof = (await call(x.student, "start_lab_attempt('unlabeled-jar', '1.0.0', 'guided', false, $1)", [jarGiven])).attempt_id;
  await call(x.student, "hand_in_lab_attempt($1, 0, $2, '[]'::jsonb, null, $3::jsonb)", [x.proof, crypto.randomUUID(), JSON.stringify({ who: 'NaCl', proof: `A proof ${word}` })]);
  // Notes made here, shown, with the answer key given to one period, a video, and what a student wrote on them.
  const unit = await call(x.teacher, 'create_unit($1, $2)', [x.course.courseId, `Unit ${word}`]);
  x.notes = await call(x.teacher, 'new_made_notes($1, $2, null, $3)', [x.course.courseId, unit, `Notes ${word}`]);
  x.slide = (await s.owner('select id from public.note_slides where note_id = $1', [x.notes]))[0].id;
  await call(x.teacher, 'save_notes_slide($1, $2, null, $3::jsonb)', [x.notes, x.slide, JSON.stringify({ title: `Slide ${word}`, body_html: `<p>Key ${word}</p>`, blank_html: '<p>Key</p>' })]);
  x.video = await call(x.teacher, 'save_notes_video($1, null, $2::jsonb)', [x.notes, JSON.stringify({ title: `Video ${word}`, provider: 'youtube', video_id: 'dQw4w9WgXcQ', comes_with: 'finished', sharing: 'open' })]);
  await call(x.teacher, 'set_unit_note_visible($1, true)', [x.notes]);
  const [p1, p2] = x.course.periods.map((p) => p.id);
  const both = JSON.stringify({ handout: [p1, p2].sort(), answers: [] });
  await call(x.teacher, 'set_notes_periods($1, $2::uuid[], $2::uuid[], $3::uuid[], $4::jsonb)', [x.notes, [p1, p2], [p1], both]);
  await call(x.student, 'save_my_notes($1, $2::jsonb)', [x.notes, JSON.stringify([{ slide: x.slide, fills: [], written: `Mine ${word}` }])]);
  // A quiz with an answer still to be graded, so its score so far shows, and one its student left and is waiting to get back into.
  const quiz = async (name) => {
    const id = await call(x.teacher, "create_test($1, null, $2, 'quiz')", [x.course.courseId, `${name} ${word}`]);
    await call(x.teacher, "create_test_question($1, null, $2, array['Right', 'Wrong'], 1, null, 3)", [id, `Pick ${word}`]);
    const written = await call(x.teacher, "create_test_spec_question($1, null, 'written', $2, $3::jsonb, null, 4)", [id, `Why ${word}`, JSON.stringify({ min: null, max: null, spell: true, looking: `Look ${word}` })]);
    await call(x.teacher, 'publish_test($1)', [id]);
    const given = await call(x.teacher, "assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', false)", [id, x.course.periods[0].id]);
    const page = crypto.randomUUID();
    const { attempt_id: attempt } = await call(x.student, 'start_assessment_attempt($1, null, $2)', [given, page]);
    await call(x.student, 'save_assessment_given_answer($1, $2, $3::jsonb, false)', [attempt, written, JSON.stringify({ text: `Because ${word}`, html: null })]);
    return { id, given, attempt, page };
  };
  x.graded = await quiz('Quiz');
  await call(x.student, 'submit_assessment_attempt($1)', [x.graded.attempt]);
  x.locked = await quiz('Left');
  for (const [kind, detail] of [['left', { reason: 'tab_hidden' }], ['returned', {}]]) await call(x.student, 'record_assessment_event($1, $2, now(), $3::jsonb)', [x.locked.attempt, kind, JSON.stringify(detail)]);
  // A bone lab, with this class's own list.
  await call(x.teacher, 'save_bone_list($1, $2::jsonb)', [x.course.courseId, JSON.stringify(BONES)]);
  const bones = (await s.as(x.teacher, "select public.add_lab_activity($1, null, 'dissection-skull-bones') as id", [x.course.courseId]))[0].id;
  x.bones = (await s.as(x.teacher, "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id", [bones, x.course.periods[0].id]))[0].id;
  // Attendance and conduct, one report from outside class.
  await s.owner("insert into public.student_records (student_id, source, through) values ($1, 'made_up', current_date)", [x.student]);
  x.away = (await s.owner("insert into public.attendance_records (student_id, class_id, on_date, kind, excused, reason) values ($1, $2, current_date - 2, 'absent', true, $3) returning id", [x.student, x.course.periods[0].id, `Ill ${word}`]))[0].id;
  x.conduct = (await s.owner("insert into public.conduct_reports (student_id, on_date, title, home_contacted_at) values ($1, current_date - 2, $2, now()) returning id", [x.student, `Hallway ${word}`]))[0].id;
  await call(admin, "set_observer_relation($1, $2, 'guardian')", [x.observer, x.student]);
  x.invite = await call(admin, 'create_teacher_invite($1)', [`newteacher-${word}@school.test`]);
  await call(admin, 'admin_make_classes($1, $2::jsonb)', [y, JSON.stringify([{ name: `Planned ${word}`, periods: ['Period 3'] }])]);
  await call(admin, 'add_office_staff($1)', [`office-${word}@school.test`]);
  await call(admin, "save_school_office($1, '555-0100', $2)", [`${word} High School`, `office-${word}@school.test`]);
  x.help = await call(x.teacher, "send_help('idea', $1, '/x', 'Home', 'Chrome', '', null)", [`An idea ${word}`]);
  await call(admin, 'make_observer_invitations($1::jsonb)', [JSON.stringify([{ name: `Waiting ${word}`, email: `waiting-${word}@school.test`, students: [x.student], waiting: [`notyet-${word}@school.test`] }])]);
  x.line = (await s.owner('select x.id from public.observer_invitation_students x join public.observer_invitations i on i.id = x.invitation_id where i.school_id = $1 and i.name = $2 and x.student_email is not null', [school, `Waiting ${word}`]))[0].id;
  await call(admin, "save_term_dates(null, $1, $2, $3, $4, $5)", [`${y.slice(0, 4)}-08-14`, `${y.slice(0, 4)}-12-18`, `20${y.slice(5)}-01-05`, `20${y.slice(5)}-06-04`, y]);
  // Someone who teaches and is an admin, like the person who runs a small school.
  x.both = await createTeacher(s, admin);
  await rename(x.both, `Both ${word}`);
  await call(admin, 'admin_set_admin($1, true)', [x.both]);
  return x;
}

/** Two schools, for a file of tests to start with. */
export async function openSchools() {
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
}

export async function closeSchools() {
  // The other files' tests are one school's: a practice school is nobody's by default.
  await s.owner('update public.schools set practice = true where id = $1', [B?.school]);
  await s.close();
}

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
    .set('lesson', x.lesson).set('lesson attempt', x.attempt).set('observer', x.observer).set('admin', x.admin).set('review', x.review).set('assignment', x.assignment).set('school', x.school)
    .set('jar', x.jar).set('proof', x.proof).set('absence', x.away).set('report', x.conduct).set('invited line', x.line)
    .set('notes', x.notes).set('slide', x.slide).set('notes video', x.video)
    .set('quiz', x.graded.id).set('quiz given', x.graded.given).set('quiz attempt', x.graded.attempt)
    .set('quiz left', x.locked.id).set('quiz left, given', x.locked.given).set('quiz left, attempt', x.locked.attempt).set('bone lab', x.bones);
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

/** No function, given any id of the other school, shows or changes anything of theirs, or says it exists. */
export async function looksAcross(lookers) {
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
  for (const [me, other, uids] of lookers) {
    const ids = await idsOf(other);
    assert.ok(ids.size > 24, [...ids.keys()].join(' '));
    const everyId = [...ids.values()];
    for (const uid of uids) {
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
}
