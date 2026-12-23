import type { AnswerPage } from "@/lib/answer-files";
import { BUCKET } from "@/lib/hand-in/stitch-run";
import { rowsFor } from "@/lib/supabase/rows";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** The pages handed in with these attempts, in order, with links that work for `seconds` (RLS: the student's own, or their teacher's). */
export async function answerPagesOf(supabase: Db, attemptIds: string[], seconds: number): Promise<Map<string, AnswerPage[]>> {
  const out = new Map<string, AnswerPage[]>();
  const rows = await rowsFor(attemptIds, (some) =>
    supabase
      .from("assessment_answer_pages")
      .select("id, attempt_id, question_id, position, kind, path, thumb_path, original_path, original_name")
      .in("attempt_id", some)
      .order("attempt_id")
      .order("position")
      .order("id"),
  );
  if (rows.error) throw new Error("Could not load the files.");
  const data = rows.data ?? [];
  if (data.length === 0) return out;
  const paths = [...new Set(data.flatMap((r) => [r.path, r.thumb_path, r.original_path]).filter((p): p is string => typeof p === "string"))];
  const urls = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 500) {
    const { data: links } = await supabase.storage.from(BUCKET).createSignedUrls(paths.slice(i, i + 500), seconds);
    for (const l of links ?? []) if (l.path && l.signedUrl) urls.set(l.path, l.signedUrl);
  }
  const link = (p: unknown) => urls.get(p as string) ?? null;
  for (const r of data) {
    const page: AnswerPage = {
      id: r.id as string,
      questionId: (r.question_id as string | null) ?? null,
      kind: r.kind as AnswerPage["kind"],
      url: link(r.path),
      thumbUrl: link(r.thumb_path) ?? (r.kind === "image" ? link(r.path) : null),
      original: r.original_name ? { name: r.original_name as string, url: link(r.original_path) } : null,
    };
    out.set(r.attempt_id as string, [...(out.get(r.attempt_id as string) ?? []), page]);
  }
  return out;
}
