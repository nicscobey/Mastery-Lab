"use client";

import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { NotDefault } from "@/app/ui/assessment-settings";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { setStudentUnitView, setStudentUnitViewSwitch } from "@/lib/unit-view-actions";
import type { UnitView } from "@/lib/unit-weeks";

// Class settings › Units (U5): the view students get, and whether they may
// switch to the other one. List and no switching are the defaults; Week by
// week puts each dated heading on its own row.

export function UnitViewSetting({ courseId, initial, initialSwitch }: { courseId: string; initial: UnitView; initialSwitch: boolean }) {
  const id = useId();
  const [view, setView] = useState(initial);
  const save = useAutosave(async (value: UnitView) => setStudentUnitView(courseId, value));
  const [canSwitch, setCanSwitch] = useState(initialSwitch);
  const saveSwitch = useAutosave(async (value: boolean) => setStudentUnitViewSwitch(courseId, value));
  const choices: { id: UnitView; label: string }[] = [
    { id: "list", label: "List" },
    { id: "week", label: "Week by week" },
  ];
  return (
    <Card title="Units">
      <div className="grid gap-2 px-5 py-4 sm:grid-cols-[14rem_1fr] sm:items-start" data-testid="unit-view-setting">
        <span id={`${id}-label`} className="text-sm font-medium text-slate-700">
          Students see units as
        </span>
        <div className="space-y-1">
          <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {choices.map((c) => (
              <label key={c.id} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${id}-view`}
                  checked={view === c.id}
                  onChange={() => {
                    setView(c.id);
                    save.saveNow(c.id);
                  }}
                  className="accent-brand-600"
                />
                {c.label}
              </label>
            ))}
            {view !== "list" && <NotDefault />}
            <SavedCheck state={save.state} error={save.error} />
          </div>
          <p id={`${id}-help`} className="text-sm text-slate-500">
            Week by week shows each dated heading as a row, with in-class notes, work due and things to read side by side.
          </p>
        </div>
        <label htmlFor={`${id}-switch`} className="text-sm font-medium text-slate-700">
          Let students switch views
        </label>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <input
              id={`${id}-switch`}
              type="checkbox"
              checked={canSwitch}
              aria-describedby={`${id}-switch-help`}
              onChange={(e) => {
                setCanSwitch(e.target.checked);
                saveSwitch.saveNow(e.target.checked);
              }}
              className="size-4 accent-brand-600"
            />
            {canSwitch && <NotDefault />}
            <SavedCheck state={saveSwitch.state} error={saveSwitch.error} />
          </div>
          <p id={`${id}-switch-help`} className="text-sm text-slate-500">
            {canSwitch
              ? `Students start in ${view === "week" ? "Week by week" : "List"} and can change to ${view === "week" ? "List" : "Week by week"}.`
              : `Students only see ${view === "week" ? "Week by week" : "List"}.`}
          </p>
        </div>
      </div>
    </Card>
  );
}
