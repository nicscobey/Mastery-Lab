import type { FileMap } from "@/lib/rich-render";
import { parseCleanupDays, type CleanupDay } from "@/lib/file-cleanup";
import type { createClient } from "@/lib/supabase/server";

// Files and pictures stored in STEMwise (docs/resources-design.md §3, R2),
// with links made on the server for the person looking. Their own rights
// decide: the content_files rows they can read (RLS: the file's teacher, or
// someone who can see an item that uses it) and links only to those files
// (the bucket's policy). A file they can't see simply isn't in the map, and
// the page says it can't be opened.

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const CONTENT_FILES_BUCKET = "content-files";

/** Long enough for a lesson. */
const LINK_SECONDS = 4 * 60 * 60;
/** More than any page needs; a page with more shows the rest as "can't be opened". */
const MAX_FILES = 100;

/** The ids of the stored files in rich text (pictures and attachment cards), in order. */
export function contentFileIds(html: string | null | undefined): string[] {
  const ids = [...(html ?? "").matchAll(/data-file(?:-picture)?="([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/g)].map((m) => m[1]);
  return [...new Set(ids)];
}

/** Links for the files in these texts. Never throws: a page whose files can't be reached still shows its words. */
export async function filesFor(supabase: Supabase, ...htmls: (string | null | undefined)[]): Promise<FileMap> {
  const ids = [...new Set(htmls.flatMap((h) => contentFileIds(h)))].slice(0, MAX_FILES);
  const out: FileMap = {};
  if (ids.length === 0) return out;
  const { data, error } = await supabase.from("content_files").select("id, path, name, bytes, mime").in("id", ids);
  if (error || !data) return out;
  const bucket = supabase.storage.from(CONTENT_FILES_BUCKET);
  await Promise.all(
    data.map(async (f) => {
      const name = f.name as string;
      const [open, download] = await Promise.all([
        bucket.createSignedUrl(f.path as string, LINK_SECONDS),
        bucket.createSignedUrl(f.path as string, LINK_SECONDS, { download: name }),
      ]);
      out[f.id as string] = {
        url: open.data?.signedUrl ?? null,
        downloadUrl: download.data?.signedUrl ?? null,
        name,
        bytes: Number(f.bytes),
        mime: f.mime as string,
      };
    }),
  );
  return out;
}

/** What the signed-in teacher has stored (files and question pictures) and their limit; null if it can't be read. */
export async function getMyStorage(supabase: Supabase): Promise<{ used: number; limit: number } | null> {
  const { data, error } = await supabase.rpc("my_storage");
  if (error || !data) return null;
  const d = data as { used: number | string; limit: number | string };
  return { used: Number(d.used), limit: Number(d.limit) };
}

/** The last days STEMwise removed the teacher's unused pictures and files (newest first); null if it can't be read. */
export async function getMyFileCleanups(supabase: Supabase): Promise<CleanupDay[] | null> {
  const { data, error } = await supabase.rpc("my_file_cleanups");
  if (error) return null;
  return parseCleanupDays(data);
}
