import { rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";
import { toAnswerType } from "@/lib/question-types";
import type { BuilderQuestion, PoolQuestion, SkillQuestion } from "@/lib/tests";

// A skill's questions for an assessment's Questions tab. The page itself
// reads only what a random block draws from (readPools); the questions to pick
// from come one skill at a time, when the teacher chooses it (readSkillQuestions).
// A class can have a thousand questions. As the signed-in teacher (RLS).

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Row = { id: string; objective_id: string; prompt: string; answer_type: string; status: string; passage_id: string | null; library_key?: string | null };

export const QUESTION_COLUMNS = "id, objective_id, prompt, answer_type, status, passage_id, library_key";

/** Rows as the builder shows them, with their passages' titles. */
export async function toBuilderQuestions(supabase: Supabase, rows: Row[]): Promise<BuilderQuestion[]> {
  const passageIds = [...new Set(rows.flatMap((q) => (q.passage_id ? [q.passage_id] : [])))];
  const passages = await rowsFor(passageIds, (ids) => supabase.from("question_passages").select("id, title").in("id", ids).order("id"));
  const title = new Map((passages.data ?? []).map((p) => [p.id as string, p.title as string]));
  return rows.map((q) => ({
    id: q.id,
    objectiveId: q.objective_id,
    prompt: q.prompt,
    answerType: toAnswerType(q.answer_type),
    status: q.status as BuilderQuestion["status"],
    passage: q.passage_id ? (title.get(q.passage_id) ?? null) : null,
    passageId: q.passage_id,
    libraryKey: q.library_key ?? null,
  }));
}

/** The active questions of these skills, newest last: what a random block draws from. */
export async function readPools(supabase: Supabase, skillIds: string[]): Promise<Map<string, PoolQuestion[]>> {
  const [questions, held] = await Promise.all([
    rowsFor(skillIds, (ids) =>
      supabase.from("questions").select("id, objective_id, passage_id, created_at").in("objective_id", ids).eq("status", "active").order("created_at").order("id"),
    ),
    heldIn(supabase, skillIds),
  ]);
  if (questions.error || !held) throw new Error("Could not load this test.");
  const pools = new Map<string, PoolQuestion[]>(skillIds.map((id) => [id, []]));
  for (const q of questions.data ?? []) pools.get(q.objective_id as string)?.push({ id: q.id as string, passageId: q.passage_id as string | null, held: held.has(q.id as string) });
  return pools;
}

/** These questions, wherever they are. */
export async function readQuestions(supabase: Supabase, questionIds: string[]): Promise<BuilderQuestion[]> {
  const rows = await rowsFor(questionIds, (ids) => supabase.from("questions").select(QUESTION_COLUMNS).in("id", ids).order("id"));
  if (rows.error) throw new Error("Could not load this test.");
  return toBuilderQuestions(supabase, (rows.data ?? []) as Row[]);
}

/** One skill's active questions, newest last, with how the class does on them in practice. Null: it couldn't be read. */
export async function readSkillQuestions(supabase: Supabase, courseId: string, skillId: string): Promise<SkillQuestion[] | null> {
  const [questions, stats, held] = await Promise.all([
    rowsFor([skillId], (ids) =>
      supabase.from("questions").select(`${QUESTION_COLUMNS}, created_at`).in("objective_id", ids).eq("status", "active").order("created_at").order("id"),
    ),
    rowsFor([skillId], (ids) =>
      supabase
        .from("skill_question_stats")
        .select("question_id, answers, correct, top_wrong_choice_id")
        .eq("course_id", courseId)
        .is("class_id", null)
        .in("objective_id", ids)
        .order("question_id"),
    ),
    heldIn(supabase, [skillId]),
  ]);
  if (questions.error || stats.error || !held) return null;
  const wrongIds = [...new Set((stats.data ?? []).flatMap((r) => (r.top_wrong_choice_id ? [r.top_wrong_choice_id as string] : [])))];
  const [choices, shown] = await Promise.all([
    rowsFor(wrongIds, (ids) => supabase.from("question_choices").select("id, body").in("id", ids).order("id")),
    toBuilderQuestions(supabase, (questions.data ?? []) as Row[]),
  ]);
  if (choices.error) return null;
  const body = new Map((choices.data ?? []).map((c) => [c.id as string, c.body as string]));
  const statFor = new Map((stats.data ?? []).map((r) => [r.question_id as string, r]));
  return shown.map((q) => {
    const stat = statFor.get(q.id);
    return {
      ...q,
      passageId: q.passageId ?? null,
      answers: Number(stat?.answers ?? 0),
      correct: Number(stat?.correct ?? 0),
      topWrong: stat?.top_wrong_choice_id ? (body.get(stat.top_wrong_choice_id as string) ?? null) : null,
      held: held.has(q.id),
    };
  });
}

/** Held out of practice for any assessment. */
async function heldIn(supabase: Supabase, skillIds: string[]): Promise<Set<string> | null> {
  const { data, error } = await rowsFor(skillIds, (ids) =>
    supabase.from("held_questions").select("question_id").in("objective_id", ids).order("question_id").order("assessment_id"),
  );
  return error ? null : new Set((data ?? []).map((h) => h.question_id as string));
}
