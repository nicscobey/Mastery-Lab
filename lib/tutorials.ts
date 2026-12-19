import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Guided tours a user has finished (migration 18; RLS: own rows only).
// Call inside <Suspense>, after requireUser().

export const TUTORIAL_KEYS = ["student_home", "student_practice", "teacher_home", "autosave_tip", "stars_intro"] as const;
export type TutorialKey = (typeof TUTORIAL_KEYS)[number];

export async function getCompletedTutorials(): Promise<Set<string>> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.from("user_tutorials").select("tutorial_key");
  // A tour is a convenience: if this fails, don't block the page, and don't
  // show tours we can't record.
  if (error) return new Set(TUTORIAL_KEYS);
  return new Set((data ?? []).map((r) => r.tutorial_key));
}
