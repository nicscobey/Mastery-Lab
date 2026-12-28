"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyLine, RowList } from "@/app/ui/home/panels";
import { DateTile } from "@/app/ui/key-date";
import { LocalTime } from "@/app/ui/local-time";
import { classPath, familyClassPath } from "@/lib/paths";
import { className, conductReports, conductWhere, dateEntries, didText, missedTitle, OUTSIDE, spanName, type KindFilter, type MissedDay, type RecordClass, type StudentRecord } from "@/lib/student-record";

// Every date behind the totals on Home (docs/attendance-conduct-design.md).

type Props = { record: StudentRecord; /** Null: their own page. */ student: { id: string; name: string } | null; /** Already picked: opened from that class's row. */ start: string | null };

const KINDS: [KindFilter, string][] = [["all", "All"], ["absent", "Absent"], ["tardy", "Tardy"], ["left", "Left"]];

function ClassSelect({ classes, value, set, outside = false }: { classes: RecordClass[]; value: string; set: (v: string) => void; outside?: boolean }) {
  return (
    <select aria-label="Class" className="box-input w-full px-3 sm:w-56" value={value} onChange={(e) => set(e.target.value)}>
      <option value="">All classes</option>
      {classes.map((c) => (
        <option key={c.classId} value={c.classId}>
          {className(classes, c)}
        </option>
      ))}
      {outside && <option value={OUTSIDE}>Outside class</option>}
    </select>
  );
}

const known = (r: StudentRecord, start: string | null, outside = false) => (start && (r.classes.some((c) => c.classId === start) || (outside && start === OUTSIDE)) ? start : "");

export function AttendanceDates({ record: r, student, start, missed }: Props & { missed: MissedDay[] }) {
  const [kind, setKind] = useState<KindFilter>("all");
  const [cls, setCls] = useState(known(r, start));
  const entries = dateEntries(r, kind, cls || null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Show" className="segments">
          {KINDS.map(([k, name]) => (
            <button key={k} type="button" className="segment" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {name}
            </button>
          ))}
        </div>
        <ClassSelect classes={r.classes} value={cls} set={setCls} />
      </div>
      <section className="panel overflow-hidden" aria-label="Dates">
        {entries.length === 0 ? (
          <EmptyLine>Nothing here {spanName(r).toLowerCase()}.</EmptyLine>
        ) : (
          <RowList testId="attendance-dates">
            {entries.map((e) => (
              <li key={e.key} className="flex items-start gap-4 px-4 py-3" data-testid="attendance-date">
                <DateTile at={null} on={e.on} />
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{e.title}</p>
                  <p className="text-slate-600">{e.where}</p>
                  {e.say && <p className={e.bad ? "font-semibold text-red-800" : "text-slate-900"}>{e.say}</p>}
                  {e.kind === "absent" && <Missed days={e.classIds.flatMap((id) => missed.find((d) => d.on === e.on && d.classId === id) ?? [])} classes={r.classes} student={student} />}
                </div>
              </li>
            ))}
          </RowList>
        )}
      </section>
    </>
  );
}

/** What the classes did that day, from what their teachers dated or assigned here. */
function Missed({ days, classes, student }: { days: MissedDay[]; classes: RecordClass[]; student: Props["student"] }) {
  if (days.length === 0) return null;
  return (
    <div className="mt-1.5 rounded-lg border border-itemline bg-slate-50 px-3 py-2" data-testid="missed">
      <p className="font-semibold">{missedTitle(student?.name ?? null)}</p>
      {days.map((d) => {
        const c = classes.find((x) => x.classId === d.classId)!;
        const did = didText(d);
        return (
          <p key={d.classId} className="mt-0.5 wrap-anywhere">
            <Link href={student ? familyClassPath(student.id, c.courseId) : classPath(c.courseId)} className="font-semibold text-navy underline underline-offset-2">
              {className(classes, c)}
            </Link>
            : {did}
            {d.work.length > 0 && (
              <>
                {did && " "}Assigned:{" "}
                {d.work.map((w, i) => (
                  <span key={w.id}>
                    {i > 0 && "; "}
                    {w.title}
                    {w.dueAt && (
                      <>
                        , due <LocalTime value={w.dueAt} monthDay />
                      </>
                    )}
                  </span>
                ))}
                .
              </>
            )}
          </p>
        );
      })}
    </div>
  );
}

export function ConductDates({ record: r, start }: Omit<Props, "student">) {
  const [cls, setCls] = useState(known(r, start, true));
  const reports = conductReports(r, cls || null);
  return (
    <>
      <ClassSelect classes={r.classes} value={cls} set={setCls} outside />
      <section className="panel overflow-hidden" aria-label="Reports">
        {reports.length === 0 ? (
          <EmptyLine>Nothing here {spanName(r).toLowerCase()}.</EmptyLine>
        ) : (
          <RowList testId="conduct-dates">
            {reports.map((c) => (
              <li key={c.id} className="flex items-start gap-4 px-4 py-3" data-testid="conduct-date">
                <DateTile at={null} on={c.on} />
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-semibold text-slate-900">{c.title}</p>
                  <p className="text-slate-600">{conductWhere(r, c)}</p>
                  {c.description && <p className="whitespace-pre-line text-slate-900">{c.description}</p>}
                  {c.consequence && <p className="text-slate-900">Consequence: {c.consequence}</p>}
                </div>
              </li>
            ))}
          </RowList>
        )}
      </section>
    </>
  );
}
