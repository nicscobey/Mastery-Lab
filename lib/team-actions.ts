"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

/** Join a team or switch to it (`teamId`), start one (`name`), or leave (neither). */
export async function pickTeam(courseId: string, setId: string, teamId: string | null, name: string | null): Promise<{ error?: string }> {
  await requireUser();
  if (![courseId, setId].every(isUuid) || (teamId !== null && !isUuid(teamId)) || (name !== null && typeof name !== "string")) return { error: RELOAD };
  const { error } = await (await createClient()).rpc("pick_team", { p_set_id: setId, p_group_id: teamId, p_name: name });
  // Also when it couldn't: a full team shows as full.
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/");
  return error ? { error: explain(error) } : {};
}
