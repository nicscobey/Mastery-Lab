// A class's game settings (docs/game-mode-design.md), practice only. The
// database holds them on the class; these are the built-in defaults the page
// marks as "not the default" when changed.

export type GameSettings = {
  /** Quest look and stars: Salty, missions and (from GS1) stars. */
  quest: boolean;
};

export const GAME_DEFAULTS: GameSettings = { quest: true };
