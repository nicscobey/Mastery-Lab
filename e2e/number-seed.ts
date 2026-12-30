import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// A class of its own for the number-answer tests (docs/review/number-answers.md):
// its own teacher and student (both sign in with the seed's password), one
// period, a skill of 10 number questions ("0.250 M" within 1%, 3 sig figs,
// units M or mol/L) in a practice assigned to the period. Kept apart from
// the shared seed. Runs on the local database only.

export type NumberClass = {
  teacherEmail: string;
  studentEmail: string;
  courseId: string;
  skillId: string;
  /** A second skill, not in the practice: questions written in a test go here. */
  otherSkillId: string;
  assignmentId: string;
  reviewId: string;
  /** With { quiz: true } (N2): the period, a published quiz assigned to it, and a draft quiz. */
  periodId?: string;
  quizId?: string;
  periodQuizId?: string;
  draftQuizId?: string;
};

export async function seedNumberClass(label: string, options: { quiz?: boolean; /** The quiz also has a typed answer (4 points, at least 5 words) and one on paper (3 points). */ graded?: boolean; /** The typed answer is scored with this rubric, shown to students. */ rubric?: object; /** The quiz also takes a PDF or Word file (2 points) and has a paper answer (3 points) with photos after submitting. */ files?: boolean; morePeriods?: string[] } = {}): Promise<NumberClass> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview } = await import("../supabase/tests/lib/fixtures.mjs");
  const tag = `${label}-${Math.random().toString(36).slice(2, 7)}`;
  const s = await Session.open(`e2e-number-${tag}`);
  try {
    const loginUser = async (who: string): Promise<{ id: string; email: string }> => {
      const email = `${who}-${tag}@stemwise.test`;
      const [{ id }] = await s.owner(
        `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                                 raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                                 confirmation_token, email_change, email_change_token_new, recovery_token)
         values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
                 extensions.crypt($2, extensions.gen_salt('bf')), now(),
                 '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')
         returning id`,
        [email, seed.password],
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
    const teacher = await loginUser("number-teacher");
    const [{ code: invite }] = await s.as(admin, "select public.create_teacher_invite($1) as code", [teacher.email]);
    await s.as(teacher.id, "select public.redeem_teacher_invite($1)", [invite]);
    await s.owner("update public.profiles set display_name = $2 where id = $1", [teacher.id, "Ms. Ruiz"]);
    const course = await createCourse(s, teacher.id, `Chemistry ${tag}`, ["Period 2", ...(options.morePeriods ?? [])]);
    const period = course.periods.find((p: { label: string }) => p.label === "Period 2")!;
    const { objectiveId } = await createObjective(s, teacher.id, 0, "Molarity", course.courseId);
    const spec = { answers: [{ kind: "percent", written: "0.250", tolerance: "1" }], sig_figs: 3, unit: "M", unit_aliases: ["mol/L"] };
    for (let i = 1; i <= 10; i += 1) {
      const [{ q }] = await s.as(teacher.id, "select public.create_number_question($1, $2, $3::jsonb, $4) as q", [
        objectiveId,
        `Molarity question ${i}: 0.500 mol in 2.00 L. What is the molarity?`,
        JSON.stringify(spec),
        "Molarity = moles ÷ liters.",
      ]);
      await s.as(teacher.id, "select public.activate_question($1)", [q]);
    }
    const { objectiveId: otherSkillId } = await createObjective(s, teacher.id, 0, "Atoms", course.courseId);
    const reviewId = await createPublishedReview(s, teacher.id, [objectiveId], "Molarity practice", course.courseId);
    const assignmentId = await createAssignment(s, teacher.id, { reviewId, classId: period.id });
    const student = await loginUser("number-student");
    await s.owner("update public.profiles set display_name = $2 where id = $1", [student.id, "Nia Student"]);
    await s.as(student.id, "select public.join_class($1)", [period.code]);
    const out: NumberClass = { teacherEmail: teacher.email, studentEmail: student.email, courseId: course.courseId, skillId: objectiveId, otherSkillId, assignmentId, reviewId };
    if (options.quiz) {
      // "Molarity quiz": a choice question (1 point) and a number question (2 points), scores and answers on submit.
      const [{ id: quizId }] = await s.as(teacher.id, "select public.create_test($1, null, 'Molarity quiz', 'quiz') as id", [course.courseId]);
      await s.as(teacher.id, "select public.create_test_question($1, null, $2, $3, 1, null, 1)", [
        quizId,
        "Which unit is molarity measured in?",
        ["mol/L", "g/mL", "mol/kg", "L/mol"],
      ]);
      await s.as(teacher.id, "select public.create_test_number_question($1, null, $2, $3::jsonb, $4, 2)", [
        quizId,
        "0.500 mol of NaCl is dissolved in 2.00 L. What is the molarity?",
        JSON.stringify(spec),
        "Molarity = moles ÷ liters.",
      ]);
      if (options.graded) {
        const ask = (type: string, prompt: string, spec: object, points: number) =>
          s.as(teacher.id, "select public.create_test_spec_question($1, null, $2, $3, $4::jsonb, null, $5)", [quizId, type, prompt, JSON.stringify(spec), points]);
        await ask("written", "Explain why molarity changes with temperature.", { min: 5, max: null, spell: true, looking: "The volume changes; the moles don't.", ...(options.rubric ? { rubric: { rubric: options.rubric, from: null, before: true } } : {}) }, 4);
        await ask("paper", "Draw the particles in a dilute solution.", { how: "paper", looking: null }, 3);
      }
      if (options.files) {
        const ask = (prompt: string, spec: object, points: number) =>
          s.as(teacher.id, "select public.create_test_spec_question($1, null, 'paper', $2, $3::jsonb, null, $4)", [quizId, prompt, JSON.stringify(spec), points]);
        await ask("Hand in your graph.", { how: "file", file_types: ["pdf", "word"], looking: null }, 2);
        await ask("Draw the particles in a dilute solution.", { how: "paper", looking: null }, 3);
      }
      await s.as(teacher.id, "select public.publish_test($1)", [quizId]);
      const [{ id: periodQuizId }] = await s.as(
        teacher.id,
        "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id",
        [quizId, period.id],
      );
      const [{ id: draftQuizId }] = await s.as(teacher.id, "select public.create_test($1, null, 'Draft quiz', 'quiz') as id", [course.courseId]);
      Object.assign(out, { periodId: period.id, quizId, periodQuizId, draftQuizId });
    }
    return out;
  } finally {
    await s.close();
  }
}

/** Closes the quiz for its period (it closed a minute ago), so answers can be shown (8c). */
export async function closeNumberQuiz(periodQuizId: string): Promise<void> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-number-close-${Math.random().toString(36).slice(2, 7)}`);
  try {
    await s.owner(
      `update public.assessment_assignments
          set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 second' where id = $1`,
      [periodQuizId],
    );
  } finally {
    await s.close();
  }
}

/** Runs `work` as the class's teacher, straight in the database: what another tab, or a co-teacher, did meanwhile. */
async function asTeacher<T>(c: NumberClass, work: (as: (sql: string, values: unknown[]) => Promise<{ id: string }[]>) => Promise<T>): Promise<T> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-number-as-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ id }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    return await work((sql, values) => s.as(id, sql, values));
  } finally {
    await s.close();
  }
}

/** Units in the class, and a lab in none of them. Returns the lab's id. */
export const addUnitsAndLab = (c: NumberClass, titles: string[]) =>
  asTeacher(c, async (as) => {
    for (const title of titles) await as("select public.create_unit($1, $2)", [c.courseId, title]);
    return (await as("select public.add_lab_activity($1, null, 'titration') as id", [c.courseId]))[0].id;
  });

/** One more choice question (1 point) at the end of the draft quiz. */
export const addDraftQuestion = (c: NumberClass, prompt: string) =>
  asTeacher(c, (as) => as("select public.create_test_question($1, null, $2, $3, 1, null, 1)", [c.draftQuizId, prompt, ["A", "B", "C", "D"]]));

/** A quiz that opens tomorrow and is due in three days, for the class's period: its id. */
export const scheduledQuiz = (c: NumberClass) =>
  asTeacher(c, async (as) => {
    const [{ id }] = await as("select public.create_test($1, null, 'Later quiz', 'quiz') as id", [c.courseId]);
    await as("select public.create_test_question($1, null, 'Later question', $2, 1, null, 1)", [id, ["A", "B", "C", "D"]]);
    await as("select public.publish_test($1)", [id]);
    await as("select public.assign_test($1, $2, now() + interval '1 day', now() + interval '3 days', true, '{}', 'on_submit', true) as id", [id, c.periodId]);
    return id;
  });

/** A resource students can see, and two more skills with enough questions for a practice: "Moles question 1" to 10, "Gases question 1" to 10. */
export const openLists = (c: NumberClass) =>
  asTeacher(c, async (as) => {
    for (const title of ["Moles", "Gases"]) {
      const [{ id }] = await as("select public.create_objective($1, null, null, $2, null) as id", [c.courseId, title]);
      for (let i = 1; i <= 10; i += 1) {
        const [{ id: q }] = await as("select public.create_question($1, $2, $3, 1, null) as id", [id, `${title} question ${i}`, ["A", "B", "C", "D"]]);
        await as("select public.activate_question($1)", [q]);
      }
    }
    const [{ id }] = await as("select public.new_resource($1, null, null, 'Notes') as id", [c.courseId]);
    await as("select public.save_resource($1, null, '<p>Notes.</p>', 'Notes.')", [id]);
    await as("select public.set_resource_visible($1, true)", [id]);
    return id;
  });

/** "Typed quiz", given to the class's period: one typed answer, which the teacher grades. */
export const typedOnlyQuiz = (c: NumberClass) =>
  asTeacher(c, async (as) => {
    const [{ id }] = await as("select public.create_test($1, null, 'Typed quiz', 'quiz') as id", [c.courseId]);
    await as("select public.create_test_spec_question($1, null, 'written', 'Why is water polar?', $2::jsonb, null, 2)", [id, JSON.stringify({ min: null, max: null, spell: true, looking: null })]);
    await as("select public.publish_test($1)", [id]);
    const [{ id: given }] = await as("select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id", [id, c.periodId]);
    return { id, given };
  });

/** The class's student takes a quiz and submits it. */
export async function submitQuiz(c: NumberClass, given: string): Promise<void> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-number-take-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ id }] = await s.owner("select id from auth.users where email = $1", [c.studentEmail]);
    const [{ r }] = await s.as(id, "select public.start_assessment_attempt($1, null) as r", [given]);
    await s.as(id, "select public.submit_assessment_attempt($1)", [r.attempt_id]);
  } finally {
    await s.close();
  }
}

/** The quiz's attempts ran out of time a minute ago. */
export const runOutOfTime = async (periodQuizId: string): Promise<void> => {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-number-time-${Math.random().toString(36).slice(2, 7)}`);
  try {
    // The update trigger only lets a deadline move later: off for this one change.
    await s.begin();
    await s.query("alter table public.assessment_attempts disable trigger assessment_attempts_update");
    await s.query("update public.assessment_attempts set started_at = now() - interval '2 hours', deadline_at = now() - interval '1 minute' where assignment_id = $1", [periodQuizId]);
    await s.query("alter table public.assessment_attempts enable trigger assessment_attempts_update");
    await s.commit();
  } finally {
    await s.close();
  }
};
