import type { createClient } from "@/lib/supabase/server";
import { stitchPages } from "@/lib/hand-in/stitch";

// One try at stitching a handed-in version into its PDF, as the signed-in
// student or the period's teacher (their own session: storage rules let the
// student read their own files and the teacher their period's). The database
// counts the tries (at most 5) and records the PDF once it's there.

type Db = Awaited<ReturnType<typeof createClient>>;

export const BUCKET = "hand-ins";

export type StitchOutcome = "done" | "failed" | "skipped";

export async function stitchVersion(supabase: Db, versionId: string): Promise<StitchOutcome> {
  const begun = await supabase.rpc("begin_hand_in_stitch", { p_version_id: versionId });
  if (begun.error || typeof begun.data !== "number") return "skipped";
  const attempt = begun.data;
  const started = performance.now();
  try {
    const [version, pages] = await Promise.all([
      supabase.from("hand_in_versions").select("id, student_id, assignment_id, version").eq("id", versionId).single(),
      supabase.from("hand_in_pages").select("kind, path, rotation").eq("version_id", versionId).order("position"),
    ]);
    if (version.error || pages.error || !pages.data?.length) throw new Error("Couldn't read the version.");
    const title = await titleFor(supabase, version.data.assignment_id as string);
    const files = await Promise.all(
      pages.data.map(async (p) => {
        const file = await supabase.storage.from(BUCKET).download(p.path as string);
        if (file.error || !file.data) throw new Error("Couldn't read a page.");
        return { kind: p.kind as "image" | "pdf", rotation: Number(p.rotation), bytes: new Uint8Array(await file.data.arrayBuffer()) };
      }),
    );
    const pdf = await stitchPages(files, title);
    const path = `${version.data.student_id}/${version.data.assignment_id}/v${version.data.version}/handin-${attempt}.pdf`;
    const up = await supabase.storage.from(BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: false });
    if (up.error) throw new Error("Couldn't save the PDF.");
    const ms = Math.round(performance.now() - started);
    const done = await supabase.rpc("finish_hand_in_stitch", { p_version_id: versionId, p_ok: true, p_pdf_path: path, p_ms: ms });
    if (done.error) throw new Error("Couldn't record the PDF.");
    return "done";
  } catch {
    await supabase.rpc("finish_hand_in_stitch", { p_version_id: versionId, p_ok: false, p_pdf_path: null, p_ms: null });
    return "failed";
  }
}

async function titleFor(supabase: Db, assignmentId: string): Promise<string> {
  const { data } = await supabase.from("hand_in_assignments").select("hand_ins(title)").eq("id", assignmentId).maybeSingle();
  const h = data?.hand_ins as { title?: string } | { title?: string }[] | null | undefined;
  const title = Array.isArray(h) ? h[0]?.title : h?.title;
  return title ?? "Hand-in";
}
