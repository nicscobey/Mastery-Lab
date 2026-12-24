// Shared passages (K5; docs/canvas-import-phase-2-design.md, "Step 3. Shared
// passages"): a reading, data table or scenario several questions use, written
// once in the editor at the Question level and shown with each question.

import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** A passage as the teacher's skill page lists it. */
export type BankPassage = {
  id: string;
  title: string;
  html: string;
  text: string;
  /** One of its questions has been given to a student: changing its text makes a revised copy. */
  frozen: boolean;
  /** An earlier version, kept for the questions students already answered. */
  earlier: boolean;
};

/** A question's passage as students (and teachers) see it with the question. */
export type ShownPassage = { id: string; html: string };

/** About a screenful: longer passages fold in practice and sit beside the questions on wide screens. */
export const LONG_PASSAGE_CHARS = 1200;

/**
 * The passages of these questions that the signed-in person may read, by
 * question id (passages_for_questions checks: the teacher's own, or a student
 * given the question). Questions without one, or that can't be read, are
 * absent. Never stops the page: on an error, no passages.
 */
export async function passagesFor(supabase: Supabase, questionIds: string[]): Promise<Map<string, ShownPassage>> {
  const out = new Map<string, ShownPassage>();
  const ids = [...new Set(questionIds)].filter(Boolean);
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await supabase.rpc("passages_for_questions", { p_question_ids: ids.slice(i, i + 500) });
    if (error) return out;
    for (const r of (data ?? []) as { question_id: string; passage_id: string; body_html: string }[]) {
      out.set(r.question_id, { id: r.passage_id, html: r.body_html });
    }
  }
  return out;
}

/** Plain-object form, for passing to client components. */
export const passageRecord = (map: Map<string, ShownPassage>): Record<string, ShownPassage> => Object.fromEntries(map);

/**
 * Where to show a passage in a list of questions in order: the passage goes
 * before the first question of each run of questions that share it, and
 * again if its questions are split up. Returns, per position, the passage to
 * show before that question, or null.
 */
export function passageBreaks(questionIds: string[], passages: Record<string, ShownPassage | undefined>): (ShownPassage | null)[] {
  let last: string | null = null;
  return questionIds.map((id) => {
    const p = passages[id] ?? null;
    const show = p && p.id !== last ? p : null;
    last = p?.id ?? null;
    return show;
  });
}

/** Is this passage long enough to fold (practice) or sit in its own column (tests, wide screens)? */
export const isLongPassage = (html: string) => html.replace(/<[^>]+>/g, "").length > LONG_PASSAGE_CHARS || /<table/i.test(html);

/**
 * The teacher's passages in one skill, oldest first, each with whether a
 * student was given one of its questions. Earlier versions (another passage
 * was revised from it) come last.
 */
export async function skillPassages(supabase: Supabase, teacherId: string, objectiveId: string): Promise<BankPassage[]> {
  const { data, error } = await supabase
    .from("question_passages")
    .select("id, title, body_html, body_text, revised_from_id, created_at")
    .eq("objective_id", objectiveId)
    .eq("teacher_id", teacherId)
    .order("created_at")
    .order("id");
  if (error) throw new Error("Could not load this skill's passages.");
  const rows = data ?? [];
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id as string);
  const { data: issued, error: issuedError } = await supabase
    .from("questions")
    .select("passage_id")
    .in("passage_id", ids)
    .not("first_issued_at", "is", null);
  if (issuedError) throw new Error("Could not load this skill's passages.");
  const frozen = new Set((issued ?? []).map((q) => q.passage_id as string));
  const replaced = new Set(rows.map((r) => r.revised_from_id as string | null).filter(Boolean));
  const list = rows.map((r) => ({
    id: r.id as string,
    title: r.title as string,
    html: r.body_html as string,
    text: r.body_text as string,
    frozen: frozen.has(r.id as string),
    earlier: replaced.has(r.id as string),
  }));
  return [...list.filter((p) => !p.earlier), ...list.filter((p) => p.earlier)];
}

/** Practice cards' passages, by card (attempt item) id. */
export async function cardPassages(
  supabase: Supabase,
  itemIds: string[],
  table: "attempt_items" | "missed_practice_cards" = "attempt_items",
): Promise<Record<string, ShownPassage>> {
  if (itemIds.length === 0) return {};
  const out: Record<string, ShownPassage> = {};
  for (let i = 0; i < itemIds.length; i += 500) {
    const { data, error } = await supabase.from(table).select("id, question_id").in("id", itemIds.slice(i, i + 500));
    if (error || !data) return out;
    const byQuestion = await passagesFor(supabase, data.map((r) => r.question_id as string));
    for (const r of data) {
      const p = byQuestion.get(r.question_id as string);
      if (p) out[r.id as string] = p;
    }
  }
  return out;
}

/** A test paper's passages: each question that has one gets it (on the server, beside its pictures). */
export async function withPaperPassages<T extends { question_id: string; passage?: ShownPassage }>(
  supabase: Supabase,
  paper: T[] | null | undefined,
): Promise<void> {
  if (!paper?.length) return;
  const byQuestion = await passagesFor(supabase, paper.map((q) => q.question_id));
  for (const q of paper) {
    const p = byQuestion.get(q.question_id);
    if (p) q.passage = p;
  }
}

/** A test result's passages, by question position (the result lists positions, not question ids). */
export async function resultPassages(supabase: Supabase, attemptId: string): Promise<Record<number, ShownPassage>> {
  const { data, error } = await supabase.from("assessment_attempt_items").select("position, question_id").eq("attempt_id", attemptId);
  if (error || !data?.length) return {};
  const byQuestion = await passagesFor(supabase, data.map((r) => r.question_id as string));
  const out: Record<number, ShownPassage> = {};
  for (const r of data) {
    const p = byQuestion.get(r.question_id as string);
    if (p) out[r.position as number] = p;
  }
  return out;
}
