import { PageTabs, PagePicker } from "@/app/ui/page-tabs";
import { SeeAsStudent } from "@/app/ui/see-as-student";
import { PageTop, backLinkClass, PageSkeleton } from "@/app/ui/page-top";
import Link from "next/link";
import { StatusBadge } from "@/app/ui/student-class-list";
import type { ClassContent } from "@/lib/class-content";
import { ShareToGrade } from "@/app/ui/to-grade-count";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { periodsSentence } from "@/lib/class-units";
import { classGradesPath, classPath, classSettingsPath, classStudentsPath, classSyllabusPath, classUnitsPath } from "@/lib/paths";
import { formatSchoolYear, subjectLabel } from "@/lib/school-year";

/** The top of a class's pages: name, periods and students, the current unit, and the tabs. */
export async function ClassHeader({
  content,
  tab,
  aside,
}: {
  content: ClassContent;
  tab: "overview" | "units" | "students" | "grades" | "syllabus" | "settings";
  aside?: React.ReactNode;
}) {
  const { course, periods, units } = content;
  const toGrade = await getWorkToGrade();
  const byClass = toGrade && waitingBy(toGrade, "courseId");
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
    { id: "grades", label: "Grades", href: classGradesPath(course.id), toGrade: byClass?.[course.id] },
    { id: "syllabus", label: "Syllabus", href: classSyllabusPath(course.id) },
    { id: "settings", label: "Settings", href: classSettingsPath(course.id) },
  ];

  return (
    <PageTop tabs>
      {byClass && <ShareToGrade byClass={byClass} />}
      <Link href="/classes" className={`${backLinkClass} sideways:hidden`}>
        &larr; My Classes
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 sideways:min-h-11 sideways:flex-nowrap sideways:items-center sideways:pb-1">
        <div className="min-w-0 sideways:flex-1">
          <div className="flex flex-wrap items-center gap-3 sideways:flex-nowrap">
            <h1 className="page-title sideways:truncate">{course.name}</h1>
            {course.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
          </div>
          <p className="mt-1 text-sm text-slate-600 sideways:hidden">{meta.join(" · ")}</p>
          <p className="mt-0.5 text-xs text-slate-500 sideways:hidden">
            {subjectLabel(course.subject)} · {formatSchoolYear(course.schoolYear)}
          </p>
        </div>
        <PagePicker tabs={tabs} current={tab} label="Class" />
        {aside}
        {!course.archived && <SeeAsStudent off={open.length === 0 ? "Add a period first" : undefined} />}
      </div>
      <PageTabs tabs={tabs} current={tab} label="Class" />
    </PageTop>
  );
}

export function ClassSkeleton() {
  return <PageSkeleton label="Loading class" tabs />;
}
