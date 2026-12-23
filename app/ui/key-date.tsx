"use client";

import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { periodNames } from "@/lib/class-overview";

// How the Overview page shows a date (docs/class-overview-design.md). Work has
// a time, shown in the viewer's own time zone once the browser knows it; a day
// the teacher added is a plain day, the same everywhere.

type When = { at: string | null; on: string | null };

const zoneOf = (d: When, inBrowser: boolean) => (d.on || !inBrowser ? "UTC" : undefined);
const dateOf = (d: When) => new Date(d.at ?? `${d.on}T00:00:00Z`);
const format = (d: When, inBrowser: boolean, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: zoneOf(d, inBrowser) }).format(dateOf(d));
/** Before the browser knows the zone, the words hold their place unseen. */
const waiting = (d: When, inBrowser: boolean) => (!d.on && !inBrowser ? "invisible" : "");

/** The day in a small box: "Wed" over "Nov 18". Navy for a quiz or test. */
export function DateTile({ at, on, strong = false }: When & { strong?: boolean }) {
  const inBrowser = useInBrowser();
  const d = { at, on };
  return (
    <time
      dateTime={at ?? on ?? undefined}
      className={`flex w-14 shrink-0 flex-col items-center rounded-md border py-1 leading-tight tabular-nums ${strong ? "border-navy bg-navy text-white" : "border-itemline bg-white text-navy"}`}
      data-testid="date-tile"
    >
      <span className={`text-[13px] ${waiting(d, inBrowser)}`}>{format(d, inBrowser, { weekday: "short" })}</span>{" "}
      <span className={`text-sm font-bold ${waiting(d, inBrowser)}`}>{format(d, inBrowser, { month: "short", day: "numeric" })}</span>
    </time>
  );
}

/** Work with no due date, in the same place. */
export function NoDateTile() {
  return (
    <span className="flex w-14 shrink-0 flex-col items-center rounded-md border border-dashed border-box bg-white py-1 text-[13px] leading-tight text-slate-600">
      <span>No</span> <span>date</span>
    </span>
  );
}

/** "9:05 AM", or "Open until Fri, Nov 20" for a quiz that stays open past its first day. */
export function OpensText({ at, endsAt }: { at: string; endsAt: string | null }) {
  const inBrowser = useInBrowser();
  const days = (iso: string) => format({ at: iso, on: null }, inBrowser, { dateStyle: "short" });
  if (endsAt && days(endsAt) !== days(at)) {
    return (
      <>
        Open until <LocalTime value={endsAt} weekday />
      </>
    );
  }
  return <ClockTime at={at} />;
}

/** Just the time: "11:59 PM". */
export function ClockTime({ at }: { at: string }) {
  const inBrowser = useInBrowser();
  return <span className={`tabular-nums ${inBrowser ? "" : "invisible"}`}>{format({ at, on: null }, inBrowser, { hour: "numeric", minute: "2-digit" })}</span>;
}

/** "Periods 2 and 5: Wed, Nov 18 · Period 3: Thu, Nov 19". */
export function PeriodDays({ days }: { days: (When & { period: string })[] }) {
  const inBrowser = useInBrowser();
  const groups = new Map<string, string[]>();
  for (const d of [...days].sort((a, b) => dateOf(a).getTime() - dateOf(b).getTime())) {
    const label = format(d, inBrowser, { weekday: "short", month: "short", day: "numeric" });
    groups.set(label, [...(groups.get(label) ?? []), d.period]);
  }
  return (
    <span className={days.some((d) => waiting(d, inBrowser)) ? "invisible" : ""} data-testid="period-days">
      {[...groups].map(([label, periods]) => `${periodNames(periods)}: ${label}`).join(" · ")}
    </span>
  );
}
