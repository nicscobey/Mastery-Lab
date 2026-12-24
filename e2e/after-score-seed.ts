import { seedFamily, type Family } from "./family-seed";
import { localSupabase } from "./local-supabase.mjs";

// A class of its own for "after a score" (docs/after-score-design.md): the
// family tests' teacher and student, and a 10-point quiz the student has
// handed in, with its score out. They got 1 of 2 on Counting moles, 0 of 1 on
// Gas laws, and Naming acids right. Counting moles and Gas laws each have
// questions beside the quiz to practice with. An observer is linked to them. Local database only.

export type AfterScore = Family & { courseId: string; periodId: string; quizId: string; assignmentId: string };

export async function seedAfterScore(label: string, settings: { practice_missed?: boolean; points_back?: number } = {}): Promise<AfterScore> {
  const family = await seedFamily(label, true);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-after-score-${label}`);
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [family.teacherEmail]);
    const [{ id: courseId }] = await s.owner("select id from public.courses where teacher_id = $1", [t]);
    const [{ id: periodId }] = await s.owner("select id from public.classes where course_id = $1", [courseId]);
    const make = async (sql: string, params: unknown[]): Promise<string> => (await s.as(t, sql, params))[0].id;
    const skill = (title: string) => make("select public.create_objective($1, null, null, $2, null) as id", [courseId, title]);
    const question = async (skillId: string, prompt: string) => {
      const id = await make("select public.create_question($1, $2, $3::text[], 1, 'Because it is.') as id", [skillId, prompt, ["Right", "Wrong 1", "Wrong 2", "Wrong 3"]]);
      await s.as(t, "select public.activate_question($1)", [id]);
      return id;
    };
    const moles = await skill("Counting many moles");
    const gases = await skill("Gas laws");
    const acids = await skill("Naming acids");
    const paper: [string, string, number][] = [
      ["Quiz moles 1", await question(moles, "Quiz moles 1"), 2],
      ["Quiz moles 2", await question(moles, "Quiz moles 2"), 2],
      ["Quiz gases 1", await question(gases, "Quiz gases 1"), 4],
      ["Quiz acids 1", await question(acids, "Quiz acids 1"), 2],
    ];
    for (let i = 1; i <= 7; i += 1) {
      await question(moles, `Moles practice ${i}`);
      await question(gases, `Gases practice ${i}`);
    }
    const quizId = await make("select public.create_test($1, null, 'Unit 3 quiz', 'quiz') as id", [courseId]);
    await s.as(t, "select public.set_test_items($1, $2::jsonb)", [quizId, JSON.stringify(paper.map(([, id, points]) => ({ kind: "question", question_id: id, points })))]);
    await s.as(t, "select public.save_assessment_settings($1, $2::jsonb)", [quizId, JSON.stringify({ show_answers: true, ...settings })]);
    await s.as(t, "select public.publish_test($1)", [quizId]);
    const assignmentId = await make(
      "select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', 'on_submit', true) as id",
      [quizId, periodId],
    );
    const [{ r }] = await s.as(family.student.id, "select public.start_assessment_attempt($1, null) as r", [assignmentId]);
    for (const q of r.paper as { question_id: string; prompt: string }[]) {
      const wrong = q.prompt === "Quiz moles 2" || q.prompt === "Quiz gases 1";
      const [{ id: choice }] = await s.owner(
        `select ch.id from public.question_choices ch join public.question_answer_keys k on k.question_id = ch.question_id
          where ch.question_id = $1 and (ch.id = k.correct_choice_id) = $2 order by ch.position limit 1`,
        [q.question_id, !wrong],
      );
      await s.as(family.student.id, "select public.save_assessment_answer($1, $2, $3, false)", [r.attempt_id, q.question_id, choice]);
    }
    await s.as(family.student.id, "select public.submit_assessment_attempt($1)", [r.attempt_id]);
    // The answers show once it has closed for everyone.
    await s.as(t, "select public.close_test_period_now($1)", [assignmentId]);
    return { ...family, courseId, periodId, quizId, assignmentId };
  } finally {
    await s.close();
  }
}
