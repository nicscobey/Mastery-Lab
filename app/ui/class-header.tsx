import { PageTabs, PagePicker } from "@/app/ui/page-tabs";
import { SeeAsStudent } from "@/app/ui/see-as-student";
import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import { StatusBadge } from "@/app/ui/student-class-list";
import { FindBox } from "@/app/ui/find-box";
import { Message } from "@/app/ui/message";
import { getClassAccess } from "@/lib/class-access";
import { periodsPhrase } from "@/lib/class-staff";
import { ClosedClassHeader } from "@/app/ui/closed-class-header";
import type { ClassFrame } from "@/lib/class-content";
import { ShareToGrade } from "@/app/ui/to-grade-count";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { periodsSentence } from "@/lib/class-units";
import { classGradesPath, classMaterialsPath, classOverviewPath, classPath, classSettingsPath, classStudentsPath, classSyllabusPath, classUnitsPath } from "@/lib/paths";
import { formatSchoolYear, subjectLabel } from "@/lib/school-year";

/** The top of a class's pages: name, periods and students, the current unit, and the tabs. */
export async function ClassHeader({
  content,
  tab,
  aside,
  action,
}: {
  content: ClassFrame;
  tab: "dashboard" | "overview" | "units" | "materials" | "students" | "grades" | "syllabus" | "settings";
  aside?: React.ReactNode;
  /** A button beside "See as a student". Not on a phone held sideways: the bar there is one slim row, and the class's name needs it. */
  action?: React.ReactNode;
}) {
  if (content.course.closedAt) return <ClosedClassHeader content={content} tab={tab} aside={aside} />;
  const { course, periods, units } = content;
  const [toGrade, access] = await Promise.all([getWorkToGrade(), getClassAccess(course.id)]);
  const byClass = toGrade && waitingBy(toGrade, "courseId");
  const open = periods.filter((p) => !p.archived);
  const students = open.reduce((n, p) => n + p.activeStudents, 0);
  const current = units.find((u) => u.id === course.currentUnitId);
  const meta = [
    periodsSentence(open.map((p) => p.label)),
    `${students} ${students === 1 ? "student" : "students"}`,
    current && `Now teaching ${current.title}`,
  ].filter(Boolean);

  // A helper sees students and grades; the other tabs are for making and changing the class.
  const helper = access?.role === "helper";
  const tabs = [
    { id: "dashboard", label: "Dashboard", href: classPath(course.id) },
    { id: "overview", label: "Overview", href: classOverviewPath(course.id) },
    { id: "units", label: "Units", href: classUnitsPath(course.id) },
    { id: "materials", label: "Materials", href: classMaterialsPath(course.id) },
    { id: "students", label: "Students", href: classStudentsPath(course.id) },
    { id: "grades", label: "Grades", href: classGradesPath(course.id), toGrade: byClass?.[course.id] },
    { id: "syllabus", label: "Syllabus", href: classSyllabusPath(course.id) },
    { id: "settings", label: "Settings", href: classSettingsPath(course.id) },
  ].filter((t) => !helper || ["dashboard", "units", "students", "grades"].includes(t.id));

  return (
    <>
    <PageTop tabs>
      {byClass && <ShareToGrade byClass={byClass} />}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 sideways:min-h-11 sideways:flex-nowrap sideways:items-center sideways:pb-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 lg:flex-1 sideways:flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-3 sideways:flex-nowrap">
            <h1 className="page-title sideways:truncate">{course.name}</h1>
            {course.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
          </div>
          <p className="text-sm text-slate-600 sideways:hidden">{meta.join(" · ")}</p>
          <p className="text-xs text-slate-500 sideways:hidden">
            {subjectLabel(course.subject)} · {formatSchoolYear(course.schoolYear)}
          </p>
        </div>
        {/* Its own line on a phone. Sideways there's no room in the slim bar: it's on the line under it. */}
        <FindBox courseId={course.id} helper={helper} className="order-last w-full sm:order-none sm:w-80 sm:flex-initial xl:w-96 sideways:hidden" />
        <PagePicker tabs={tabs} current={tab} label="Class" />
        {aside}
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          {action && <div className="sideways:hidden">{action}</div>}
          {!course.archived && <SeeAsStudent off={open.length === 0 ? "Add a period first" : undefined} />}
        </div>
      </div>
      <PageTabs tabs={tabs} current={tab} label="Class" />
      <FindBox courseId={course.id} helper={helper} className="hidden pb-2 sideways:block" />
    </PageTop>
      {helper && (
        <Message kind="info" testId="helper-note">
          <p>
            <span className="font-semibold">You&rsquo;re a helper in {periodsPhrase(access.allPeriods, open.map((p) => p.label))}.</span> You can see students&rsquo; work and grade it. {access.main} makes the
            work, sets the dates and shows scores to students.
          </p>
        </Message>
      )}
    </>
  );
}

export function ClassSkeleton() {
  return <PageSkeleton label="Loading class" tabs />;
}
