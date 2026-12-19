import assert from "node:assert/strict";
import test from "node:test";
import { GAME_DEFAULTS, gameSettingsPayload } from "../game-settings";

test("game settings: the defaults, and the database's names for them", () => {
  assert.deepEqual(GAME_DEFAULTS, { quest: true, race: true, dailyGoal: 20 });
  assert.deepEqual(gameSettingsPayload({ dailyGoal: 25 }), { daily_goal: 25 });
  assert.deepEqual(gameSettingsPayload({ quest: false, race: true }), { quest: false, race: true });
  assert.deepEqual(gameSettingsPayload({}), {});
});
