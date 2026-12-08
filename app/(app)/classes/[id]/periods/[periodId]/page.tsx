import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { findTeacherClass } from "@/lib/class-content";
import { classStudentsPath } from "@/lib/paths";

// The old period page: since phase 4 a period is on the Students tab, with
// that period selected (phase 3 decision 3; phase 4 plan §4).
export default function OldPeriodPage({ params }: PageProps<"/classes/[id]/periods/[periodId]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ periodId }) => (
        <ToStudents periodId={periodId} />
      ))}
    </Suspense>
  );
}

async function ToStudents({ periodId }: { periodId: string }): Promise<never> {
  const user = await requireTeacher();
  const found = await findTeacherClass(user.id, periodId);
  if (!found || found.kind !== "period") notFound();
  redirect(classStudentsPath(found.courseId, periodId));
}
