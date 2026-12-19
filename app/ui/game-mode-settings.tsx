"use client";

import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { NotDefault } from "@/app/ui/assessment-settings";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { saveGameSettings } from "@/lib/game-actions";
import { GAME_DEFAULTS, type GameSettings } from "@/lib/game-settings";

// Class settings › Game mode (practice only) (docs/game-mode-design.md).
// Quizzes, tests, labs and videos never use any of it. Saves as the teacher
// edits, like the rest of the page.

export function GameModeSettings({ courseId, initial }: { courseId: string; initial: GameSettings }) {
  return (
    <Card title="Game mode (practice only)">
      <div className="divide-y divide-slate-100 px-5" data-testid="game-mode-settings">
        <GameSwitch
          courseId={courseId}
          setting="quest"
          label="Quest look and stars"
          help="Practice as a mission, with Salty, a start screen and a results screen. Each student can switch to the plain look."
          initial={initial.quest}
        />
      </div>
    </Card>
  );
}

function GameSwitch({
  courseId,
  setting,
  label,
  help,
  initial,
}: {
  courseId: string;
  setting: keyof GameSettings;
  label: string;
  help: string;
  initial: boolean;
}) {
  const id = useId();
  const [on, setOn] = useState(initial);
  const save = useAutosave(async (value: boolean) => saveGameSettings(courseId, { [setting]: value }));
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">
        {label}
      </label>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <input
            id={id}
            type="checkbox"
            role="switch"
            checked={on}
            aria-describedby={`${id}-help`}
            onChange={(e) => {
              setOn(e.target.checked);
              save.saveNow(e.target.checked);
            }}
            className="size-4 accent-brand-600"
            data-testid={`game-${setting}`}
          />
          <span className="text-sm text-slate-600">{on ? "On" : "Off"}</span>
          {on !== GAME_DEFAULTS[setting] && <NotDefault />}
          <SavedCheck state={save.state} error={save.error} />
        </div>
        <p id={`${id}-help`} className="text-sm text-slate-500">
          {help}
        </p>
      </div>
    </div>
  );
}
