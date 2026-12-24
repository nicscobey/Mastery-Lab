import { askedPicture } from "@/lib/placed-answers";
import { hasPictures, type EditorPicture, type PictureMap } from "@/lib/question-pictures";
import { rowsFor } from "@/lib/supabase/rows";
import type { createClient } from "@/lib/supabase/server";

// Pictures for the questions a page shows, with links made on the server
// (docs/number-and-picture-questions-design.md, "Storage and safety"). The
// signed-in user's own rights decide: the question_pictures rows they can
// read (RLS), and links only to those files (the bucket's policy). A student
// gets an explanation picture only once they've answered the question.

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const QUESTION_PICTURES_BUCKET = "question-pictures";

/** Long enough for a homework session. */
const LINK_SECONDS = 4 * 60 * 60;

export type PictureRow = {
  question_id: string;
  id: string;
  place: string;
  path: string;
  width: number;
  height: number;
  alt_text: string;
};

/**
 * Each question's pictures, by question id, then picture id. Explanation
 * pictures only with `explanations`. A picture whose link couldn't be made
 * has `url: null` (the page says it didn't load). Never throws: a page with
 * pictures it can't show still shows its questions.
 */
export async function picturesFor(
  supabase: Supabase,
  questionIds: string[],
  { explanations = false }: { explanations?: boolean } = {},
): Promise<Record<string, PictureMap>> {
  const out: Record<string, PictureMap> = {};
  const ids = [...new Set(questionIds)];
  if (ids.length === 0) return out;
  const { data, error } = await rowsFor(ids, (some) =>
    supabase
      .from("question_pictures")
      .select("question_id, id, place, path, width, height, alt_text")
      .in("question_id", some)
      .order("question_id")
      .order("id"),
  );
  if (error || !data) return out;
  const rows = (data as PictureRow[]).filter((r) => explanations || r.place !== "explanation");
  if (rows.length === 0) return out;
  const links = await signedLinks(supabase, rows.map((r) => r.path));
  for (const r of rows) {
    (out[r.question_id] ??= {})[r.id] = { url: links.get(r.path) ?? null, width: r.width, height: r.height, alt: r.alt_text };
  }
  return out;
}

/** Links to these files, for the signed-in user (only the files the bucket lets them read). */
export async function signedLinks(supabase: Supabase, paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths)];
  const links = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 100) {
    const some = unique.slice(i, i + 100);
    const { data } = await supabase.storage.from(QUESTION_PICTURES_BUCKET).createSignedUrls(some, LINK_SECONDS);
    for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) links.set(d.path, d.signedUrl);
  }
  return links;
}

/**
 * Video questions' pictures (video_question_pictures), by question id, then
 * picture id, as picturesFor does for bank questions. The database decides
 * who gets which (RLS): the video's teacher every picture; a student of a
 * period the video is open to, the question's and the choices' pictures, and
 * the feedback's only after a wrong try. Never throws.
 */
export async function videoPicturesFor(supabase: Supabase, questionIds: string[]): Promise<Record<string, PictureMap>> {
  const out: Record<string, PictureMap> = {};
  const rows = await videoPictureRows(supabase, questionIds);
  if (rows.length === 0) return out;
  const links = await signedLinks(supabase, rows.map((r) => r.path));
  for (const r of rows) {
    (out[r.question_id] ??= {})[r.id] = { url: links.get(r.path) ?? null, width: r.width, height: r.height, alt: r.alt_text };
  }
  return out;
}

/** Video questions' pictures as the editor opens them: every place, with links (the teacher's own: RLS). */
export async function videoEditorPictures(supabase: Supabase, questionIds: string[]): Promise<Record<string, EditorPicture[]>> {
  const out: Record<string, EditorPicture[]> = {};
  const rows = await videoPictureRows(supabase, questionIds);
  if (rows.length === 0) return out;
  const links = await signedLinks(supabase, rows.map((r) => r.path));
  for (const r of rows) {
    (out[r.question_id] ??= []).push({ id: r.id, path: r.path, width: r.width, height: r.height, alt: r.alt_text, url: links.get(r.path) ?? null });
  }
  return out;
}

async function videoPictureRows(supabase: Supabase, questionIds: string[]): Promise<PictureRow[]> {
  const ids = [...new Set(questionIds)];
  if (ids.length === 0) return [];
  const { data, error } = await rowsFor(ids, (some) =>
    supabase
      .from("video_question_pictures")
      .select("question_id, id, place, path, width, height, alt_text")
      .in("question_id", some)
      .order("question_id")
      .order("id"),
  );
  return error || !data ? [] : (data as PictureRow[]);
}

/** A question's pictures as its editor opens them: every place, with links (the teacher's own question: RLS). */
export async function editorPictures(supabase: Supabase, questionId: string): Promise<EditorPicture[]> {
  const { data, error } = await supabase
    .from("question_pictures")
    .select("question_id, id, place, path, width, height, alt_text")
    .eq("question_id", questionId)
    .order("id");
  if (error || !data) return [];
  const rows = data as PictureRow[];
  const links = await signedLinks(supabase, rows.map((r) => r.path));
  return rows.map((r) => ({ id: r.id, path: r.path, width: r.width, height: r.height, alt: r.alt_text, url: links.get(r.path) ?? null }));
}

/**
 * Pictures for dealt practice cards, by card (attempt item) id. Only cards
 * whose text points at a picture are looked up. Explanation pictures come
 * once the student has answered: the database decides (RLS).
 */
export async function cardPictures(
  supabase: Supabase,
  cards: { itemId: string; texts: (string | null | undefined)[]; ask?: unknown }[],
  /** Where the cards are: practice, or "Practice what you missed". */
  table: "attempt_items" | "missed_practice_cards" = "attempt_items",
): Promise<Record<string, PictureMap>> {
  const pictured = cards.filter((c) => askedPicture(c.ask) || c.texts.some((t) => hasPictures(t))).map((c) => c.itemId);
  if (pictured.length === 0) return {};
  const { data, error } = await rowsFor(pictured, (some) => supabase.from(table).select("id, question_id").in("id", some).order("id"));
  if (error || !data) return {};
  const byQuestion = await picturesFor(supabase, data.map((r) => r.question_id as string), { explanations: true });
  return Object.fromEntries(data.map((r) => [r.id as string, byQuestion[r.question_id as string] ?? {}]));
}

/** A test paper's pictures: each question gets its own (no explanation pictures: a test shows none). */
export async function withPaperPictures<T extends { question_id: string; prompt: string; choices: { body: string }[]; ask?: unknown; pictures?: PictureMap }>(
  supabase: Supabase,
  paper: T[] | null | undefined,
): Promise<void> {
  const pictured = (paper ?? []).filter((q) => hasPictures(q.prompt) || askedPicture(q.ask) || q.choices.some((c) => hasPictures(c.body)));
  if (pictured.length === 0) return;
  const byQuestion = await picturesFor(supabase, pictured.map((q) => q.question_id));
  for (const q of pictured) q.pictures = byQuestion[q.question_id] ?? {};
}

/** A test result's pictures, by question position (the result lists positions, not question ids). */
export async function resultPictures(
  supabase: Supabase,
  attemptId: string,
  answers: { position: number; prompt: string; choices: { body: string }[]; ask?: unknown; explanation?: string | null }[],
): Promise<Record<number, PictureMap>> {
  const pictured = answers.filter((a) => hasPictures(a.prompt) || hasPictures(a.explanation) || askedPicture(a.ask) || a.choices.some((c) => hasPictures(c.body)));
  if (pictured.length === 0) return {};
  const { data, error } = await supabase
    .from("assessment_attempt_items")
    .select("position, question_id")
    .eq("attempt_id", attemptId)
    .in("position", pictured.map((a) => a.position));
  if (error || !data) return {};
  const byQuestion = await picturesFor(supabase, data.map((r) => r.question_id as string), { explanations: true });
  return Object.fromEntries(data.map((r) => [r.position as number, byQuestion[r.question_id as string] ?? {}]));
}
