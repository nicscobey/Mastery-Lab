import { io } from "next/cache";
import { GAME_DEFAULTS, type GameSettings } from "@/lib/game-settings";
import { parseRace, type RaceInfo } from "@/lib/quest";
import { createClient } from "@/lib/supabase/server";

/** A class's game settings, for its teacher (docs/game-mode-design.md). */
export async function getGameSettings(courseId: string): Promise<GameSettings> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("courses")
    .select("game_quest, game_race, daily_star_goal")
    .eq("id", courseId)
    .maybeSingle();
  if (error) throw new Error("Could not load this class's game settings.");
  return {
    quest: typeof data?.game_quest === "boolean" ? data.game_quest : GAME_DEFAULTS.quest,
    race: typeof data?.game_race === "boolean" ? data.game_race : GAME_DEFAULTS.race,
    dailyGoal: typeof data?.daily_star_goal === "number" ? data.daily_star_goal : GAME_DEFAULTS.dailyGoal,
  };
}

/** The period race for a class's current unit, for its teacher; null when off, not enough periods, or unreadable. */
export async function getCoursePeriodRace(courseId: string): Promise<RaceInfo | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("course_period_race", { p_course_id: courseId });
  return error ? null : parseRace(data);
}
