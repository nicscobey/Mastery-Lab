import type { SupabaseClient } from "@supabase/supabase-js";
import { BLANK_KEY_COLUMNS, blanksPayload, specFromKey, type BlankKey } from "@/lib/blanks-answer";
import { loadNumberSpecs } from "@/lib/question-bank";
import { madeWith } from "@/lib/sent-before";
import { steadyJson } from "@/lib/text-mark";

/** A new question as it's being saved. `key`: its number, blanks or settings, as sent. */
export type SentQuestion = {
  prompt: string;
  explanation: string;
  type: string;
  choices?: string[];
  /** The right choices' positions, from 1. */
  correct?: number[];
  key?: unknown;
};

/**
 * The question a first try already made, when its answer got lost and this
 * is Try again (lib/sent-before.ts): the same words, choices and right
 * answer. `objectiveId`: undefined when it can be in any skill.
 */
export async function questionMade(db: SupabaseClient, since: string, sent: SentQuestion, objectiveId?: string): Promise<string[]> {
  const ids = await madeWith(db, "questions", { prompt: sent.prompt, answer_type: sent.type, ...(objectiveId ? { objective_id: objectiveId } : {}) }, since);
  const same = await Promise.all(ids.map(async (id) => ((await isSame(db, id, sent)) ? id : null)));
  return same.filter((id) => id !== null);
}

async function isSame(db: SupabaseClient, id: string, sent: SentQuestion): Promise<boolean> {
  const { data: keys } = await db.from("question_answer_keys").select("correct_choice_id, explanation").eq("question_id", id).maybeSingle();
  if (!keys || (keys.explanation ?? "") !== sent.explanation) return false;
  if (sent.type === "number") return steadyJson((await loadNumberSpecs(db, [id]))?.get(id)) === steadyJson(sent.key);
  if (sent.type === "blanks") {
    const { data } = await db.from("question_blank_keys").select(BLANK_KEY_COLUMNS).eq("question_id", id).order("position");
    return steadyJson(blanksPayload(((data ?? []) as unknown as BlankKey[]).map(specFromKey))) === steadyJson(sent.key);
  }
  if (!sent.choices) {
    const { data } = await db.from("question_specs").select("spec").eq("question_id", id).maybeSingle();
    return data !== null && steadyJson(data.spec) === steadyJson(sent.key);
  }
  const [{ data: choices }, { data: right }] = await Promise.all([
    db.from("question_choices").select("id, body").eq("question_id", id).order("position"),
    db.from("question_choice_keys").select("choice_id").eq("question_id", id),
  ]);
  const correct = new Set(sent.type === "choices" ? (right ?? []).map((r) => r.choice_id) : [keys.correct_choice_id]);
  const positions = (choices ?? []).flatMap((c, i) => (correct.has(c.id) ? [i + 1] : []));
  return steadyJson([(choices ?? []).map((c) => c.body), positions]) === steadyJson([sent.choices, sent.correct]);
}
