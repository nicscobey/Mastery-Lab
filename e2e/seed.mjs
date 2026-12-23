// Seeds the LOCAL database for the browser tests and writes the accounts and
// ids to e2e/.seed.json. Every run adds a fresh teacher, student and classes
// (names carry a run tag), so runs never depend on each other. Refuses to
// run unless the database is on this machine.
//
//   node e2e/seed.mjs        (npm run test:e2e runs it for you)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localSupabase } from './local-supabase.mjs';
import { withTriggersOff } from './triggers-off.mjs';

const { dbUrl } = localSupabase();
process.env.DATABASE_URL = dbUrl;
const { Session, sleep } = await import('../supabase/tests/lib/db.mjs');
const { createAdmin, createCourse, dealCard, answer, startAttempt } = await import('../supabase/tests/lib/fixtures.mjs');

export const PASSWORD = 'stemwise-e2e-password';
const tag = Math.random().toString(36).slice(2, 7);

const s = await Session.open('e2e-seed');
try {
  // Accounts that can sign in with a password: auth.users plus an email identity.
  const loginUser = async (label) => {
    const email = `${label}-${tag}@stemwise.test`;
    const [{ id }] = await s.owner(
      `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                               raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                               confirmation_token, email_change, email_change_token_new, recovery_token)
       values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
               extensions.crypt($2, extensions.gen_salt('bf')), now(),
               '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')
       returning id`,
      [email, PASSWORD],
    );
    await s.owner(
      `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
       values (gen_random_uuid(), $1::uuid, $3::text, jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true),
               'email', now(), now(), now())`,
      [id, email, String(id)],
    );
    return { id, email };
  };

  const admin = await createAdmin(s);
  const teacher = await loginUser('teacher');
  const [{ code: invite }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [teacher.email]);
  await s.as(teacher.id, 'select public.redeem_teacher_invite($1)', [invite]);
  await s.owner('update public.profiles set display_name = $2 where id = $1', [teacher.id, 'Ms. Rivera']);

  const T = (sql, params) => s.as(teacher.id, sql, params);
  const chem = await createCourse(s, teacher.id, `Chemistry ${tag}`, ['Period 2', 'Period 3', 'Period 5']);
  const phys = await createCourse(s, teacher.id, `Physics ${tag}`, ['Period 1']);
  const [p2, p3, p5] = chem.periods;

  const unit = async (courseId, title) => (await T('select public.create_unit($1, $2) as id', [courseId, title]))[0].id;
  const atoms = await unit(chem.courseId, 'Unit 1: Atoms');
  const moles = await unit(chem.courseId, 'Unit 2: Moles');
  const gases = await unit(chem.courseId, 'Unit 3: Gases');
  await T('select public.set_current_unit($1, $2)', [chem.courseId, moles]);

  const skill = async (courseId, unitId, title, count) => {
    const [{ id }] = await T('select public.create_objective($1, $2, null, $3, $4) as id', [
      courseId,
      unitId,
      title,
      `Students can work with ${title.toLowerCase()}.`,
    ]);
    for (let i = 1; i <= count; i += 1) {
      const [{ q }] = await T(
        `select public.create_question($1, $2, array['Right answer', 'Wrong answer A', 'Wrong answer B', 'Wrong answer C'], 1, 'Because.') as q`,
        [id, `${title}: question ${i}`],
      );
      await T('select public.activate_question($1)', [q]);
    }
    return id;
  };
  const atomic = await skill(chem.courseId, atoms, 'Atomic structure', 10);
  const moleConv = await skill(chem.courseId, moles, 'Mole conversions', 12);
  const molarMass = await skill(chem.courseId, moles, 'Molar mass', 10);
  const gasLaws = await skill(chem.courseId, gases, 'Gas laws', 6);
  const sigFigs = await skill(chem.courseId, null, 'Significant figures', 10);
  const vectors = await skill(phys.courseId, null, 'Vectors', 10);

  const practice = async (courseId, unitId, title, skills, publish = true) => {
    const [{ id }] = await T('select public.create_review($1, $2, $3, null) as id', [courseId, unitId, title]);
    await T('select public.set_review_objectives($1, $2::uuid[])', [id, skills]);
    if (publish) await T('select public.publish_review($1)', [id]);
    return id;
  };
  const assign = async (reviewId, classId, dueDays) =>
    (
      await T(
        `select public.create_assignment($1, $2, 'graded', now() - interval '1 day', now() + make_interval(days => $3), 20) as id`,
        [reviewId, classId, dueDays],
      )
    )[0].id;

  const molesPractice = await practice(chem.courseId, moles, 'Moles practice', [moleConv, molarMass]);
  // This one requires full screen (specs 47 and 48); the others are at the default, not required.
  await T(`select public.save_practice_settings($1, '{"full_screen": true}')`, [molesPractice]);
  const molesP2 = await assign(molesPractice, p2.id, 3);
  const molesP3 = await assign(molesPractice, p3.id, 6);
  const atomsReview = await practice(chem.courseId, atoms, 'Atoms review', [atomic]);
  await assign(atomsReview, p5.id, 2);
  const molesQuiz = await practice(chem.courseId, moles, 'Moles quiz', [molarMass], false);
  const vectorsPractice = await practice(phys.courseId, null, 'Vectors practice', [vectors]);
  await assign(vectorsPractice, phys.periods[0].id, 4);

  // The signed-in student, plus classmates, answer Moles practice so the
  // skill page has statistics (percentages show from 5 answers).
  const student = await loginUser('student');
  const join = async (id, code) => {
    const [{ r }] = await s.as(id, 'select public.join_class($1) as r', [code]);
    if (r.status !== 'joined') throw new Error(`join failed: ${JSON.stringify(r)}`);
  };
  await join(student.id, p2.code);
  const answerSome = async (studentId, assignmentId, count, correct) => {
    const attempt = await startAttempt(s, studentId, assignmentId);
    for (let i = 0; i < count; i += 1) {
      const card = await dealCard(s, studentId, attempt.attempt_id);
      if (!card?.item_id) break;
      await answer(s, studentId, card.item_id, correct(i));
    }
  };
  await answerSome(student.id, molesP2, 12, (i) => i % 4 !== 3);
  for (let n = 0; n < 7; n += 1) {
    const classmate = await loginUser(`classmate${n}`);
    const period = n % 2 === 0 ? p2 : p3;
    await join(classmate.id, period.code);
    await answerSome(classmate.id, period === p2 ? molesP2 : molesP3, 20, n === 0 ? () => true : (i) => (i + n) % 3 !== 0);
  }

  // Phase 4: readable names, a student who needs attention (fewer than 10
  // of their last 20 right), one to move between periods, one removed, and
  // extra time for the signed-in student.
  const name = (id, displayName) => s.owner('update public.profiles set display_name = $2 where id = $1', [id, displayName]);
  await name(student.id, `Avery Student ${tag}`);
  const lena = await loginUser('lena');
  await name(lena.id, `Lena Struggling ${tag}`);
  await join(lena.id, p3.code);
  await answerSome(lena.id, molesP3, 20, (i) => i % 3 === 0);
  // Phase 7 (labs in units): a titration lab in Unit 3: Gases, graded in
  // Period 3, due in 4 days. Lena has handed in a guided attempt; its score
  // is stored the first time a report loads it (the app signs it, as when a
  // hand-in's scoring failed).
  const [{ id: gasLab }] = await T("select public.add_lab_activity($1, $2, 'titration') as id", [chem.courseId, gases]);
  const [{ id: gasLabP3 }] = await T(
    "select public.create_lab_assignment($1, $2, now() - interval '1 day', now() + interval '4 days', true) as id",
    [gasLab, p3.id],
  );
  const [{ r: lenaLab }] = await s.as(lena.id, "select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1) as r", [gasLabP3]);
  await s.as(lena.id, "select public.hand_in_lab_attempt($1, 0, gen_random_uuid(), '[]'::jsonb, null, null)", [lenaLab.attempt_id]);
  const riley = await loginUser('riley');
  await name(riley.id, `Riley Mover ${tag}`);
  await join(riley.id, p3.code);
  const casey = await loginUser('casey');
  await name(casey.id, `Casey Removed ${tag}`);
  await join(casey.id, p2.code);
  await T('select public.remove_student($1, $2)', [p2.id, casey.id]);
  await T('select public.set_extra_time($1, $2, 1.5)', [chem.courseId, student.id]);

  // A teacher with no classes yet (asked to create one first), and one with a
  // single class (old list links go straight to it).
  const makeTeacher = async (label) => {
    const t = await loginUser(label);
    const [{ code }] = await s.as(admin, 'select public.create_teacher_invite($1) as code', [t.email]);
    await s.as(t.id, 'select public.redeem_teacher_invite($1)', [code]);
    return t;
  };
  const newTeacher = await makeTeacher('newteacher');
  const oneTeacher = await makeTeacher('oneclass');
  // For some of the Canvas import specs: a teacher can start 30 imports a day,
  // and one teacher for all of them, in both browsers, ran into that.
  const importTeacher = await makeTeacher('imports');
  const bio = await createCourse(s, oneTeacher.id, `Biology ${tag}`, ['Period 4']);

  // Phase 5 (Grades): Earth Science, Period 1 and Period 4. Rocks practice is
  // graded and already past due in P1 (due in 3 days in P4), Minerals practice
  // is graded and not due yet, Warm-up is formative. In P1: Gia (100%, and
  // proficient in Minerals), Mo (missing), Lee (0% before the deadline, late
  // to 100%), Ada (adjusted to 85%). In P4: Quinn, quiet for 10 days.
  const earth = await createCourse(s, teacher.id, `Earth Science ${tag}`, ['Period 1', 'Period 4']);
  const [e1, e4] = earth.periods;
  await T("select public.update_course($1, $2, 'earth-science', $3)", [earth.courseId, `Earth Science ${tag}`, '2026-27']);
  const rocksUnit = await unit(earth.courseId, 'Unit 1: Rocks');
  await unit(earth.courseId, 'Unit 2: Water');
  await T('select public.set_current_unit($1, $2)', [earth.courseId, rocksUnit]);
  const rockTypes = await skill(earth.courseId, rocksUnit, 'Rock types', 10);
  const minerals = await skill(earth.courseId, rocksUnit, 'Minerals', 10);
  const rocksPractice = await practice(earth.courseId, rocksUnit, 'Rocks practice', [rockTypes]);
  const mineralsPractice = await practice(earth.courseId, rocksUnit, 'Minerals practice', [rockTypes, minerals]);
  const warmUp = await practice(earth.courseId, rocksUnit, 'Warm-up', [rockTypes]);
  // Phase 7 (Assign now): a draft ready to publish, never assigned.
  const rocksQuiz = await practice(earth.courseId, rocksUnit, 'Rocks quiz', [rockTypes], false);
  const rocksDue = Date.now() + 5000;
  const [{ id: rocksE1 }] = await T(
    `select public.create_assignment($1, $2, 'graded', now() - interval '1 day', now() + interval '5 seconds', 20) as id`,
    [rocksPractice, e1.id],
  );
  const rocksE4 = await assign(rocksPractice, e4.id, 3);
  const mineralsE1 = await assign(mineralsPractice, e1.id, 5);
  await T(`select public.create_assignment($1, $2, 'formative', now() - interval '1 day', null, 20)`, [warmUp, e1.id]);

  const earthStudent = async (label, displayName, period) => {
    const u = await loginUser(label);
    await name(u.id, `${displayName} ${tag}`);
    await join(u.id, period.code);
    return { id: u.id, name: `${displayName} ${tag}` };
  };
  const gia = await earthStudent('gia', 'Gia Graded', e1);
  const mo = await earthStudent('mo', 'Mo Missing', e1);
  const lee = await earthStudent('lee', 'Lee Late', e1);
  const ada = await earthStudent('ada', 'Ada Adjusted', e1);
  await answerSome(gia.id, rocksE1, 10, () => true);
  await answerSome(lee.id, rocksE1, 2, () => false);
  await answerSome(ada.id, rocksE1, 3, () => false);
  for (let i = 0; i < 4; i += 1) await answerSome(gia.id, mineralsE1, 10, () => true);
  await answerSome(lee.id, mineralsE1, 3, () => true);
  // Lab MVP (completion labs, Late): Zoology, Period 6, a titration lab
  // graded on completion, due with Rocks practice. Cy hands in on time
  // (Complete); Lane hands in only after the deadline (Late: Accept late work).
  const zoo = await createCourse(s, teacher.id, `Zoology ${tag}`, ['Period 6']);
  const zooUnit = await unit(zoo.courseId, 'Unit 1: Cells');
  await T('select public.set_current_unit($1, $2)', [zoo.courseId, zooUnit]);
  const [{ id: zooLab }] = await T("select public.add_lab_activity($1, $2, 'titration') as id", [zoo.courseId, zooUnit]);
  const [{ id: zooLabP6 }] = await T(
    "select public.create_lab_assignment($1, $2, now() - interval '1 day', to_timestamp($3::double precision / 1000), true, true) as id",
    [zooLab, zoo.periods[0].id, rocksDue],
  );
  const zooStudent = async (label, displayName) => {
    const u = await loginUser(label);
    await name(u.id, `${displayName} ${tag}`);
    await join(u.id, zoo.periods[0].code);
    return { id: u.id, name: `${displayName} ${tag}` };
  };
  const handIn = async (studentId) => {
    const [{ r }] = await s.as(studentId, "select public.start_lab_attempt('titration', '1.0.0', 'guided', false, $1) as r", [zooLabP6]);
    await s.as(studentId, "select public.hand_in_lab_attempt($1, 0, gen_random_uuid(), '[]'::jsonb, null, null)", [r.attempt_id]);
  };
  const cy = await zooStudent('cy', 'Cy Complete');
  const lane = await zooStudent('lane', 'Lane Late');
  await handIn(cy.id);

  await sleep(Math.max(0, rocksDue - Date.now()) + 500);
  await answerSome(lee.id, rocksE1, 10, () => true); // after the deadline
  await handIn(lane.id); // after the deadline
  await T('select public.finalize_assignment($1)', [rocksE1]);
  await T("select public.override_grade($1, $2, 85, 'Make-up work', null)", [rocksE1, ada.id]);

  // Quinn joined P4 ten days ago and hasn't practiced (moved back in time
  // with the append-only and consistency triggers off, in one transaction).
  const quinn = await earthStudent('quinn', 'Quinn Quiet', e4);
  await withTriggersOff(s, ['class_enrollment_events', 'class_enrollments', 'assignments'], async () => {
    await s.query(`update public.class_enrollment_events set occurred_at = occurred_at - interval '10 days' where student_id = $1`, [quinn.id]);
    await s.query(`update public.class_enrollments set joined_at = joined_at - interval '10 days' where student_id = $1`, [quinn.id]);
    await s.query(`update public.assignments set opens_at = opens_at - interval '10 days' where id = $1`, [rocksE4]);
  });

  // Phase 6 (student pages): Avery also takes Algebra, from another teacher.
  // Unit 1 is done (both skills proficient, practice that isn't graded);
  // Unit 2 is current: Function notation is developing and improving (4 of
  // the newest 5 right, 1 of the 5 before), Domain and range is almost there
  // (8 of 10, 2 more right needed), Inverse functions has just 2 answers
  // (right, then wrong), Graphing functions isn't started. Unit 3
  // has nothing assigned, so it's hidden. Function notation is the practice
  // Avery was last in the middle of (Continue).
  const algTeacher = await makeTeacher('algteacher');
  await name(algTeacher.id, 'Mr. Okafor');
  const A = (sql, params) => s.as(algTeacher.id, sql, params);
  const alg = await createCourse(s, algTeacher.id, `Algebra ${tag}`, ['Period 4']);
  const algUnit = async (title) => (await A('select public.create_unit($1, $2) as id', [alg.courseId, title]))[0].id;
  const linear = await algUnit('Unit 1: Linear equations');
  const functions = await algUnit('Unit 2: Functions');
  await algUnit('Unit 3: Quadratics');
  await A('select public.set_current_unit($1, $2)', [alg.courseId, functions]);
  const algSkill = async (unitId, title) => {
    const [{ id }] = await A('select public.create_objective($1, $2, null, $3, $4) as id', [alg.courseId, unitId, title, `${title}.`]);
    for (let i = 1; i <= 12; i += 1) {
      const [{ q }] = await A(
        `select public.create_question($1, $2, array['Right answer', 'Wrong answer A', 'Wrong answer B', 'Wrong answer C'], 1, 'Because.') as q`,
        [id, `${title}: question ${i}`],
      );
      await A('select public.activate_question($1)', [q]);
    }
    return id;
  };
  const solving = await algSkill(linear, 'Solving equations');
  const slope = await algSkill(linear, 'Slope');
  const notation = await algSkill(functions, 'Function notation');
  const domain = await algSkill(functions, 'Domain and range');
  const graphing = await algSkill(functions, 'Graphing functions');
  const inverse = await algSkill(functions, 'Inverse functions');
  const algPractice = async (unitId, title, skills, mode, dueDays) => {
    const [{ id }] = await A('select public.create_review($1, $2, $3, null) as id', [alg.courseId, unitId, title]);
    await A('select public.set_review_objectives($1, $2::uuid[])', [id, skills]);
    await A('select public.publish_review($1)', [id]);
    const [{ id: assignmentId }] = await A(
      `select public.create_assignment($1, $2, $3, now() - interval '1 day',
              case when $4::int is null then null else now() + make_interval(days => $4::int) end, 20) as id`,
      [id, alg.periods[0].id, mode, dueDays],
    );
    return { reviewId: id, assignmentId };
  };
  const linearReview = await algPractice(linear, 'Linear equations review', [solving, slope], 'formative', null);
  const notationPractice = await algPractice(functions, 'Function notation practice', [notation], 'formative', 4);
  const domainPractice = await algPractice(functions, 'Domain and range practice', [domain], 'graded', 6);
  const functionsQuiz = await algPractice(functions, 'Graphing functions practice', [graphing], 'graded', 9);
  const inversePractice = await algPractice(functions, 'Inverse functions practice', [inverse], 'formative', null);
  // Spec 11 checks the full-screen page on this one.
  await A(`select public.save_practice_settings($1, '{"full_screen": true}')`, [inversePractice.reviewId]);
  await join(student.id, alg.periods[0].code);
  await answerSome(student.id, linearReview.assignmentId, 20, () => true);
  await answerSome(student.id, linearReview.assignmentId, 20, () => true);
  await answerSome(student.id, domainPractice.assignmentId, 10, (i) => i !== 1 && i !== 2);
  await answerSome(student.id, inversePractice.assignmentId, 2, (i) => i === 0); // right, then wrong
  const improvingPattern = [false, false, false, true, false, true, true, true, false, true];
  await answerSome(student.id, notationPractice.assignmentId, 10, (i) => improvingPattern[i]);
  const linearDone = await s.owner(
    'select count(*)::int as n from public.objective_mastery where assignment_id = $1 and student_id = $2 and is_mastered',
    [linearReview.assignmentId, student.id],
  );
  if (linearDone[0].n !== 2) throw new Error('Seed: Avery should be proficient in both Unit 1 skills.');

  const seed = {
    tag,
    password: PASSWORD,
    teacher: { email: teacher.email },
    student: { email: student.email },
    lena: { email: lena.email },
    newTeacher: { email: newTeacher.email },
    oneTeacher: { email: oneTeacher.email },
    importTeacher: { email: importTeacher.email },
    bio: { id: bio.courseId, name: `Biology ${tag}` },
    chem: {
      id: chem.courseId,
      name: `Chemistry ${tag}`,
      periods: chem.periods.map((p) => ({ id: p.id, label: p.label })),
      units: { atoms, moles, gases },
      skills: { atomic, moleConv, molarMass, gasLaws, sigFigs },
      practice: { molesPractice, atomsReview, molesQuiz },
      assignments: { molesP2 },
      labs: { gasLab, gasLabP3, lenaAttempt: lenaLab.attempt_id },
    },
    studentId: student.id,
    students: {
      avery: { id: student.id, name: `Avery Student ${tag}` },
      lena: { id: lena.id, name: `Lena Struggling ${tag}` },
      riley: { id: riley.id, name: `Riley Mover ${tag}` },
      casey: { id: casey.id, name: `Casey Removed ${tag}` },
    },
    phys: { id: phys.courseId, name: `Physics ${tag}`, skills: { vectors }, practice: { vectorsPractice } },
    alg: {
      id: alg.courseId,
      name: `Algebra ${tag}`,
      period: { id: alg.periods[0].id, label: alg.periods[0].label },
      units: { linear, functions },
      skills: { solving, slope, notation, domain, graphing, inverse },
      practice: {
        linearReview: linearReview.assignmentId,
        notationPractice: notationPractice.assignmentId,
        domainPractice: domainPractice.assignmentId,
        functionsQuiz: functionsQuiz.assignmentId,
        inversePractice: inversePractice.assignmentId,
      },
    },
    earth: {
      id: earth.courseId,
      name: `Earth Science ${tag}`,
      periods: earth.periods.map((p) => ({ id: p.id, label: p.label })),
      units: { rocks: rocksUnit },
      practice: { rocksPractice, mineralsPractice, warmUp, rocksQuiz },
      assignments: { rocksE1, rocksE4, mineralsE1 },
      students: { gia, mo, lee, ada, quinn },
    },
    zoo: {
      id: zoo.courseId,
      name: `Zoology ${tag}`,
      period: { id: zoo.periods[0].id, label: zoo.periods[0].label },
      lab: zooLab,
      students: { cy, lane },
    },
  };
  // e2e/run.mjs seeds each lane of tests on its own (E2E_SEED_FILE); a plain run uses e2e/.seed.json.
  const out = process.env.E2E_SEED_FILE ?? fileURLToPath(new URL('./.seed.json', import.meta.url));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(seed, null, 2));
  console.log(`Seeded local test data (run ${tag}).`);
} finally {
  await s.close();
}
