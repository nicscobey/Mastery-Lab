"use server";

import { createClient } from "@/lib/supabase/server";

// The database half of adding a file to rich text (app/ui/use-file-uploads.ts):
// who is adding it, whether it's stored already, and recording it once the
// bytes are in Storage. Run on the server with the teacher's session cookie
// (docs/review/prod-fixes-dec21.md): on the live site the browser's own
// calls for these were refused (401) while the server's worked.

const BUCKET = "content-files";
const LINK_SECONDS = 4 * 60 * 60;
const SHA256 = /^[0-9a-f]{64}$/;

export type PrepareResult = { ok: true; teacherId: string; known: boolean } | { ok: false; problem: string };

/** The signed-in teacher, and whether a file with these bytes is stored already. */
export async function prepareFileUpload(sha256: string): Promise<PrepareResult> {
  if (!SHA256.test(sha256)) return { ok: false, problem: "That file didn't upload. Check your connection and try again." };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const me = data?.claims?.sub;
  if (!me) return { ok: false, problem: "You've been signed out. Sign in again, then add the file." };
  const known = await supabase.from("content_files").select("id").eq("teacher_id", me).eq("sha256", sha256).maybeSingle();
  return { ok: true, teacherId: me, known: Boolean(known.data) };
}

export type RegisterResult = { ok: true; id: string; url: string | null } | { ok: false; problem: string };

/** Records the uploaded file (the database reads its size and type from Storage) and makes a link to it. */
export async function registerContentFile(
  sha256: string,
  name: string,
  width: number | null,
  height: number | null,
): Promise<RegisterResult> {
  const failed = { ok: false as const, problem: "The file uploaded, but STEMwise couldn't record it. Try again." };
  if (!SHA256.test(sha256) || typeof name !== "string" || name.length === 0 || name.length > 500) return failed;
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("register_content_file", {
    p_sha256: sha256,
    p_name: name,
    p_width: width,
    p_height: height,
  });
  if (error || !id) return failed;
  const { data: claims } = await supabase.auth.getClaims();
  const me = claims?.claims?.sub;
  const signed = me ? await supabase.storage.from(BUCKET).createSignedUrl(`${me}/${sha256}`, LINK_SECONDS) : null;
  return { ok: true, id: id as string, url: signed?.data?.signedUrl ?? null };
}
