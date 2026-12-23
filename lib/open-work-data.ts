import { filesFor } from "@/lib/content-files-data";
import type { FileMap } from "@/lib/rich-render";
import { readKept, type HeldEdit, type OpenWorkKind } from "@/lib/open-work";
import { createClient } from "@/lib/supabase/server";

export type OpenWorkState = {
  version: string;
  /** Edits this teacher hadn't saved when their browser closed. */
  kept: { edits: HeldEdit[]; version: string; at: string } | null;
  /** Links to the pictures and files in them. */
  files: FileMap;
};

/** For a page that edits work students can open. Call after requireTeacher(). */
export async function getOpenWork(kind: OpenWorkKind, itemId: string): Promise<OpenWorkState> {
  const supabase = await createClient();
  const [version, kept] = await Promise.all([
    supabase.rpc("open_work_version", { p_kind: kind, p_item_id: itemId }),
    supabase.from("unsaved_edits").select("edits, version, updated_at").eq("kind", kind).eq("item_id", itemId).maybeSingle(),
  ]);
  if (version.error || kept.error) throw new Error("Could not load what was being edited.");
  const edits = readKept(kept.data?.edits);
  const texts = edits.flatMap((e) => (e.value && typeof e.value === "object" ? Object.values(e.value).filter((v) => typeof v === "string") : []));
  return {
    version: version.data as string,
    kept: edits.length > 0 ? { edits, version: kept.data!.version as string, at: kept.data!.updated_at as string } : null,
    files: await filesFor(supabase, ...texts),
  };
}
