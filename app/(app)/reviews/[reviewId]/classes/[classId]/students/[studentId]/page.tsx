import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { practiceStudentPath } from "@/lib/paths";
import { practiceClassOf } from "@/lib/reviews";

// A student's activity log moved into the class (docs/redesign-phase-3-plan.md §3).
export default function OldActivityPage({ params }: PageProps<"/reviews/[reviewId]/classes/[classId]/students/[studentId]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ reviewId, classId, studentId }) => (
        <Redirect reviewId={reviewId} periodId={classId} studentId={studentId} />
      ))}
    </Suspense>
  );
}

async function Redirect({ reviewId, periodId, studentId }: { reviewId: string; periodId: string; studentId: string }): Promise<never> {
  const user = await requireTeacher();
  const courseId = await practiceClassOf(user.id, reviewId);
  if (!courseId || !isUuid(studentId)) notFound();
  redirect(practiceStudentPath(courseId, reviewId, periodId, studentId));
}
