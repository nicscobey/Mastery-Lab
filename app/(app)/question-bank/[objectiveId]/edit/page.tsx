import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ObjectiveForm } from "@/app/ui/objective-form";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireTeacher } from "@/lib/auth";
import { getObjective } from "@/lib/question-bank";

export const metadata: Metadata = {
  title: "Edit objective",
};

export default function EditObjectivePage({ params }: PageProps<"/question-bank/[objectiveId]/edit">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Edit objective</h1>
      <p className="mt-2 text-slate-600">
        These are labels only; changing them doesn&rsquo;t affect any progress or grades.
      </p>
      <Suspense fallback={<div className="mt-6 h-80 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ objectiveId }) => (
          <EditForm objectiveId={objectiveId} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditForm({ objectiveId }: { objectiveId: string }) {
  const user = await requireTeacher();
  const objective = await getObjective(user.id, objectiveId);
  if (!objective) notFound();
  return (
    <>
      <SharedSkillNote teacherId={user.id} skillId={objective.id} />
      <Card className="mt-6 p-6">
        <ObjectiveForm objective={objective} />
      </Card>
    </>
  );
}
