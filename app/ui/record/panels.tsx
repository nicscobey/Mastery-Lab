"use client";

import Link from "next/link";
import { useState } from "react";
import { HomePanel, SeeAll } from "@/app/ui/home/panels";
import { RecordFrom } from "@/app/ui/record/record-note";
import { firstNameOf } from "@/lib/class-overview";
import { recordPath } from "@/lib/paths";
import { attendanceTotals, classCounts, conductCounts, conductTotal, inSpan, spanName, throughText, type Span, type StudentRecord, type Total } from "@/lib/student-record";

// Attendance and conduct on Home: two boxes, each with its own totals and its
// own switch (docs/attendance-conduct-design.md). The same for an observer and
// for the student. A tutor has no Conduct box, and no reasons or places in
// what this gets.

type Props = { record: StudentRecord; /** Null: it's their own Home. */ student: { id: string; name: string } | null; order?: number };

function SpanSwitch({ label, span, set, all }: { label: string; span: Span; set: (s: Span) => void; all: string }) {
  return (
    <div role="group" aria-label={label} className="segments">
      {(["week", "all"] as const).map((s) => (
        <button key={s} type="button" className="segment" aria-pressed={span === s} onClick={() => set(s)}>
          {s === "week" ? "This week" : all}
        </button>
      ))}
    </div>
  );
}

function Tile({ name, t }: { name: string; t: Total }) {
  return (
    <li className="border-r border-itemline px-3 py-3 text-sm last:border-r-0 sm:px-4">
      <p className="font-semibold text-slate-900">{name}</p>
      <BigNumber t={t} />
    </li>
  );
}

function BigNumber({ t }: { t: Total }) {
  return (
    <>
      <p className="mt-0.5">
        <strong className="text-2xl font-bold tabular-nums text-slate-900">{t.n}</strong> <span className="text-slate-900">{t.unit}</span>
      </p>
      {t.say && <p className="mt-0.5 text-slate-600">{t.say}</p>}
      {t.bad && <p className="font-semibold text-red-800">{t.bad}</p>}
    </>
  );
}

const headCell = "border-b border-itemline bg-weekgray py-2 text-[13px] font-bold text-navy sm:text-sm";
const nameHead = `${headCell} pr-1.5 pl-4 text-left`;
const nameCell = "py-2.5 pr-1.5 pl-4 text-left font-semibold wrap-anywhere";
const nameLink = "text-navy underline underline-offset-2";
const table = "w-full table-fixed border-separate border-spacing-0 text-sm [&>tbody>tr:nth-child(even)]:bg-slate-50";
const side = (last: boolean) => (last ? "pr-4 pl-1" : "px-1.5 sm:px-3");

function InEachClass() {
  return <h3 className="px-4 pt-3 pb-1.5 text-sm font-bold text-navy">In each class</h3>;
}

export function AttendancePanel({ record: r, student, order }: Props) {
  const [span, setSpan] = useState<Span>("all");
  const entries = inSpan(r.attendance, r, span);
  const t = attendanceTotals(entries);
  return (
    <HomePanel title="Attendance" order={order} testId="attendance" action={<SpanSwitch label="Show attendance for" span={span} set={setSpan} all={spanName(r)} />}>
      <ul className="grid grid-cols-3 border-b border-itemline" aria-label="Totals">
        <Tile name="Absent" t={t.absent} />
        <Tile name="Tardy" t={t.tardy} />
        <Tile name="Left class" t={t.left} />
      </ul>
      {r.classes.length > 0 && (
        <>
          <InEachClass />
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={nameHead}>
                  Class
                </th>
                {["Absent", "Tardy", "Left"].map((name, i) => (
                  <th key={name} scope="col" className={`${headCell} ${["w-[20%]", "w-[18%]", "w-[19%]"][i]} ${side(i === 2)} text-right`}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {classCounts(r.classes, entries).map((c) => (
                <tr key={c.classId}>
                  <th scope="row" className={nameCell}>
                    <Link href={recordPath(student?.id ?? null, "attendance", c.classId)} className={nameLink}>
                      {c.name}
                    </Link>
                  </th>
                  {[c.absent, c.tardy, c.left].map((n, i) => (
                    <td key={i} className={`${side(i === 2)} py-2.5 text-right tabular-nums ${n > 0 ? "font-semibold text-slate-900" : "text-slate-600"}`}>
                      {n}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <SeeAll href={recordPath(student?.id ?? null, "attendance")}>See every date</SeeAll>
      <div className="border-t border-itemline px-4 py-2.5 text-sm">
        <p className="font-semibold text-slate-900">Attendance through {throughText(r.through)}</p>
        <p className="text-slate-600">
          Today’s shows tomorrow, once the school has checked it. <RecordFrom r={r} />
        </p>
      </div>
    </HomePanel>
  );
}

export function ConductPanel({ record: r, student, order }: Props) {
  const [span, setSpan] = useState<Span>("all");
  if (!r.conduct) return null;
  const reports = inSpan(r.conduct, r, span);
  const rows = conductCounts(r.classes, reports);
  const quiet = r.classes.length - rows.filter((c) => c.id !== "outside").length;
  return (
    <HomePanel title="Conduct" order={order} testId="conduct" action={<SpanSwitch label="Show conduct for" span={span} set={setSpan} all={spanName(r)} />}>
      <div className="px-4 py-3 text-sm">
        <BigNumber t={conductTotal(reports)} />
      </div>
      {rows.length > 0 && (
        <div className="border-t border-itemline">
          <InEachClass />
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={nameHead}>
                  Class
                </th>
                <th scope="col" className={`${headCell} w-[30%] pr-4 pl-1 text-right`}>
                  Reports
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className={nameCell}>
                    <Link href={recordPath(student?.id ?? null, "conduct", c.id)} className={nameLink}>
                      {c.name}
                    </Link>
                  </th>
                  <td className="py-2.5 pr-4 pl-1 text-right font-semibold tabular-nums text-slate-900">{c.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {quiet > 0 && <p className="px-4 pt-1.5 pb-2.5 text-sm text-slate-600">None in {student ? `${firstNameOf(student.name)}’s` : "your"} other classes.</p>}
        </div>
      )}
      {r.conduct.length > 0 && <SeeAll href={recordPath(student?.id ?? null, "conduct")}>See every report</SeeAll>}
      <p className="border-t border-itemline px-4 py-2.5 text-sm text-slate-600">
        A report shows here once home has been contacted. <RecordFrom r={r} />
      </p>
    </HomePanel>
  );
}
