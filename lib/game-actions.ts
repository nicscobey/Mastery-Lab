"use server";

import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import type { GameSettings } from "@/lib/game-settings";
import { createClient } from "@/lib/supabase/server";

// Class settings › Game mode (practice only) (docs/game-mode-design.md). Saves
// as the teacher edits, like the rest of the page; the database checks the
// class is theirs and refuses any setting it doesn't know.

export type GameResult = { error?: string; retry?: boolean; ok?: boolean };

export async function saveGameSettings(courseId: string, settings: Partial<GameSettings>): Promise<GameResult> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof settings !== "object" || settings === null) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_game_settings", { p_course_id: courseId, p_settings: settings });
  if (error) return saveError(error);
  return { ok: true };
}
