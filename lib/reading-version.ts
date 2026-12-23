import { createClient } from "@/lib/supabase/server";

/** Which version of a reading or a hand-in's instructions this page shows (app/ui/work-updated.tsx). A hand-in goes by its id in the student's period. Null: it can't tell, so the page never says it changed. */
export async function getReadingVersion(kind: "resource" | "syllabus" | "handin", id: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("reading_version", { p_kind: kind, p_id: id });
  return typeof data === "string" ? data : null;
}
