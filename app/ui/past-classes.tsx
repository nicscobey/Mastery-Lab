import Link from "next/link";
import { SubHead } from "@/app/ui/home/panels";
import type { GradeLine } from "@/lib/student-class-grade";
import { formatSchoolYear } from "@/lib/school-year";
import { savedText } from "@/lib/semester-close";
import { termName } from "@/lib/semesters";

// Classes from the years before, for a student and whoever observes them
// (docs/school-years-design.md §5): grouped by year, each semester's grade beside.

export type PastClass = { id: string; courseId: string; name: string; teacher: string | null; period: string | null; schoolYear: string; href: string; note?: string };

/** "Semester 1: 88.1% B+" */
export function GradeLines({ lines }: { lines: GradeLine[] }) {
  return (
    <div className="shrink-0 text-sm tabular-nums" data-testid="grade-lines">
      {lines.map((l) => (
        <p key={l.term ?? "all"}>
          {l.term ? `${termName(l.term)}: ` : ""}
          <b>{l.waiting ? "Not shared yet" : savedText(l)}</b>
        </p>
      ))}
    </div>
  );
}

export function PastClasses({ title, note, classes, grades, className = "" }: { className?: string; title: string; note: string; classes: PastClass[]; grades: Map<string, { lines: GradeLine[] }> }) {
  if (classes.length === 0) return null;
  const years = [...new Set(classes.map((c) => c.schoolYear))].sort().reverse();
  return (
    <section className={`panel overflow-hidden ${className}`} aria-label={title} data-testid="past-classes">
      <h2 className="bar px-4 py-2 text-lg font-bold">{title}</h2>
      <p className="border-b border-itemline px-4 py-2.5 text-sm">{note}</p>
      {years.map((y) => (
        <div key={y} className="border-b border-itemline last:border-b-0">
          <SubHead>{formatSchoolYear(y)}</SubHead>
          <ul className="divide-y divide-slate-200">
            {classes
              .filter((c) => c.schoolYear === y)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((c) => (
                <li key={c.id} className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2.5 hover:bg-slate-50" data-testid="past-class">
                  <div className="min-w-0">
                    <Link href={c.href} className="font-semibold text-navy underline underline-offset-2 after:absolute after:inset-0 after:content-['']">
                      {c.name}
                    </Link>
                    <p className="text-sm text-slate-600">{[c.teacher, c.period, c.note].filter(Boolean).join(" · ")}</p>
                  </div>
                  {!c.note && grades.has(c.courseId) && <GradeLines lines={grades.get(c.courseId)!.lines} />}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
