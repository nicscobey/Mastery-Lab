import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { StudentClassGone, StudentClassHeader, UnitWork } from "@/app/ui/student-class";
import { EndedWork } from "@/app/ui/student-ended-class";
import { requireUser } from "@/lib/auth";
import { getMyLookBack } from "@/lib/class-grade-data";
import { findTeacherClass } from "@/lib/class-content";
import { classUnitsPath, classWorkPath } from "@/lib/paths";
import { getClosedUnits } from "@/lib/semester-close-data";
import { getMyStarExtraCredit } from "@/lib/star-extra-credit-data";
import { getStudentCourse, resolveStudentClass } from "@/lib/student-pages-data";
import { studentUnitView, type UnitView } from "@/lib/unit-weeks";

export const metadata: Metadata = {
  title: "Unit work",
};

// A student's Unit work: everything in the class, unit by unit
// (docs/redesign-phase-6-plan.md §2). A teacher's is their Units tab.
export default function UnitWorkPage({ params, searchParams }: PageProps<"/classes/[id]/work">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Work id={id} unit={typeof query.unit === "string" ? query.unit : null} view={query.view === "list" || query.view === "week" ? query.view : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Work({ id, unit, view }: { id: string; unit: string | null; view: UnitView | null }) {
  const user = await requireUser();
  if (user.isTeacher && (await findTeacherClass(user.id, id))?.kind === "course") redirect(classUnitsPath(id));
  const found = await resolveStudentClass(user.id, id);
  if (!found) notFound();
  if (found.kind === "period") redirect(classWorkPath(found.courseId));
  if (found.status !== "active") return <StudentClassGone name={found.name} archived={found.status === "archived"} />;
  const [course, extraCredit, closedUnits] = await Promise.all([getStudentCourse(user.id, id), getMyStarExtraCredit(id), getClosedUnits(id)]);
  if (!course) notFound();
  if (course.ended) {
    return (
      <>
        <StudentClassHeader course={course} tab="work" />
        <EndedWork course={course} back={await getMyLookBack(id)} openUnit={unit} />
      </>
    );
  }
  return (
    <>
      <StudentClassHeader course={course} tab="work" />
      <UnitWork course={course} openUnit={unit} view={studentUnitView(course.unitView ?? "list", course.canSwitchUnitView === true, view)} extraCredit={extraCredit} closedUnits={closedUnits} />
    </>
  );
}
