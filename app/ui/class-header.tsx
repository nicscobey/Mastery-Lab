import Link from "next/link";
import { StatusBadge } from "@/app/ui/student-class-list";
import type { ClassContent } from "@/lib/class-content";
import { periodsSentence } from "@/lib/class-units";
import { classGradesPath, classPath, classSettingsPath, classStudentsPath, classSyllabusPath, classUnitsPath } from "@/lib/paths";
import { formatSchoolYear, subjectLabel } from "@/lib/school-year";

/** The top of a class's pages: name, periods and students, the current unit, and the tabs. */
export function ClassHeader({
  content,
  tab,
  aside,
}: {
  content: ClassContent;
  tab: "overview" | "units" | "students" | "grades" | "syllabus" | "settings";
  aside?: React.ReactNode;
}) {
  const { course, periods, units } = content;
  const open = periods.filter((p) => !p.archived);
  const students = open.reduce((n, p) => n + p.activeStudents, 0);
  const current = units.find((u) => u.id === course.currentUnitId);
  const meta = [
    periodsSentence(open.map((p) => p.label)),
    `${students} ${students === 1 ? "student" : "students"}`,
    current && `Now teaching ${current.title}`,
  ].filter(Boolean);

  const tabs = [
    { id: "overview", label: "Overview", href: classPath(course.id) },
    { id: "units", label: "Units", href: classUnitsPath(course.id) },
    { id: "students", label: "Students", href: classStudentsPath(course.id) },
    { id: "grades", label: "Grades", href: classGradesPath(course.id) },
    { id: "syllabus", label: "Syllabus", href: classSyllabusPath(course.id) },
    { id: "settings", label: "Settings", href: classSettingsPath(course.id) },
  ] as const;

  return (
    <header className="space-y-4">
      <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; My Classes
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{course.name}</h1>
            {course.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
          </div>
          <p className="mt-1 text-sm text-slate-600">{meta.join(" · ")}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {subjectLabel(course.subject)} · {formatSchoolYear(course.schoolYear)}
          </p>
        </div>
        {aside}
      </div>
      <nav aria-label="Class" className="flex gap-7 overflow-x-auto border-b border-slate-200">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === tab ? "page" : undefined}
            className={`-mb-px border-b-2 px-0.5 py-2.5 text-sm font-medium ${
              t.id === tab
                ? "border-brand-600 font-semibold text-brand-800"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function ClassSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading class">
      <div className="h-4 w-24 rounded bg-slate-200/70" />
      <div className="mt-4 h-8 w-64 rounded bg-slate-200/70" />
      <div className="mt-6 h-10 w-full rounded bg-slate-100" />
      <div className="mt-6 h-64 rounded-xl border border-slate-200 bg-white" />
    </div>
  );
}
