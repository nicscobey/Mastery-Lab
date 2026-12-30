"use client";

import Link from "next/link";
import { EmptyLine, HomePanel, NavyTag, RowList, homeLink } from "@/app/ui/home/panels";
import { longDay } from "@/app/ui/home/times";
import { useNow } from "@/app/ui/use-now";
import { clockRange, stillOpen, todayText, todaysPeriods, worksToday, type DatedWork, type DayPeriod } from "@/lib/home-items";
import { STILL_OPEN, classPath } from "@/lib/paths";

/** "Tuesday, November 17 · 5 classes today". */
export function DayLine({ periods }: { periods: DayPeriod[] }) {
  const now = useNow();
  if (!now) return <span className="invisible">Tuesday, November 17</span>;
  const n = todaysPeriods(periods, now).length;
  return (
    <>
      {longDay(now)}
      {periods.length > 0 && ` · ${n === 0 ? "no classes" : n === 1 ? "1 class" : `${n} classes`} today`}
    </>
  );
}

const MOST = 3;

/** Each period that meets today, in order, with its own work for today. */
export function TodayPanel({ periods, work, order }: { periods: DayPeriod[]; work: DatedWork[]; order?: number }) {
  const now = useNow();
  const shown = now ? todaysPeriods(periods, now) : periods.filter((p) => !p.hasTimes || p.meets);
  const times = shown.some((p) => p.startsAt);
  const someWithout = periods.some((p) => !p.hasTimes);
  const t = now?.getTime() ?? 0;
  const open = now ? stillOpen(work, now).length : 0;
  return (
    <HomePanel title="Today" order={order} testId="home-today">
      {shown.length === 0 ? (
        <EmptyLine>No classes today.</EmptyLine>
      ) : (
        <RowList drawing={!now}>
          {shown.map((p) => {
            const on = Boolean(now && p.startsAt && p.endsAt && Date.parse(p.startsAt) <= t && t < Date.parse(p.endsAt));
            const items = now ? worksToday(work, p.periodId, now) : [];
            return (
              <li
                key={p.periodId}
                className={`grid gap-x-4 gap-y-0.5 px-4 py-2.5 ${times ? "grid-cols-[5.5rem_minmax(0,1fr)] sm:grid-cols-[6.5rem_12rem_minmax(0,1fr)]" : "grid-cols-[9rem_minmax(0,1fr)] sm:grid-cols-[12rem_minmax(0,1fr)]"} ${on ? "shadow-[inset_4px_0_0_var(--color-greenline)]" : ""}`}
                data-testid="today-period"
              >
                {times && (
                  <span className="tabular-nums text-slate-700">
                    {p.startsAt && p.endsAt ? <span className={now ? "" : "invisible"}>{clockRange(p.startsAt, p.endsAt)}</span> : <span className="text-slate-600">No time</span>}
                  </span>
                )}
                <span className="min-w-0">
                  <Link href={`${classPath(p.courseId)}?period=${p.periodId}`} className="font-semibold text-navy underline underline-offset-2">
                    {p.period}
                  </Link>{" "}
                  {on && <NavyTag>Now</NavyTag>}
                  <span className="block text-slate-600">{p.course}</span>
                </span>
                <span className={`text-slate-900 ${times ? "max-sm:col-start-2" : ""}`}>
                  {!now ? (
                    <span className="invisible">Nothing due</span>
                  ) : items.length === 0 ? (
                    <span className="text-slate-600">Nothing due</span>
                  ) : (
                    <>
                      {items.slice(0, MOST).map((w) => {
                        const { text, more } = todayText(w, p, now);
                        return (
                          <span key={w.assignmentId} className="block">
                            {text}
                            {more && <span className="block text-slate-600">{more}</span>}
                          </span>
                        );
                      })}
                      {items.length > MOST && <span className="block text-slate-600">and {items.length - MOST} more</span>}
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </RowList>
      )}
      {open > 0 && (
        <p className="border-t border-itemline px-4 py-2.5 text-sm text-slate-700" data-testid="still-open-line">
          {open === 1 ? "1 quiz or test from earlier days is" : `${open} quizzes and tests from earlier days are`} still open.{" "}
          <Link href={STILL_OPEN} className={homeLink}>
            {open === 1 ? "See it" : "See them"}
          </Link>
        </p>
      )}
      {someWithout && (
        <p className="border-t border-itemline px-4 py-2.5 text-sm text-slate-700">
          <Link href="/profile/school-calendar" className={homeLink}>
            Add your bell times
          </Link>{" "}
          to see each period&rsquo;s time here.
        </p>
      )}
    </HomePanel>
  );
}
