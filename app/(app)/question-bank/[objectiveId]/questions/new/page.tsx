import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { homeClassOfSkill } from "@/lib/class-content";
import { newQuestionPath } from "@/lib/paths";

// Moved into the skill's class (its home class): docs/redesign-phase-3-plan.md §3.
export default function OldNewQuestionPage({ params }: PageProps<"/question-bank/[objectiveId]/questions/new">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ objectiveId }) => (
        <Redirect skillId={objectiveId} />
      ))}
    </Suspense>
  );
}

async function Redirect({ skillId }: { skillId: string }): Promise<never> {
  const user = await requireTeacher();
  const courseId = await homeClassOfSkill(user.id, skillId);
  if (!courseId) notFound();
  redirect(newQuestionPath(courseId, skillId));
}
