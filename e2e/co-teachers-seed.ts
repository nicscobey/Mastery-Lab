import { randomUUID } from "node:crypto";
import { seedGraderClass, type GraderClass } from "./grader-seed";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// Classes for the co-teachers tests (docs/co-teachers-design.md): the
// grader's class with a second, empty period and one of each kind of work,
// and three more teachers at the school who aren't in it yet. Local database only.

export type Person = { id: string; email: string; name: string };
export type CoClass = GraderClass & {
  courseName: string;
  otherPeriodId: string;
  osei: Person;
  lindqvist: Person;
  adeyemi: Person;
  quizId: string;
  practiceId: string;
  videoId: string;
  labId: string;
  resourceId: string;
};

export async function seedCoClass(label: string): Promise<CoClass> {
  const g = await seedGraderClass({ students: 3, pages: 1, label, rubric: false });
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAdmin, createAssignment, createObjective, createPublishedReview } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open(`e2e-co-${randomUUID().slice(0, 8)}`);
  const tag = randomUUID().slice(0, 6);
  try {
    const admin = await createAdmin(s);
    const teacher = async (first: string, name: string): Promise<Person> => {
      // The other browser's run made one too. One of each name, so the test adds its own.
      await s.owner("update public.profiles set display_name = 'Earlier teacher' where display_name = $1", [name]);
      const email = `${first}-${tag}@stemwise.test`;
      const [{ id }] = await s.owner(
        `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                                 created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
         values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1, extensions.crypt($2, extensions.gen_salt('bf')), now(),
                 '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '') returning id`,
        [email, seed.password],
      );
      await s.owner(
        `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
         values (gen_random_uuid(), $1::uuid, $3::text, jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true), 'email', now(), now(), now())`,
        [id, email, String(id)],
      );
      const [{ code }] = await s.as(admin, "select public.create_teacher_invite($1) as code", [email]);
      await s.as(id, "select public.redeem_teacher_invite($1)", [code]);
      await s.owner("update public.profiles set display_name = $2 where id = $1", [id, name]);
      await s.as(id, "select public.complete_tutorial('teacher_home')");
      return { id, email, name };
    };
    const t = g.teacherId;
    const call = async (sql: string, params: unknown[] = []) => (await s.as(t, `select public.${sql} as v`, params))[0].v as string;
    const [{ name: courseName }] = await s.owner("select name from public.courses where id = $1", [g.courseId]);
    const [{ id: unit }] = await s.owner("select id from public.units where course_id = $1", [g.courseId]);
    await call("set_current_unit($1, $2)", [g.courseId, unit]);
    const [{ id: otherPeriodId }] = await s.owner(
      "insert into public.classes (teacher_id, course_id, name, section, school_year) select teacher_id, course_id, name, 'Period 6', school_year from public.classes where id = $1 returning id",
      [g.periodId],
    );
    const skill = await createObjective(s, t, 10, `Cells ${tag}`, g.courseId as never);
    const practiceId = await createPublishedReview(s, t, [skill.objectiveId], "Cell practice", g.courseId as never);
    await createAssignment(s, t, { reviewId: practiceId, classId: g.periodId, questionsPerAttempt: 5 });
    const quizId = await call("create_test($1, $2, 'Cell quiz', 'quiz')", [g.courseId, unit]);
    const essay = await call("create_test_spec_question($1, null, 'written', 'Explain what a cell wall does.', $2::jsonb, null, 5)", [
      quizId,
      JSON.stringify({ min: null, max: null, spell: true, looking: null }),
    ]);
    await call("set_test_items($1, $2::jsonb)", [quizId, JSON.stringify([{ kind: "question", question_id: essay, points: 5 }])]);
    await call("publish_test($1)", [quizId]);
    const testId = await call("assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'after_close', false)", [quizId, g.periodId]);
    for (const st of g.students) {
      const [{ v }] = await s.as(st.id, "select public.start_assessment_attempt($1) as v", [testId]);
      await s.as(st.id, "select public.save_assessment_given_answer($1, $2, $3::jsonb, false)", [v.attempt_id, essay, JSON.stringify({ text: `${st.name} says it holds the cell up.`, html: `<p>${st.name} says it holds the cell up.</p>` })]);
      await s.as(st.id, "select public.submit_assessment_attempt($1)", [v.attempt_id]);
    }
    const videoId = await call("new_video($1, $2, null, 'file', 'https://videos.example.org/clip.mp4', null, 'Cell clip', null, 300, null, null)", [g.courseId, unit]);
    await call("assign_video($1, $2, now() - interval '1 hour', now() + interval '1 day')", [videoId, g.periodId]);
    const labId = await call("add_lab_activity($1, $2, 'titration')", [g.courseId, unit]);
    await call("create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '1 day', true)", [labId, g.periodId]);
    const resourceId = await call("new_resource($1, $2, null, 'Cell notes')", [g.courseId, unit]);
    const kids = g.students.slice(0, 2).map((st) => st.id);
    const tables = await call("save_group_set($1, null, 'Lab tables', 'tables', true, null, null)", [g.courseId]);
    await call("save_groups($1, $2, $3::jsonb)", [tables, g.periodId, JSON.stringify([{ id: null, name: "Window table", students: kids }])]);
    const list = await call("save_group_set($1, null, 'Extra help', 'list', false, null, null)", [g.courseId]);
    await call("set_on_list($1, $2, $3::uuid[], true)", [list, g.periodId, kids]);
    return {
      ...g,
      courseName,
      otherPeriodId,
      osei: await teacher("osei", "Mr. Osei"),
      lindqvist: await teacher("lindqvist", "Ms. Lindqvist"),
      adeyemi: await teacher("adeyemi", "Ms. Adeyemi"),
      quizId,
      practiceId,
      videoId,
      labId,
      resourceId,
    };
  } finally {
    await s.close();
  }
}
