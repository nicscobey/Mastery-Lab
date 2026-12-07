import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { homeClassOfSkill } from "@/lib/class-content";
import { skillPath } from "@/lib/paths";

// A skill now lives on its class's skill page (docs/navigation-redesign-tech.md
// §3.3). Old links, and saves that return here, go to its home class.
export default function ObjectivePage({ params }: PageProps<"/question-bank/[objectiveId]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ objectiveId }) => (
        <ToSkill objectiveId={objectiveId} />
      ))}
    </Suspense>
  );
}

async function ToSkill({ objectiveId }: { objectiveId: string }): Promise<never> {
  const user = await requireTeacher();
  const courseId = await homeClassOfSkill(user.id, objectiveId);
  if (!courseId) notFound();
  redirect(skillPath(courseId, objectiveId));
}
