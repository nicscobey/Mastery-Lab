import { ClassStrip } from "@/app/ui/class-strip";
import { PageTop } from "@/app/ui/page-top";
import { WayBack } from "@/app/ui/way";
import { firstNameOf, type FamilyClassOverview } from "@/lib/class-overview";
import { RememberStudent } from "@/app/ui/observers/remember-student";
import { StudentStrip } from "@/app/ui/observers/student-strip";
import { EndedNote } from "@/app/ui/student-ended-class";
import { getObservedYears, type LinkedStudent } from "@/lib/family";
import { formatSchoolYear } from "@/lib/school-year";
import { familyClassPath, familyGradesPath, familySyllabusPath, observedPath } from "@/lib/paths";

const NAMES = { overview: "Overview", grades: "Grades", syllabus: "Syllabus" };

/** The class's name and tabs, on every observer's page inside it. Going between them keeps the way back: it leads out of the class. */
export async function FamilyClassStrip({ studentId, courseId, overview }: { studentId: string; courseId: string; overview: FamilyClassOverview }) {
  const ended = Boolean((await getObservedYears(studentId))[courseId]?.closed_at);
  const tabs = [
    ...(ended ? [] : [{ id: "first", label: "Overview", href: familyClassPath(studentId, courseId) }]),
    { id: "grades", label: "Grades", href: familyGradesPath(studentId, courseId) },
    ...(overview.hasSyllabus ? [{ id: "syllabus", label: "Syllabus", href: familySyllabusPath(studentId, courseId) }] : []),
  ];
  return <ClassStrip id={courseId} name={`${firstNameOf(overview.student)}’s ${overview.name}`} tabs={tabs} inside way="same" />;
}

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
  tab: keyof typeof NAMES;
  /** Everyone they follow: with more than one, the strip at the top changes the student. */
  students: LinkedStudent[];
  aside?: React.ReactNode;
}) {
  const year = (await getObservedYears(studentId))[courseId];
  const ended = year?.closed_at ? { closedAt: year.closed_at, schoolYear: year.school_year, teacher: null } : null;
  return (
    <>
      <RememberStudent id={studentId} />
      <StudentStrip students={students} current={studentId} />
      <FamilyClassStrip studentId={studentId} courseId={courseId} overview={overview} />
      <PageTop>
        <WayBack href={observedPath(studentId, "classes")} label="Classes" />
        <div className="flex items-center justify-between gap-4 sideways:min-h-11 sideways:pb-1">
          <h1 className="page-title sideways:truncate">{NAMES[tab]}</h1>
          {aside}
        </div>
        <p className="mt-1 text-sm text-slate-600 sideways:hidden">
          {[ended && formatSchoolYear(ended.schoolYear), overview.period, `What ${firstNameOf(overview.student)} sees in this class. You can look, not change anything.`].filter(Boolean).join(" · ")}
        </p>
      </PageTop>
      {ended && (
        <div className="mb-4">
          <EndedNote ended={ended} text={`Everything ${firstNameOf(overview.student)} did is here to look back at.`} />
        </div>
      )}
    </>
  );
}
