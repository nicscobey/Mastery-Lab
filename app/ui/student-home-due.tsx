"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { CalendarFeed } from "@/app/ui/calendar-feed";
import { EmptyLine, HomePanel, SubHead, homeLink } from "@/app/ui/home/panels";
import { HomeworkRow, OpenTestRows, WorkHead, WorkRows, type StudentWorkRow } from "@/app/ui/home/student-rows";
import { useInBrowser } from "@/app/ui/local-time";
import { SaltyFace } from "@/app/ui/salty-face";
import { HomeCalendar } from "@/app/ui/student-home-calendar";
import { calendarItems } from "@/lib/home-calendar";
import { HOME_LIMITS } from "@/lib/home-items";
import { MY_WORK } from "@/lib/paths";
import { daySummary, longDate, tomorrowHeading, workLists } from "@/lib/student-home";
import type { StudentHomeData } from "@/lib/student-home-data";

// What a student has to do, on Home (docs/home-news-design.md §5). The lists
// depend on the student's own days (today, tomorrow, this week), so they're
// drawn in the browser, in its time zone.

/** The browser's clock when Home was drawn (a reload brings it up to date). */
const useDrawnAt = () => useState(() => new Date())[0];

/** "Tuesday, November 17 · 1 quiz open, 2 due tomorrow". */
export function StudentDayLine({ data }: { data: StudentHomeData }) {
  return useInBrowser() ? <DayLine data={data} /> : <span className="invisible">Tuesday, November 17</span>;
}
function DayLine({ data }: { data: StudentHomeData }) {
  const now = useDrawnAt();
  return (
    <span data-testid="home-summary">
      {longDate(now)} · {daySummary(workLists(data.homework, data.tests, now), now)}
    </span>
  );
}

/** Salty, on a day with nothing to do. */
export function QuietDay({ data, canPractice }: { data: StudentHomeData; canPractice: boolean }) {
  return useInBrowser() ? <Quiet data={data} canPractice={canPractice} /> : null;
}
function Quiet({ data, canPractice }: { data: StudentHomeData; canPractice: boolean }) {
  const now = useDrawnAt();
  const lists = workLists(data.homework, data.tests, now);
  if (lists.left > 0 || lists.open.length > 0 || data.classes.length === 0) return null;
  const line = canPractice ? "Nothing is due. Want to get ahead?" : "Nothing is due right now.";
  return (
    <div className="mb-4 flex items-center gap-4" data-testid="quiet-day">
      <SaltyFace mood="happy" line={line} className="w-24" testId="home-salty" />
      <p className="rounded-2xl rounded-l-md border border-itemline bg-white px-4 py-3 text-base leading-snug text-slate-800">{line}</p>
    </div>
  );
}

const VIEW_KEY = "stemwise.home.view";

/** "Open now" and "My work". */
export function StudentHomeDue({ data }: { data: StudentHomeData }) {
  if (!useInBrowser()) return <div aria-busy="true" data-drawing="" className="order-2 h-64 panel" />;
  return <Due data={data} />;
}

function Due({ data }: { data: StudentHomeData }) {
  const now = useDrawnAt();
  // List (the default) or Calendar, remembered on this device.
  const [view, setViewState] = useState<"list" | "calendar">(() => {
    try {
      return window.localStorage.getItem(VIEW_KEY) === "calendar" ? "calendar" : "list";
    } catch {
      return "list";
    }
  });
  const setView = (v: "list" | "calendar") => {
    setViewState(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private browsing: not remembered.
    }
  };
  const openFeed = useRef<(() => void) | null>(null);
  const lists = workLists(data.homework, data.tests, now);
  const nothing = lists.left === 0;

  return (
    <>
      {lists.open.length > 0 && (
        <HomePanel title="Open now" order={1} testId="home-tests">
          <OpenTestRows tests={lists.open} now={now} />
        </HomePanel>
      )}
      <HomePanel
        title="My work"
        order={2}
        testId="homework"
        tour="my-assignments"
        action={
          <div role="group" aria-label="Show my work as" className="segments">
            {(["list", "calendar"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className="segment" data-testid={`my-work-${v}`}>
                {v === "list" ? "List" : "Calendar"}
              </button>
            ))}
          </div>
        }
      >
        {view === "calendar" ? (
          <HomeCalendar items={calendarItems(data.homework, data.tests, now)} classes={data.classes} now={now} onAddToCalendar={() => openFeed.current?.()} />
        ) : nothing ? (
          <EmptyLine>{data.homework.length + data.tests.length === 0 ? "Nothing yet. Work from your teachers shows here." : "Nothing due right now."}</EmptyLine>
        ) : (
          <div className="divide-y divide-itemline">
            {lists.pastDue.length > 0 && (
              <Group title="Past due" more={lists.pastDue.length - HOME_LIMITS.pastDue} first>
                <ul className="divide-y divide-slate-200 text-sm" data-testid="past-due">
                  {lists.pastDue.slice(0, HOME_LIMITS.pastDue).map((h) => (
                    <HomeworkRow key={`${h.kind}:${h.id}`} h={h} now={now} past />
                  ))}
                </ul>
              </Group>
            )}
            <Day title="Today" rows={lists.today} most={HOME_LIMITS.today} now={now} testId="due-today" first={lists.pastDue.length === 0} />
            <Day title={tomorrowHeading(lists.tomorrowDate, now)} rows={lists.tomorrow} most={HOME_LIMITS.today} now={now} testId="due-tomorrow" first={lists.pastDue.length + lists.today.length === 0} />
            <Day title="Coming up" rows={lists.comingUp} most={HOME_LIMITS.workAhead} now={now} testId="coming-up" first={lists.pastDue.length + lists.today.length + lists.tomorrow.length === 0} />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-itemline px-4 py-2.5 text-sm">
          <Link href={MY_WORK} className={homeLink} data-testid="all-my-work">
            See all my work{lists.left > 0 && ` (${lists.left})`}
          </Link>
          <CalendarFeed feed={data.feed} openRef={openFeed} />
        </div>
      </HomePanel>
    </>
  );
}

function Day({ title, rows, most, now, testId, first }: { first: boolean; title: string; rows: StudentWorkRow[]; most: number; now: Date; testId: string }) {
  if (rows.length === 0) return null;
  return (
    <Group title={title} more={rows.length - most} first={first}>
      <WorkRows rows={rows.slice(0, most)} now={now} testId={testId} />
    </Group>
  );
}

function Group({ title, more, first, children }: { /** The first one names the column. */ first: boolean; title: string; more: number; children: React.ReactNode }) {
  const name = (
    <>
      {title}
      {more > 0 && <span className="font-normal"> · {more} more in all my work</span>}
    </>
  );
  return (
    <div>
      <SubHead>{first ? <WorkHead>{name}</WorkHead> : name}</SubHead>
      {children}
    </div>
  );
}
