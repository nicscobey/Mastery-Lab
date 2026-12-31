"use client";

import { useState } from "react";
import { EmptyLine, HomePanel } from "@/app/ui/home/panels";
import { HomeworkRow, OpenTestRows, WorkHead, WorkRows, type StudentWorkRow } from "@/app/ui/home/student-rows";
import { useInBrowser } from "@/app/ui/local-time";
import { tomorrowHeading, workLists } from "@/lib/student-home";
import type { HomeItem, StudentHomeData } from "@/lib/student-home-data";

/** Home's lists, whole. Drawn in the browser: they go by the student's own days. */
export function AllMyWork({ data }: { data: StudentHomeData }) {
  return useInBrowser() ? <Lists data={data} /> : <div aria-busy="true" className="panel h-64" />;
}

function Lists({ data }: { data: StudentHomeData }) {
  const [now] = useState(() => new Date());
  const l = workLists(data.homework, data.tests, now);
  const head = (
    <p className="border-b border-slate-200 px-4 py-1.5 text-xs font-semibold text-slate-600">
      <WorkHead />
    </p>
  );
  const day = (title: string, rows: StudentWorkRow[], testId: string) =>
    rows.length > 0 && (
      <HomePanel title={title} note={`(${rows.length})`}>
        {head}
        <WorkRows rows={rows} now={now} testId={testId} />
      </HomePanel>
    );
  const list = (title: string, items: HomeItem[], testId: string, kind: "past" | "done", say?: string) =>
    items.length > 0 && (
      <HomePanel title={title} note={`(${items.length})`}>
        {head}
        {say && <p className="border-b border-slate-200 px-4 py-2 text-sm text-slate-600">{say}</p>}
        <ul className="divide-y divide-slate-200 text-sm" data-testid={testId}>
          {items.map((h) => (
            <HomeworkRow key={`${h.kind}:${h.id}`} h={h} now={now} past={kind === "past"} done={kind === "done"} />
          ))}
        </ul>
      </HomePanel>
    );
  return (
    <>
      {l.left === 0 && l.open.length === 0 && (
        <div className="panel">
          <EmptyLine>Nothing due right now.</EmptyLine>
        </div>
      )}
      {l.open.length > 0 && (
        <HomePanel title="Open now">
          <OpenTestRows tests={l.open} now={now} />
        </HomePanel>
      )}
      {list("Past due", l.pastDue, "past-due", "past")}
      {day("Today", l.today, "due-today")}
      {day(tomorrowHeading(l.tomorrowDate, now), l.tomorrow, "due-tomorrow")}
      {day("Coming up", l.comingUp, "coming-up")}
      {list("Dismissed", l.hiddenPastDue, "hidden-past-due", "past", "Off Home. Your teacher sees these as usual.")}
      {list("Done this week", l.doneThisWeek, "done-this-week", "done")}
    </>
  );
}
