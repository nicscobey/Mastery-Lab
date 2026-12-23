import { createClient } from "@/lib/supabase/server";
import type { QuestionBack } from "@/lib/question-types";

/** The name of the practice or assessment a question was opened from; null when it isn't the teacher's (RLS). */
export async function questionBackName(back: QuestionBack): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from(back.kind === "practice" ? "reviews" : "assessments").select("title").eq("id", back.id).maybeSingle();
  return (data?.title as string | undefined) ?? null;
}

/** The skill holding the questions kept only in this assessment. */
export async function isOwnSkill(supabase: Awaited<ReturnType<typeof createClient>>, testId: string, skillId: string): Promise<boolean> {
  const { data } = await supabase.from("assessments").select("id").eq("id", testId).eq("test_only_objective_id", skillId).maybeSingle();
  return Boolean(data);
}

/** The skill a question just made is in (RLS: the teacher's own), and whether it's still a draft. */
export async function questionPlace(questionId: string): Promise<{ questionId: string; skillId: string; draft: boolean } | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("questions").select("id, objective_id, status").eq("id", questionId).maybeSingle();
  return data ? { questionId, skillId: data.objective_id as string, draft: data.status === "draft" } : null;
}
