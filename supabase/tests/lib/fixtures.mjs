// Test data builders. Everything except creating auth users and the bootstrap
// admin goes through the public RPC functions, exactly as the app would.
import crypto from 'node:crypto';

export const newId = () => crypto.randomUUID();

export async function createUser(s, label = 'user') {
  const id = newId();
  await s.owner(
    `insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
     values ($1, 'authenticated', 'authenticated', $2, now(), '{"role":"teacher"}'::jsonb)`,
    [id, `${label}-${id.slice(0, 8)}@mastery.test`],
  );
  return id;
}

export async function createAdmin(s) {
  const id = await createUser(s, 'admin');
  // Privileged bootstrap, as documented: no function grants admin rights.
  await s.owner(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [id]);
  return id;
}

export async function createTeacher(s, adminId) {
  const id = await createUser(s, 'teacher');
  const [{ email }] = await s.owner('select email from auth.users where id = $1', [id]);
  const [{ code }] = await s.as(adminId, 'select public.create_teacher_invite($1) as code', [email]);
  const [{ r }] = await s.as(id, 'select public.redeem_teacher_invite($1) as r', [code]);
  if (r.status !== 'redeemed') {
    throw new Error(`teacher invite not redeemed: ${JSON.stringify(r)}`);
  }
  return id;
}

/** Follows a student, as if the office had added them (docs/observers-design.md). */
export async function linkObserver(s, observerId, studentId) {
  await s.owner(`insert into public.user_roles (user_id, role) values ($1, 'parent') on conflict do nothing`, [observerId]);
  await s.owner('insert into public.parent_links (parent_id, student_id) values ($1, $2) on conflict do nothing', [observerId, studentId]);
}

// Only admins make classes (migration 20271016120000). create_course and
// create_class still work for a teacher who is one, so a test's teacher is an
// admin for that one call. (Roles are never taken away in the app, so the
// row's own trigger is off while it goes.)
export async function asClassMaker(s, teacherId, sql, params = []) {
  const [{ had }] = await s.owner(`select exists (select 1 from public.user_roles where user_id = $1 and role = 'admin') as had`, [teacherId]);
  if (had) return s.as(teacherId, sql, params);
  await s.owner(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [teacherId]);
  try {
    return await s.as(teacherId, sql, params);
  } finally {
    await s.begin(null);
    await s.query('alter table public.user_roles disable trigger user');
    await s.query(`delete from public.user_roles where user_id = $1 and role = 'admin'`, [teacherId]);
    await s.query('alter table public.user_roles enable trigger user');
    await s.commit();
  }
}

export async function createClass(s, teacherId, name = 'Algebra II') {
  const [{ id }] = await asClassMaker(s, teacherId, `select public.create_class($1, 'Period 1', '2026-27') as id`, [name]);
  const [{ code }] = await s.as(teacherId, 'select code from public.class_join_codes where class_id = $1', [id]);
  return { classId: id, code };
}

// The class a test puts things in when it names none: the teacher's open
// class with the most periods (ties: most recently created), or a new
// "My class" with no periods if they have none (made directly: create_course
// needs a period).
export async function teacherCourse(s, teacherId) {
  const [row] = await s.owner(
    `select co.id from public.courses co
      where co.teacher_id = $1
      order by (co.archived_at is null) desc,
               (select count(*) from public.classes c where c.course_id = co.id) desc,
               co.created_at desc, co.id
      limit 1`,
    [teacherId],
  );
  if (row) return row.id;
  const [{ id }] = await s.owner(
    `insert into public.courses (teacher_id, name, school_year)
     values ($1, 'My class', private.current_school_year()) returning id`,
    [teacherId],
  );
  return id;
}

// Objective with `count` active questions (4 choices, the first is correct),
// in the given class (or teacherCourse), under No unit.
export async function createObjective(s, teacherId, count, title = 'Objective', courseId = null) {
  const course = courseId ?? (await teacherCourse(s, teacherId));
  const [{ id }] = await s.as(teacherId, 'select public.create_objective($1, null, null, $2, null) as id', [course, title]);
  const questionIds = [];
  for (let i = 1; i <= count; i += 1) {
    const [{ q }] = await s.as(
      teacherId,
      `select public.create_question($1, $2, array['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3'], 1, 'Explanation') as q`,
      [id, `${title} question ${i}`],
    );
    await s.as(teacherId, 'select public.activate_question($1)', [q]);
    questionIds.push(q);
  }
  return { objectiveId: id, questionIds };
}

export async function createPublishedReview(s, teacherId, objectiveIds, title = 'Review', courseId = null) {
  const course = courseId ?? (await teacherCourse(s, teacherId));
  const [{ id }] = await s.as(teacherId, 'select public.create_review($1, null, $2, null) as id', [course, title]);
  await s.as(teacherId, 'select public.set_review_objectives($1, $2::uuid[])', [id, objectiveIds]);
  await s.as(teacherId, 'select public.publish_review($1)', [id]);
  return id;
}

export async function createAssignment(s, teacherId, { reviewId, classId, mode = 'graded', dueInSeconds = 86400, questionsPerAttempt = 10 }) {
  const [{ id }] = await s.as(
    teacherId,
    `select public.create_assignment($1, $2, $3::public.assignment_mode, now() - interval '1 hour',
       case when $4::double precision is null then null else now() + make_interval(secs => $4::double precision) end,
       $5) as id`,
    [reviewId, classId, mode, mode === 'graded' ? dueInSeconds : null, questionsPerAttempt],
  );
  return id;
}

// Teacher, class, one review with `objectives` objectives of
// `questionsPerObjective` active questions each, and one assignment.
export async function buildCourse(s, adminId, options = {}) {
  const { objectives = 1, questionsPerObjective = 10, fullScreen = false, ...assignment } = options;
  const teacherId = await createTeacher(s, adminId);
  const { classId, code } = await createClass(s, teacherId);
  const objectiveList = [];
  for (let i = 0; i < objectives; i += 1) {
    objectiveList.push(await createObjective(s, teacherId, questionsPerObjective, `Objective ${i + 1}`));
  }
  const reviewId = await createPublishedReview(s, teacherId, objectiveList.map((o) => o.objectiveId));
  if (fullScreen) await s.as(teacherId, `select public.save_practice_settings($1, '{"full_screen": true}')`, [reviewId]);
  const assignmentId = await createAssignment(s, teacherId, { reviewId, classId, ...assignment });
  return { teacherId, classId, code, objectives: objectiveList, reviewId, assignmentId };
}

// A class with its periods; returns its id and the periods (id, label, join code) in order.
export async function createCourse(s, teacherId, name, labels = ['Period 1'], year = '2026-27') {
  const [{ id }] = await asClassMaker(s, teacherId, "select public.create_course($1, 'chemistry', $2, $3::text[]) as id", [name, year, labels]);
  const periods = await s.owner(
    `select c.id, c.section as label, j.code from public.classes c
       join public.class_join_codes j on j.class_id = c.id
      where c.course_id = $1 order by c.created_at, c.section`,
    [id],
  );
  return { courseId: id, periods };
}

export async function enrollStudent(s, code, label = 'student') {
  const id = await createUser(s, label);
  const [{ r }] = await s.as(id, 'select public.join_class($1) as r', [code]);
  if (r.status !== 'joined') {
    throw new Error(`join failed: ${JSON.stringify(r)}`);
  }
  return id;
}

// Opens (or resumes) a session. Since migration 15 it deals no cards.
export async function startAttempt(s, studentId, assignmentId) {
  const [{ p }] = await s.as(studentId, 'select public.start_attempt($1) as p', [assignmentId]);
  return p;
}

// The session's current card, dealing one if needed (next_card).
export async function dealCard(s, studentId, attemptId) {
  const [{ c }] = await s.as(studentId, 'select public.next_card($1) as c', [attemptId]);
  return c;
}

// Opens a session and answers `count` cards one at a time. `correct` is a
// boolean or (index) => boolean. Returns the attempt id and the item ids.
export async function practice(s, studentId, assignmentId, count, correct = true) {
  const attempt = await startAttempt(s, studentId, assignmentId);
  const itemIds = [];
  for (let i = 0; i < count; i += 1) {
    const card = await dealCard(s, studentId, attempt.attempt_id);
    await answer(s, studentId, card.item_id, typeof correct === 'function' ? correct(i) : correct);
    itemIds.push(card.item_id);
  }
  return { attemptId: attempt.attempt_id, itemIds };
}

// Correct or a wrong choice for an issued item (read as postgres; the student
// never sees the key before answering).
export async function choiceFor(s, itemId, correct) {
  const [row] = await s.owner(
    `select k.correct_choice_id as right_choice,
            (select ch.id from public.question_choices ch
              where ch.question_id = ai.question_id and ch.id <> k.correct_choice_id
              order by ch.position limit 1) as wrong_choice
       from public.attempt_items ai
       join public.question_answer_keys k on k.question_id = ai.question_id
      where ai.id = $1`,
    [itemId],
  );
  return correct ? row.right_choice : row.wrong_choice;
}

export async function answer(s, studentId, itemId, correct = true) {
  const choice = await choiceFor(s, itemId, correct);
  const [{ r }] = await s.as(studentId, 'select public.submit_response($1, $2) as r', [itemId, choice]);
  return r;
}

// Response ordering for one (assignment, student): sequence numbers 1..n with
// no gaps or duplicates, and answered_at never decreasing.
export async function responseOrder(s, assignmentId, studentId) {
  const rows = await s.owner(
    `select response_seq, answered_at from public.question_responses
      where assignment_id = $1 and student_id = $2 order by response_seq`,
    [assignmentId, studentId],
  );
  const seqs = rows.map((r) => r.response_seq);
  const contiguous = seqs.every((v, i) => v === i + 1);
  const monotonic = rows.every((r, i) => i === 0 || r.answered_at >= rows[i - 1].answered_at);
  return { seqs, contiguous, monotonic };
}

// Compares stored mastery/progress with a fresh replay of the responses.
// Returns a list of human-readable mismatches (empty when consistent).
export async function masteryMismatches(s, assignmentId, studentId) {
  return (
    await s.owner(
      `with replay as (
         select * from private.replay_mastery($1, $2, null, false)
       ), final as (
         select distinct on (objective_id) objective_id, objective_distinct, objective_window_correct,
                objective_recent5_correct, objective_mastered
         from replay order by objective_id, response_seq desc
       ), last_row as (
         select overall_pct from replay order by response_seq desc limit 1
       )
       select format('objective %s stored (%s,%s,%s,%s) replay (%s,%s,%s,%s)', om.objective_id,
                     om.distinct_answered, om.window_correct, om.recent5_correct, om.is_mastered,
                     f.objective_distinct, f.objective_window_correct, f.objective_recent5_correct,
                     f.objective_mastered) as problem
         from public.objective_mastery om
         join final f on f.objective_id = om.objective_id
        where om.assignment_id = $1 and om.student_id = $2
          and (om.distinct_answered, om.window_correct, om.recent5_correct, om.is_mastered)
              is distinct from (f.objective_distinct, f.objective_window_correct,
                                f.objective_recent5_correct, f.objective_mastered)
       union all
       select format('current_pct stored %s replay %s', p.current_pct, coalesce(l.overall_pct, 0))
         from public.assignment_progress p
         left join last_row l on true
        where p.assignment_id = $1 and p.student_id = $2
          and p.current_pct is distinct from coalesce(l.overall_pct, 0)
       union all
       select format('response %s has no snapshot', r.response_id)
         from replay r
        where not exists (select 1 from public.mastery_snapshots ms where ms.response_id = r.response_id)`,
      [assignmentId, studentId],
    )
  ).map((r) => r.problem);
}

// A class with this lab assigned, joined by the student. Labs are done only
// when a teacher assigns them. Returns the lab assignment's id.
export async function assignLabTo(s, adminId, studentId, labId = 'titration') {
  const teacher = await createTeacher(s, adminId);
  const { classId, code } = await createClass(s, teacher, 'Lab class');
  await s.as(studentId, 'select public.join_class($1)', [code]);
  const [{ course_id: courseId }] = await s.owner('select course_id from public.classes where id = $1', [classId]);
  const [{ id: activityId }] = await s.as(teacher, 'select public.add_lab_activity($1, null, $2) as id', [courseId, labId]);
  const [{ id }] = await s.as(
    teacher,
    "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true) as id",
    [activityId, classId],
  );
  return id;
}

// An attempt from before labs had to be assigned (free play, or guided with no
// assignment). Nobody can start one now, but the old ones are kept. The rule is
// off only inside this transaction, so no other session sees it off.
export async function oldFreeAttempt(s, studentId, mode = 'free_play', labId = 'titration') {
  await s.begin();
  try {
    await s.query('alter table public.lab_attempts disable trigger lab_attempts_assigned');
    const [{ id }] = await s.query(
      "insert into public.lab_attempts (student_id, lab_id, lab_version, mode) values ($1, $2, '1.0.0', $3::public.lab_mode) returning id",
      [studentId, labId, mode],
    );
    if (labId === 'density') {
      await s.query(
        `insert into private.density_secrets (attempt_id, student_id, metal, samples, start_water_ml)
         select $1, $2, d ->> 'metal', d -> 'samples', (d ->> 'start_water_ml')::numeric from private.density_draw() d`,
        [id, studentId],
      );
    } else {
      await s.query('insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed) values ($1, $2, 0.1, 1)', [id, studentId]);
    }
    await s.query('alter table public.lab_attempts enable trigger lab_attempts_assigned');
    await s.commit();
    return id;
  } catch (error) {
    await s.rollback().catch(() => {});
    throw error;
  }
}
