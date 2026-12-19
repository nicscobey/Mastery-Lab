// A class's game settings (docs/game-mode-design.md), practice only. The
// database holds them on the class; these are the built-in defaults the page
// marks as "not the default" when changed.

export type GameSettings = {
  /** Quest look and stars: Salty, missions and stars. */
  quest: boolean;
  /** The period race (GS2): each period's share of the unit at Proficient. */
  race: boolean;
  /** Stars from answers a student can earn on one school day. */
  dailyGoal: number;
};

export const GAME_DEFAULTS: GameSettings = { quest: true, race: true, dailyGoal: 20 };

export const DAILY_GOAL_MIN = 5;
export const DAILY_GOAL_MAX = 100;

/** The database's names for the settings. */
export function gameSettingsPayload(s: Partial<GameSettings>) {
  const out: Record<string, boolean | number> = {};
  if (s.quest !== undefined) out.quest = s.quest;
  if (s.race !== undefined) out.race = s.race;
  if (s.dailyGoal !== undefined) out.daily_goal = s.dailyGoal;
  return out;
}
