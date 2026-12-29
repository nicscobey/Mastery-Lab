import { CopyIntoButton } from "@/app/ui/copy-into";
import { LockIcon } from "@/app/ui/closed-class";
import { LocalTime } from "@/app/ui/local-time";
import { FindBox } from "@/app/ui/find-box";
import { PageTop } from "@/app/ui/page-top";
import { SchoolYearMenu } from "@/app/ui/school-year-menu";
import { WayBack } from "@/app/ui/way";
import { requireTeacher } from "@/lib/auth";
import { getClassYears, getIntoClasses } from "@/lib/class-copy-data";
import type { ClassFrame } from "@/lib/class-content";
import { getClassAccess } from "@/lib/class-access";
import { getSharedClasses } from "@/lib/class-staff-data";
import { asTeacherCourse } from "@/lib/my-classes";
import { getTeacherCourses } from "@/lib/classes";
import { periodsSentence } from "@/lib/class-units";
import { formatSchoolYear } from "@/lib/school-year";

/** The top of a closed class's own pages: the page's name, the same class in other years, and what "closed" is. */
export async function ClosedClassHeader({ content, title, aside }: { content: ClassFrame; title: string; aside?: React.ReactNode }) {
  const { course, periods } = content;
  const user = await requireTeacher();
  const [own, shared, years, { into, admins }, access] = await Promise.all([getTeacherCourses(user.id), getSharedClasses(), getClassYears(), getIntoClasses(user.id), getClassAccess(course.id)]);
  const courses = [...own, ...shared.map(asTeacherCourse)];
  const students = periods.reduce((n, p) => n + p.activeStudents, 0);
  const same = courses
    .filter((c) => c.id === course.id || (!(c.archived && !c.closedAt) && c.name.trim().toLowerCase() === course.name.trim().toLowerCase()))
    .sort((a, b) => b.schoolYear.localeCompare(a.schoolYear));
  const lastYear = Number(course.schoolYear.slice(0, 4)) === Number(years.current.slice(0, 4)) - 1;
  return (
    <div>
      <PageTop>
        <WayBack />
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 sideways:min-h-11 sideways:flex-nowrap sideways:pb-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 sideways:flex-1">
            <h1 className="page-title sideways:truncate">{title}</h1>
            <p className="text-sm text-slate-600 sideways:hidden">
              <span className="hidden print:inline">{course.name} · </span>
              {[periodsSentence(periods.map((p) => p.label)), `${students} ${students === 1 ? "student" : "students"}`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <FindBox courseId={course.id} helper={access?.canEdit === false} className="order-last w-full sm:order-none sm:w-80 sm:flex-initial sideways:hidden" />
          {aside}
          <SchoolYearMenu current={course.id} classes={same.map((c) => ({ id: c.id, label: `${formatSchoolYear(c.schoolYear)}${c.closedAt ? " (closed)" : c.schoolYear === years.current ? " (this year)" : ""}` }))} />
        </div>
        <FindBox courseId={course.id} helper={access?.canEdit === false} className="hidden pb-2 sideways:block" />
      </PageTop>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-slate-400 bg-weekgray px-4 py-3 text-sm" data-testid="closed-class-note">
        <p className="flex min-w-0 flex-1 basis-72 items-start gap-2.5">
          <LockIcon className="mt-0.5 size-5 shrink-0" />
          <span>
            <b>
              {lastYear ? "This is last year’s class" : "This class is from " + formatSchoolYear(course.schoolYear)}, closed <LocalTime value={course.closedAt!} dateOnly />.
            </b>{" "}
            Open anything. Nothing here can change, and students can’t hand anything in.
          </span>
        </p>
        {access?.canChangeSettings !== false && <CopyIntoButton big from={{ id: course.id, name: `${course.name}, ${formatSchoolYear(course.schoolYear)}` }} what={{ kind: "class" }} into={into} admins={admins} label="Copy into another class" />}
      </div>
    </div>
  );
}
