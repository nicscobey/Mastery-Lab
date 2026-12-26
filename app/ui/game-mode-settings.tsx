"use client";

import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { NotDefault } from "@/app/ui/assessment-settings";
import { SchoolSets } from "@/app/ui/school-sets";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { saveGameSettings } from "@/lib/game-actions";
import { DAILY_GOAL_MAX, DAILY_GOAL_MIN, GAME_DEFAULTS, type GameSettings } from "@/lib/game-settings";

// Class settings › Game mode (practice only) (docs/game-mode-design.md).
// Quizzes, tests, labs and videos never use any of it. Saves as the teacher
// edits, like the rest of the page.

export function GameModeSettings({ courseId, initial, fixed = false }: { courseId: string; initial: GameSettings; /** The school decides stars and the race for every class. */ fixed?: boolean }) {
  return (
    <Card title="Game mode (practice only)">
      <div className="divide-y divide-slate-100 px-5" data-testid="game-mode-settings">
        {fixed && (
          <div className="py-3">
            <SchoolSets />
          </div>
        )}
        <GameSwitch
          courseId={courseId}
          setting="quest"
          label="Quest look and stars"
          help="Practice as a mission, with Salty, a start screen and a results screen. Each student can switch to the plain look."
          initial={initial.quest}
          fixed={fixed}
        />
        <DailyGoal courseId={courseId} initial={initial.dailyGoal} />
        <GameSwitch
          courseId={courseId}
          setting="race"
          label="Period race"
          help="Students see each period's share of the unit's skills at Proficient: never stars, never names. Shown only when 2 or more periods have 5 or more students."
          initial={initial.race}
          fixed={fixed}
        />
        <ComingLater
          label="Power-ups"
          help="50/50, Ask Salty and Come back later, earned by good habits. Off until you turn them on."
        />
        <ComingLater
          label="Choose your path"
          help="Students pick Easy or Hard before a card. Off until you turn it on."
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
  fixed,
}: {
  courseId: string;
  setting: "quest" | "race";
  label: string;
  help: string;
  initial: boolean;
  fixed: boolean;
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
            disabled={fixed}
            aria-describedby={`${id}-help`}
            onChange={(e) => {
              setOn(e.target.checked);
              save.saveNow(e.target.checked);
            }}
            className="size-4 accent-brand-600"
            data-testid={`game-${setting}`}
          />
          <span className="text-sm text-slate-600">{on ? "On" : "Off"}</span>
          {on !== GAME_DEFAULTS[setting] && !fixed && <NotDefault />}
          <SavedCheck state={save.state} error={save.error} />
        </div>
        <p id={`${id}-help`} className="text-sm text-slate-500">
          {help}
        </p>
      </div>
    </div>
  );
}

/** Stars from answers a student can earn on one school day (5 to 100). */
function DailyGoal({ courseId, initial }: { courseId: string; initial: number }) {
  const id = useId();
  const [text, setText] = useState(String(initial));
  const [saved, setSaved] = useState(initial);
  const save = useAutosave(async (value: number) => {
    const r = await saveGameSettings(courseId, { dailyGoal: value });
    if (r.ok) setSaved(value);
    return r;
  });
  const value = Number(text);
  const valid = /^\d+$/.test(text.trim()) && value >= DAILY_GOAL_MIN && value <= DAILY_GOAL_MAX;
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start" data-testid="daily-goal-row">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">
        Daily star goal
      </label>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min={DAILY_GOAL_MIN}
            max={DAILY_GOAL_MAX}
            step={1}
            value={text}
            aria-describedby={`${id}-help`}
            aria-invalid={!valid}
            onChange={(e) => {
              setText(e.target.value);
              const v = Number(e.target.value);
              if (/^\d+$/.test(e.target.value.trim()) && v >= DAILY_GOAL_MIN && v <= DAILY_GOAL_MAX) save.schedule(v);
            }}
            onBlur={() => {
              if (valid && value !== saved) save.saveNow(value);
            }}
            className="h-10 w-24 rounded-lg border border-slate-300 px-3 text-sm"
            data-testid="game-daily-goal"
          />
          <span className="text-sm text-slate-600">stars a day</span>
          {saved !== GAME_DEFAULTS.dailyGoal && <NotDefault />}
          <SavedCheck state={save.state} error={save.error} />
        </div>
        {!valid && (
          <p className="text-sm text-red-700" role="alert">
            Enter a whole number from {DAILY_GOAL_MIN} to {DAILY_GOAL_MAX}. The goal stays at {saved} until then.
          </p>
        )}
        <p id={`${id}-help`} className="text-sm text-slate-500">
          Stars from answers stop here each day, so practice is spread over several days. Answers still count toward
          Proficient after the goal, and the Proficient and Fluent stars always count.
        </p>
      </div>
    </div>
  );
}

/** A setting that isn't built yet: shown, off, and says so. */
function ComingLater({ label, help }: { label: string; help: string }) {
  const id = useId();
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[14rem_1fr] sm:items-start">
      <label htmlFor={id} className="text-sm font-medium text-slate-500">
        {label}
      </label>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <input id={id} type="checkbox" role="switch" checked={false} disabled aria-describedby={`${id}-help`} className="size-4" readOnly />
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Coming later</span>
        </div>
        <p id={`${id}-help`} className="text-sm text-slate-500">
          {help}
        </p>
      </div>
    </div>
  );
}
