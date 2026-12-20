"use server";

import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// "✓ Opened" on a student's class page (U4): recorded when a student opens a
// resource. Never graded; the database checks they can read it.

export async function markResourceOpened(resourceId: string): Promise<void> {
  await requireUser();
  if (!isUuid(resourceId)) return;
  const supabase = await createClient();
  // Nothing to tell the student if it fails: it only changes a word on the class page.
  await supabase.rpc("mark_resource_opened", { p_resource_id: resourceId });
}
