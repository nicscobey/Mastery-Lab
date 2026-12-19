// Student Home's calendar view (C1) in the LOCAL database, for browser tests
// only. A student who can sign in, in two classes from two teachers:
//   - "Chem <tag>": "Cal due" (practice due in 2 days, 3:00 PM) and
//     "Cal missing" (practice due 2 days ago, not done). Its teacher has a
//     school calendar with school on every weekday except one ("noSchool",
//     the first weekday at least 5 days out).
//   - "Phys <tag>": "Cal physics" (practice due in 3 days, 3:00 PM) and the
//     quiz "Cal quiz", opening in 2 days at 10:00.
// Times are this machine's local time, as the browser's. Prints
// {"student","chem","phys","due","missing","physics","quiz","noSchool","dueDay","quizDay","physicsDay","missingDay"}.
//   node e2e/home-calendar-fixture.mjs <password>
import { localSupabase } from './local-supabase.mjs';
import { withTriggersOff } from './triggers-off.mjs';

process.env.DATABASE_URL = localSupabase().dbUrl;
const { Session } = await import('../supabase/tests/lib/db.mjs');
const { createAdmin, createCourse } = await import('../supabase/tests/lib/fixtures.mjs');
const [password] = process.argv.slice(2);
const tag = Math.random().toString(36).slice(2, 7);

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysFromNow = (n, hour = 0) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
};

const s = await Session.open('e2e-calendar-fixture');
try {
  const account = async (email, name) => {
    const [{ id }] = await s.owner(
      `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                               raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                               confirmation_token, email_change, email_change_token_new, recovery_token)
       values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
               extensions.crypt($2, extensions.gen_salt('bf')), now(),
               '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', $3::text), now(), now(), '', '', '', '')
       returning id`,
      [email, password, name],
    );
    await s.owner(
      `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
       values (gen_random_uuid(), $1::uuid, $1::text, jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
               'email', now(), now(), now())`,
      [id, email],
    );
    await s.as(id, 'select public.update_my_profile($1)', [name]);
    return id;
  };
  const admin = await createAdmin(s);
  const teacherOf = async (label, name) => {
    const email = `cal-${label}-${tag}@stemwise.test`;
    const id = await account(email, name);
    const [{ code }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [email]);
    await s.as(id, 'select public.redeem_teacher_invite($1)', [code]);
    return id;
  };

  // A class with one skill of 10 questions (the fewest a practice can be published with).
  const classOf = async (teacher, name) => {
    const { courseId, periods } = await createCourse(s, teacher, name, ['Period 1']);
    const [{ id: unit }] = await s.as(teacher, 'select public.create_unit($1, $2) as id', [courseId, 'Unit 1']);
    const [{ id: skill }] = await s.as(teacher, 'select public.create_objective($1, $2, null, $3, null) as id', [courseId, unit, 'Skill']);
    for (let i = 1; i <= 10; i += 1) {
      const [{ q }] = await s.as(
        teacher,
        `select public.create_question($1, $2, array['Right', 'Wrong A', 'Wrong B', 'Wrong C'], 1, 'Because.') as q`,
        [skill, `Question ${i}`],
      );
      await s.as(teacher, 'select public.activate_question($1)', [q]);
    }
    return { courseId, period: periods[0], unit, skill };
  };
  const practiceOf = async (teacher, c, title, dueAt) => {
    const [{ id: review }] = await s.as(teacher, 'select public.create_review($1, $2, $3, null) as id', [c.courseId, c.unit, title]);
    await s.as(teacher, 'select public.set_review_objectives($1, $2::uuid[])', [review, [c.skill]]);
    await s.as(teacher, 'select public.publish_review($1)', [review]);
    const [{ id }] = await s.as(
      teacher,
      `select public.create_assignment($1, $2, 'graded', now() - interval '1 hour', $3::timestamptz, 20) as id`,
      [review, c.period.id, dueAt.toISOString()],
    );
    return id;
  };

  const chemTeacher = await teacherOf('chem', 'Ms. Rivera');
  const physTeacher = await teacherOf('phys', 'Mr. Okafor');
  const chem = await classOf(chemTeacher, `Chem ${tag}`);
  const phys = await classOf(physTeacher, `Phys ${tag}`);

  const studentEmail = `cal-s-${tag}@stemwise.test`;
  const studentId = await account(studentEmail, 'Mia Chen');
  await s.as(studentId, 'select public.join_class($1)', [chem.period.code]);
  await s.as(studentId, 'select public.join_class($1)', [phys.period.code]);

  const dueAt = daysFromNow(2, 15);
  const due = await practiceOf(chemTeacher, chem, 'Cal due', dueAt);
  const missing = await practiceOf(chemTeacher, chem, 'Cal missing', daysFromNow(1, 15));
  // Due two days ago: the app only moves a graded deadline later, so the checks are skipped here.
  await withTriggersOff(s, ['assignments'], () =>
    s.query(
      `update public.assignments set opens_at = now() - interval '5 days', due_at = $2::timestamptz, original_due_at = $2::timestamptz
        where id = $1`,
      [missing, daysFromNow(-2, 15).toISOString()],
    ),
  );
  const physicsAt = daysFromNow(3, 15);
  const physics = await practiceOf(physTeacher, phys, 'Cal physics', physicsAt);

  // The quiz: opens in 2 days at 10:00, for an hour.
  const quizAt = daysFromNow(2, 10);
  const [{ id: test }] = await s.as(physTeacher, 'select public.create_test($1, null, $2, $3) as id', [phys.courseId, 'Cal quiz', 'quiz']);
  await s.as(physTeacher, 'select public.update_test($1, $2, $3, null, 20, true, true)', [test, 'Cal quiz', 'quiz']);
  await s.as(physTeacher, 'select public.set_test_items($1, $2::jsonb)', [test, JSON.stringify([{ kind: 'random', objective_id: phys.skill, count: 1 }])]);
  await s.as(physTeacher, 'select public.publish_test($1)', [test]);
  const [{ id: quiz }] = await s.as(
    physTeacher,
    `select public.assign_test($1, $2, $3::timestamptz, $3::timestamptz + interval '1 hour', true, '{}', 'after_close', false) as id`,
    [test, phys.period.id, quizAt.toISOString()],
  );

  // Chem's school calendar: school every weekday from 30 days ago to 60 days
  // out, except the first weekday at least 5 days out.
  let off = daysFromNow(5);
  while (off.getDay() === 0 || off.getDay() === 6) off = new Date(off.getFullYear(), off.getMonth(), off.getDate() + 1);
  const [{ year }] = await s.owner('select school_year as year from public.courses where id = $1', [chem.courseId]);
  const [{ id: cal }] = await s.owner(
    `insert into public.school_calendars (teacher_id, school_year, source, first_day, last_day)
     values ($1, $2, 'manual', $3, $4) returning id`,
    [chemTeacher, year, dayKey(daysFromNow(-30)), dayKey(daysFromNow(60))],
  );
  const [{ id: dayA }] = await s.owner("insert into public.day_types (school_calendar_id, title) values ($1, 'Day A') returning id", [cal]);
  await s.owner(
    `insert into public.school_days (school_calendar_id, date, source, day_type_id)
     select $1, d::date, 'teacher', $2 from generate_series($3::date, $4::date, interval '1 day') d
      where extract(isodow from d) <= 5 and d::date <> $5::date`,
    [cal, dayA, dayKey(daysFromNow(-30)), dayKey(daysFromNow(60)), dayKey(off)],
  );

  process.stdout.write(
    JSON.stringify({
      student: studentEmail,
      chem: `Chem ${tag}`,
      phys: `Phys ${tag}`,
      due,
      missing,
      physics,
      quiz,
      noSchool: dayKey(off),
      dueDay: dayKey(dueAt),
      quizDay: dayKey(quizAt),
      physicsDay: dayKey(physicsAt),
      missingDay: dayKey(daysFromNow(-2)),
    }),
  );
} finally {
  await s.close();
}
