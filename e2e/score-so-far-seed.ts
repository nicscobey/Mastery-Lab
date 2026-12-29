import { seedFamily, type Family } from "./family-seed";
import { localSupabase } from "./local-supabase.mjs";

// A class of its own for the score so far (docs/review/score-so-far.md): the
// family tests' Ms. Rivera, Kim Park and Kim's observer, with two classmates.
//   - "Unit 3 Test": 18 questions that score themselves (40 points), then 19
//     written (6) and 20 on paper (4). Scores show when released. Kim (36 of
//     40) and Leo (40) wait for their grades; Priya is finished.
//   - "Unit 4 Quiz": 3 attempts, the highest counts, scores on submit. Kim's
//     first is finished (17 of 20); the second waits.
// Local database only.

export type ScoreSoFar = Family & { courseId: string; periodId: string; testId: string; periodTestId: string; quizId: string; periodQuizId: string; attempts: { kim: string; leo: string; quiz: string } };

export async function seedScoreSoFar(label: string): Promise<ScoreSoFar> {
  const family = await seedFamily(label, true);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { enrollStudent } = await import("../supabase/tests/lib/fixtures.mjs");
  const s = await Session.open(`e2e-score-so-far-${label}`);
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [family.teacherEmail]);
    const [{ id: courseId }] = await s.owner("select id from public.courses where teacher_id = $1", [t]);
    const [{ id: periodId }] = await s.owner("select id from public.classes where course_id = $1", [courseId]);
    const [{ code }] = await s.as(t, "select code from public.class_join_codes where class_id = $1", [periodId]);
    const make = async (sql: string, params: unknown[]): Promise<string> => (await s.as(t, sql, params))[0].id;
    const build = async (title: string, kind: string, points: number[], byHand: [string, string, object, number][], release: string) => {
      const test = await make("select public.create_test($1, null, $2, $3) as id", [courseId, title, kind]);
      for (const [i, p] of points.entries()) {
        await s.as(t, "select public.create_test_question($1, null, $2, $3, 1, null, $4)", [test, `${title} question ${i + 1}`, ["Right", "Wrong"], p]);
      }
      for (const [type, prompt, spec, p] of byHand) {
        await s.as(t, "select public.create_test_spec_question($1, null, $2, $3, $4::jsonb, null, $5)", [test, type, prompt, JSON.stringify(spec), p]);
      }
      // In order, so the numbers are always the same.
      await s.owner("update public.assessments set shuffle_questions = false where id = $1", [test]);
      await s.as(t, "select public.publish_test($1)", [test]);
      const placed = await make("select public.assign_test($1, $2, now() - interval '1 hour', now() + interval '1 day', true, '{}', $3, true) as id", [test, periodId, release]);
      return { test, placed };
    };
    const written: [string, string, object, number] = ["written", "Explain why it dissolves.", { min: null, max: null, spell: true, looking: "Secret: polar meets polar" }, 6];
    const sit = async (who: string, placed: string, wrong: string[]) => {
      const [{ r }] = await s.as(who, "select public.start_assessment_attempt($1, null) as r", [placed]);
      for (const q of r.paper as { question_id: string; prompt: string; answer_type: string }[]) {
        if (q.answer_type === "written" || q.answer_type === "paper") {
          const given = q.answer_type === "written" ? { text: "Like dissolves like.", html: null } : { done: true };
          await s.as(who, "select public.save_assessment_given_answer($1, $2, $3::jsonb, false)", [r.attempt_id, q.question_id, JSON.stringify(given)]);
          continue;
        }
        const [{ id }] = await s.owner("select id from public.question_choices where question_id = $1 and body = $2", [q.question_id, wrong.includes(q.prompt) ? "Wrong" : "Right"]);
        await s.as(who, "select public.save_assessment_answer($1, $2, $3, false)", [r.attempt_id, q.question_id, id]);
      }
      await s.as(who, "select public.submit_assessment_attempt($1)", [r.attempt_id]);
      return r.attempt_id as string;
    };
    const grade = async (attempt: string, points: number[]) => {
      const rows = await s.owner(
        "select i.question_id as id from public.assessment_attempt_items i join public.questions q on q.id = i.question_id where i.attempt_id = $1 and q.answer_type in ('written', 'paper') order by i.position",
        [attempt],
      );
      for (const [i, p] of points.entries()) await s.as(t, "select public.grade_test_answer($1, $2, $3, null)", [attempt, rows[i].id, p]);
    };
    const classmate = async (name: string) => {
      const id = await enrollStudent(s, code, name);
      await s.owner("update public.profiles set display_name = $2 where id = $1", [id, name]);
      return id;
    };
    const kim = family.student.id;
    const leo = await classmate("Leo Ortiz");
    const priya = await classmate("Priya Nair");

    const test = await build("Unit 3 Test", "test", [4, 4, ...Array(16).fill(2)], [written, ["paper", "Draw the crystal.", { how: "paper", looking: null }, 4]], "manual");
    const quiz = await build("Unit 4 Quiz", "quiz", [5, 5, 5], [["written", "Why?", { min: null, max: null, spell: true, looking: null }, 5]], "on_submit");
    await s.owner("update public.assessment_assignments set attempts_allowed = 3, attempt_counts = 'highest' where id = $1", [quiz.placed]);
    const first = await sit(kim, quiz.placed, []);
    await grade(first, [2]);
    const second = await sit(kim, quiz.placed, ["Unit 4 Quiz question 1"]);
    const attempts = { kim: await sit(kim, test.placed, ["Unit 3 Test question 1"]), leo: await sit(leo, test.placed, []), quiz: second };
    await grade(await sit(priya, test.placed, []), [5, 4]);
    return { ...family, courseId, periodId, testId: test.test, periodTestId: test.placed, quizId: quiz.test, periodQuizId: quiz.placed, attempts };
  } finally {
    await s.close();
  }
}

/** Changes which attempt of the quiz counts, and how many they get. */
export async function quizCounts(c: ScoreSoFar, counts: "highest" | "latest" | "average", attempts = 3): Promise<void> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-score-so-far-counts-${Math.random().toString(36).slice(2, 7)}`);
  try {
    await s.owner("update public.assessment_assignments set attempt_counts = $2, attempts_allowed = $3 where id = $1", [c.periodQuizId, counts, attempts]);
  } finally {
    await s.close();
  }
}

/** The teacher gives the hand-graded answers of one paper these points, in order (null leaves one waiting). */
export async function gradePaper(c: ScoreSoFar, attempt: string, points: (number | null)[]): Promise<void> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-score-so-far-grade-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    const rows = await s.owner(
      "select i.question_id as id from public.assessment_attempt_items i join public.questions q on q.id = i.question_id where i.attempt_id = $1 and q.answer_type in ('written', 'paper') order by i.position",
      [attempt],
    );
    for (const [i, p] of points.entries()) if (p !== null) await s.as(t, "select public.grade_test_answer($1, $2, $3, 'Secret comment')", [attempt, rows[i].id, p]);
  } finally {
    await s.close();
  }
}

/** The class takes 10% off for each day late, and this quiz was due half an hour ago: what was handed in since is late. */
export async function dueBefore(c: { courseId: string; teacherEmail: string; periodQuizId: string }): Promise<void> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-score-so-far-late-${Math.random().toString(36).slice(2, 7)}`);
  try {
    const [{ id: t }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    const policy = { missing_on: false, missing_percent: 0, late_on: true, late_percent: 10, late_interval: "day", lowest_percent: 0 };
    await s.as(t, "select public.save_late_policy_draft($1, $2::jsonb)", [c.courseId, JSON.stringify(policy)]);
    await s.as(t, "select public.apply_late_policy($1)", [c.courseId]);
    await s.owner("update public.assessment_assignments set due_at = now() - interval '30 minutes' where id = $1", [c.periodQuizId]);
  } finally {
    await s.close();
  }
}
