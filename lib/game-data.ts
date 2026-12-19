import { io } from "next/cache";
import { GAME_DEFAULTS, type GameSettings } from "@/lib/game-settings";
import { createClient } from "@/lib/supabase/server";

/** A class's game settings, for its teacher (docs/game-mode-design.md). */
export async function getGameSettings(courseId: string): Promise<GameSettings> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.from("courses").select("game_quest").eq("id", courseId).maybeSingle();
  if (error) throw new Error("Could not load this class's game settings.");
  return { quest: typeof data?.game_quest === "boolean" ? data.game_quest : GAME_DEFAULTS.quest };
}
