import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { practiceStudentPath } from "@/lib/paths";
import { teacherPathForAssignment } from "@/lib/reviews";

// Old address of a student's activity log: it moved under the practice's
// period page (docs/redesign-phase-3-plan.md §3).
export default function OldActivityPage({ params }: PageProps<"/assignments/[assignmentId]/students/[studentId]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ assignmentId, studentId }) => (
        <Redirect assignmentId={assignmentId} studentId={studentId} />
      ))}
    </Suspense>
  );
}

async function Redirect({ assignmentId, studentId }: { assignmentId: string; studentId: string }) {
  const user = await requireTeacher();
  const mine = await teacherPathForAssignment(user.id, assignmentId);
  if (!mine || !isUuid(studentId)) notFound();
  redirect(practiceStudentPath(mine.courseId, mine.reviewId, mine.classId, studentId));
  return null;
}
