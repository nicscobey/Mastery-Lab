"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { ChoiceList } from "@/app/ui/choice-list";
import { askConfirm } from "@/app/ui/confirm";
import { useInBrowser } from "@/app/ui/local-time";
import { dateLabel } from "@/lib/school-calendar";
import { stopSchoolCalendar, takeForSchool } from "@/lib/school-calendar-actions";
import type { TeachersCalendar } from "@/lib/school-calendar-data";
import { count } from "@/lib/schools";

const says = (c: TeachersCalendar) =>
  [
    c.source === "google" ? "From a school calendar online" : `Marked by hand${c.lastDay ? `, up to ${dateLabel(c.lastDay)}` : ""}`,
    c.withTimes === c.kinds ? `${count(c.kinds, "kind")} of day, all with bell times` : `${count(c.kinds, "kind")} of day, bell times for ${c.withTimes}`,
  ].join(" · ");

/** The first time: start from one a teacher already made, or a new one. */
export function SchoolCalendarFirst({ made, children }: { made: TeachersCalendar[]; children: React.ReactNode }) {
  const ready = useInBrowser();
  const [picked, setPicked] = useState(made[0].id);
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (fresh) return children;
  const teacher = made.find((c) => c.id === picked)!.teacher;
  return (
    <div className="max-w-3xl" data-testid="calendar-first">
      <Card title="Set up the school’s calendar">
        <div className="space-y-3 px-4 py-4 text-sm">
          <p>
            {made.length === 1 ? "A teacher already set one up. You can use it" : `${made.length} teachers already set one up. Pick one to use`} for everyone, and change it after. Every teacher’s classes will follow it, and days a teacher marked for their own classes stay.
          </p>
          <ChoiceList label="Teachers’ calendars" hideLabel value={picked} onChange={setPicked} disabled={!ready || busy} choices={made.map((c) => ({ value: c.id, label: `${c.teacher}’s`, says: says(c) }))} />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-main"
              disabled={!ready || busy}
              aria-busy={busy}
              onClick={() =>
                start(async () => {
                  const r = await takeForSchool(picked);
                  setError(r.error ?? null);
                })
              }
            >
              {busy ? "Copying…" : `Use ${teacher}’s for the school`}
            </button>
            <button type="button" className="btn btn-plain" disabled={!ready || busy} onClick={() => setFresh(true)}>
              Start a new one
            </button>
          </div>
          {error && (
            <p role="alert" className="font-semibold text-red-800">
              {error}
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}

/** Who uses the school's calendar, and how to stop having one. */
export function SchoolCalendarTeachers({ calendarId, teachers, keeper, moves }: { calendarId: string; teachers: number; keeper: string | null; moves: number }) {
  const ready = useInBrowser();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="panel flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm" data-testid="calendar-use">
      <div className="min-w-0 flex-1 basis-80">
        <p>
          <strong>{teachers === 1 ? "1 teacher uses" : `${teachers.toLocaleString("en-US")} teachers use`} this calendar.</strong> Each one can still mark a day for their own classes, such as a field trip.
          {keeper && ` ${keeper} changed it last.`}
        </p>
        {moves > 0 && <p className="mt-1 text-slate-700">{count(moves, "due time")} would move. Each teacher decides for their own classes.</p>}
        {error && (
          <p role="alert" className="mt-1 font-semibold text-red-800">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        className="btn btn-small btn-plain"
        disabled={!ready || busy}
        aria-busy={busy}
        onClick={async () => {
          if (!(await askConfirm({ message: "Stop having one calendar for the school? Every teacher keeps a copy as it is now, and looks after it themselves.", action: "Stop" }))) return;
          start(async () => setError((await stopSchoolCalendar(calendarId)).error ?? null));
        }}
      >
        Stop having one calendar
      </button>
    </div>
  );
}
