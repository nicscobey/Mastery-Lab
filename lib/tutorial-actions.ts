"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { TUTORIAL_KEYS, type TutorialKey } from "@/lib/tutorials";

/** Records that the signed-in user finished a guided tour. */
export async function completeTutorial(key: TutorialKey): Promise<void> {
  if (!(TUTORIAL_KEYS as readonly string[]).includes(key)) return;
  const supabase = await createClient();
  await supabase.rpc("complete_tutorial", { p_tutorial_key: key });
}

/** "Show the tutorials again" (Profile). */
export async function resetTutorials(): Promise<{ error?: string; ok?: boolean }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("reset_tutorials");
  if (error) return { error: "That didn't work. Please try again." };
  revalidatePath("/", "layout");
  return { ok: true };
}
