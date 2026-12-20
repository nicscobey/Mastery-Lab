import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// A class of its own for the Fill in the blanks tests (docs/review/fill-in-blanks.md):
// its own teacher and student (both sign in with the seed's password), one
// period, a skill of 10 Fill in the blanks questions (a typed blank, "H2O" with
// one typo allowed, and a dropdown, "ionic" of ionic / covalent in that order)
// in a practice assigned to the period, a second skill for the teacher's own
// question, and a quiz with one three-blank question (3 points), scores and
// answers on submit. Local database only.

export type BlanksClass = {
  teacherEmail: string;
  studentEmail: string;
  courseId: string;
  skillId: string;
  otherSkillId: string;
  assignmentId: string;
  periodId: string;
  quizId: string;
  periodQuizId: string;
};

export const PRACTICE_BLANKS = [
  { kind: "typed", answers: ["H2O"], rule: "typo", match_case: false },
  { kind: "dropdown", options: ["ionic", "covalent"], correct: 1, shuffle: false },
];
export const QUIZ_PROMPT = "Sodium is [blank 1]. Chlorine is [blank 2]. Neon is [blank 3].";
export const QUIZ_BLANKS = [
  { kind: "typed", answers: ["Na"], rule: "exact", match_case: true },
  { kind: "typed", answers: ["Cl"], rule: "exact", match_case: true },
  { kind: "typed", answers: ["Ne"], rule: "exact", match_case: true },
];

export async function seedBlanksClass(label: string): Promise<BlanksClass> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAdmin, createAssignment, createCourse, createObjective, createPublishedReview } = await import("../supabase/tests/lib/fixtures.mjs");
  const tag = `${label}-${Math.random().toString(36).slice(2, 7)}`;
  const s = await Session.open(`e2e-blanks-${tag}`);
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
    const teacher = await loginUser("blanks-teacher");
    const [{ code: invite }] = await s.as(admin, "select public.create_teacher_invite($1) as code", [teacher.email]);
    await s.as(teacher.id, "select public.redeem_teacher_invite($1)", [invite]);
    await s.owner("update public.profiles set display_name = $2 where id = $1", [teacher.id, "Mr. Okafor"]);
    const course = await createCourse(s, teacher.id, `Chemistry ${tag}`, ["Period 3"]);
    const period = course.periods[0];
    const { objectiveId } = await createObjective(s, teacher.id, 0, "Formulas", course.courseId);
    for (let i = 1; i <= 10; i += 1) {
      const [{ q }] = await s.as(teacher.id, "select public.create_blanks_question($1, $2, $3::jsonb, $4) as q", [
        objectiveId,
        `Formula ${i}: water is [blank 1], and salt is [blank 2].`,
        JSON.stringify(PRACTICE_BLANKS),
        "Water is H2O; salt is an ionic compound.",
      ]);
      await s.as(teacher.id, "select public.activate_question($1)", [q]);
    }
    const { objectiveId: otherSkillId } = await createObjective(s, teacher.id, 0, "Gases", course.courseId);
    const reviewId = await createPublishedReview(s, teacher.id, [objectiveId], "Formulas practice", course.courseId);
    const assignmentId = await createAssignment(s, teacher.id, { reviewId, classId: period.id });
    const student = await loginUser("blanks-student");
    await s.owner("update public.profiles set display_name = $2 where id = $1", [student.id, "Ana Student"]);
    await s.as(student.id, "select public.join_class($1)", [period.code]);
    const [{ id: quizId }] = await s.as(teacher.id, "select public.create_test($1, null, 'Symbols quiz', 'quiz') as id", [course.courseId]);
    await s.as(teacher.id, "select public.create_test_blanks_question($1, null, $2, $3::jsonb, null, 3)", [quizId, QUIZ_PROMPT, JSON.stringify(QUIZ_BLANKS)]);
    await s.as(teacher.id, "select public.publish_test($1)", [quizId]);
    const [{ id: periodQuizId }] = await s.as(
      teacher.id,
      "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id",
      [quizId, period.id],
    );
    return {
      teacherEmail: teacher.email,
      studentEmail: student.email,
      courseId: course.courseId,
      skillId: objectiveId,
      otherSkillId,
      assignmentId,
      periodId: period.id,
      quizId,
      periodQuizId,
    };
  } finally {
    await s.close();
  }
}

/** Closes the quiz for its period (it closed a minute ago), so answers can be shown. */
export async function closeBlanksQuiz(periodQuizId: string): Promise<void> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-blanks-close-${Math.random().toString(36).slice(2, 7)}`);
  try {
    await s.owner(
      `update public.assessment_assignments
          set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 minute' where id = $1`,
      [periodQuizId],
    );
  } finally {
    await s.close();
  }
}
