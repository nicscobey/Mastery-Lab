import { skillPath } from "@/lib/paths";
import { WayBack } from "@/app/ui/way";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ObjectiveForm } from "@/app/ui/objective-form";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireClassTeacher } from "@/lib/class-access";
import { skillPlace } from "@/lib/class-content";
import { skillEditPath } from "@/lib/paths";
import { getObjective } from "@/lib/question-bank";

export const metadata: Metadata = {
  title: "Edit skill",
};

// Saving returns to the skill page in this class (the one the teacher came from).
export default function EditSkillPage({ params }: PageProps<"/classes/[id]/skills/[skillId]/edit">) {
  return (
    <main className="mx-auto max-w-xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop>
        <Suspense fallback={<div className="way-back" />}>
          {params.then(({ id, skillId }) => (
            <WayBack href={skillPath(id, skillId)} label="Skill" />
          ))}
        </Suspense>
        <h1 className="page-title">Edit skill</h1>
        <p className="mt-2 text-slate-600">
          These are labels only; changing them doesn&rsquo;t affect any progress or grades.
        </p>
      </PageTop>
      <Suspense fallback={<div className="mt-6 h-80 panel" />}>
        {params.then(({ id, skillId }) => (
          <EditForm courseId={id} skillId={skillId} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditForm({ courseId, skillId }: { courseId: string; skillId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const [place, objective] = await Promise.all([skillPlace(teacherId, courseId, skillId), getObjective(teacherId, skillId)]);
  if (!place || !objective) notFound();
  if (place !== "here") redirect(skillEditPath(place.home, skillId));
  return (
    <>
      <SharedSkillNote teacherId={teacherId} skillId={objective.id} courseId={courseId} />
      <Card className="mt-6 p-6">
        <ObjectiveForm objective={objective} courseId={courseId} />
      </Card>
    </>
  );
}
