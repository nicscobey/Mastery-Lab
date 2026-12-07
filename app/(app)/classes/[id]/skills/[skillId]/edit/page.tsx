import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ObjectiveForm } from "@/app/ui/objective-form";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireTeacher } from "@/lib/auth";
import { skillPlace } from "@/lib/class-content";
import { skillEditPath } from "@/lib/paths";
import { getObjective } from "@/lib/question-bank";

export const metadata: Metadata = {
  title: "Edit skill",
};

// Saving returns to the skill page in this class (the one the teacher came from).
export default function EditSkillPage({ params }: PageProps<"/classes/[id]/skills/[skillId]/edit">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Edit skill</h1>
      <p className="mt-2 text-slate-600">
        These are labels only; changing them doesn&rsquo;t affect any progress or grades.
      </p>
      <Suspense fallback={<div className="mt-6 h-80 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ id, skillId }) => (
          <EditForm courseId={id} skillId={skillId} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditForm({ courseId, skillId }: { courseId: string; skillId: string }) {
  const user = await requireTeacher();
  const [place, objective] = await Promise.all([skillPlace(user.id, courseId, skillId), getObjective(user.id, skillId)]);
  if (!place || !objective) notFound();
  if (place !== "here") redirect(skillEditPath(place.home, skillId));
  return (
    <>
      <SharedSkillNote teacherId={user.id} skillId={objective.id} courseId={courseId} />
      <Card className="mt-6 p-6">
        <ObjectiveForm objective={objective} courseId={courseId} />
      </Card>
    </>
  );
}
