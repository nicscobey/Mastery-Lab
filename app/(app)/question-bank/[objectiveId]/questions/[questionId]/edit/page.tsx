import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { homeClassOfSkill } from "@/lib/class-content";
import { questionEditPath } from "@/lib/paths";

// Moved into the skill's class (its home class): docs/redesign-phase-3-plan.md §3.
export default function OldEditQuestionPage({ params }: PageProps<"/question-bank/[objectiveId]/questions/[questionId]/edit">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ objectiveId, questionId }) => (
        <Redirect skillId={objectiveId} questionId={questionId} />
      ))}
    </Suspense>
  );
}

async function Redirect({ skillId, questionId }: { skillId: string; questionId: string }): Promise<never> {
  const user = await requireTeacher();
  const courseId = await homeClassOfSkill(user.id, skillId);
  if (!courseId || !isUuid(questionId)) notFound();
  redirect(questionEditPath(courseId, skillId, questionId));
}
