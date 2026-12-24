import Link from "next/link";
import { PagePicker, PageTabs } from "@/app/ui/page-tabs";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { firstNameOf, type FamilyClassOverview } from "@/lib/class-overview";
import { StudentSwitch } from "@/app/ui/student-switch";
import type { LinkedStudent } from "@/lib/family";
import { familyClassPath, familyGradesPath, familyStudentPath, familySyllabusPath } from "@/lib/paths";

/** The top of an observer's page for one of their student's classes. */
export function FamilyClassHeader({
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
  const tabs = [
    { id: "overview", label: "Overview", href: familyClassPath(studentId, courseId) },
    { id: "grades", label: "Grades", href: familyGradesPath(studentId, courseId) },
    ...(overview.hasSyllabus || tab === "syllabus" ? [{ id: "syllabus", label: "Syllabus", href: familySyllabusPath(studentId, courseId) }] : []),
  ];
  return (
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
        {[overview.period, `What ${firstNameOf(overview.student)} sees in this class. You can look, not change anything.`].filter(Boolean).join(" · ")}
      </p>
      <PageTabs tabs={tabs} current={tab} label="Class" shared />
    </PageTop>
  );
}
