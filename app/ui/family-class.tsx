import Link from "next/link";
import { PagePicker, PageTabs } from "@/app/ui/page-tabs";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { firstNameOf, type FamilyClassOverview } from "@/lib/class-overview";
import { StudentSwitch } from "@/app/ui/student-switch";
import { EndedNote } from "@/app/ui/student-ended-class";
import { getObservedYears, type LinkedStudent } from "@/lib/family";
import { formatSchoolYear } from "@/lib/school-year";
import { familyClassPath, familyGradesPath, familyStudentPath, familySyllabusPath } from "@/lib/paths";

/** The top of an observer's page for one of their student's classes. */
export async function FamilyClassHeader({
  studentId,
  courseId,
  overview,
  tab,
  students,
  aside,
}: {
  studentId: string;
  courseId: string;
  overview: FamilyClassOverview;
  tab: "overview" | "grades" | "syllabus";
  /** Everyone they observe: with more than one, a button changes the student. */
  students: LinkedStudent[];
  aside?: React.ReactNode;
}) {
  const year = (await getObservedYears(studentId))[courseId];
  const ended = year?.closed_at ? { closedAt: year.closed_at, schoolYear: year.school_year, teacher: null } : null;
  const tabs = [
    ...(ended ? [] : [{ id: "overview", label: "Overview", href: familyClassPath(studentId, courseId) }]),
    { id: "grades", label: "Grades", href: familyGradesPath(studentId, courseId) },
    ...(overview.hasSyllabus || tab === "syllabus" ? [{ id: "syllabus", label: "Syllabus", href: familySyllabusPath(studentId, courseId) }] : []),
  ];
  return (
    <>
      <PageTop tabs>
        {/* With several students the name opens the list of them, theirs first. */}
        <div className="sideways:hidden">
          {students.length > 1 ? (
            <StudentSwitch students={students} current={studentId} />
          ) : (
            <Link href={familyStudentPath(studentId)} className={backLinkClass}>
              ← {overview.student}
            </Link>
          )}
        </div>
        <div className="flex items-center justify-between gap-4 sideways:min-h-11 sideways:pb-1">
          <h1 className="page-title sideways:truncate">{overview.name}</h1>
          <PagePicker tabs={tabs} current={tab} label="Class" />
          {aside}
        </div>
        <p className="mt-1 text-sm text-slate-600 sideways:hidden">
          {[ended && formatSchoolYear(ended.schoolYear), overview.period, `What ${firstNameOf(overview.student)} sees in this class. You can look, not change anything.`].filter(Boolean).join(" · ")}
        </p>
        <PageTabs tabs={tabs} current={tab} label="Class" shared />
      </PageTop>
      {ended && (
        <div className="mb-4">
          <EndedNote ended={ended} text={`Everything ${firstNameOf(overview.student)} did is here to look back at.`} />
        </div>
      )}
    </>
  );
}
