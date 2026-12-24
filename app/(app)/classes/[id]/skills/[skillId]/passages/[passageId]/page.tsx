import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { PassageEditor } from "@/app/ui/passage-editor";
import { requireClassTeacher } from "@/lib/class-access";
import { skillPlace } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { deletePassage } from "@/lib/passage-actions";
import { skillPassages } from "@/lib/passages";
import { passageEditPath, skillPath } from "@/lib/paths";
import { getObjective } from "@/lib/question-bank";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Edit passage",
};

export default function EditPassagePage({ params }: PageProps<"/classes/[id]/skills/[skillId]/passages/[passageId]">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ id, skillId, passageId }) => (
          <EditPassage courseId={id} skillId={skillId} passageId={passageId} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditPassage({ courseId, skillId, passageId }: { courseId: string; skillId: string; passageId: string }) {
  if (!isUuid(passageId)) notFound();
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const supabase = await createClient();
  const [place, objective, passages] = await Promise.all([
    skillPlace(teacherId, courseId, skillId),
    getObjective(teacherId, skillId),
    skillPassages(supabase, teacherId, skillId),
  ]);
  const passage = passages.find((p) => p.id === passageId);
  if (!place || !objective || !passage) notFound();
  if (place !== "here") redirect(passageEditPath(place.home, skillId, passageId));
  const questions = objective.questions.filter((q) => q.passageId === passage.id).length;

  return (
    <>
      <PageTop>
        <Link href={skillPath(courseId, objective.id)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
          &larr; {objective.title}
        </Link>
        <h1 className="mt-1 page-title">Edit passage</h1>
        <p className="mt-1 text-sm text-slate-600">
          {questions === 1 ? "1 question is about this passage." : `${questions} questions are about this passage.`}
          {passage.earlier && " This is an earlier version, kept for the answers students already gave."}
        </p>
      </PageTop>
      <Card className="mt-6 p-6">
        {objective.archived ? (
          <p className="text-sm text-slate-600">This skill is archived. Restore it to change its passages.</p>
        ) : (
          <PassageEditor courseId={courseId} objectiveId={objective.id} passage={passage} />
        )}
      </Card>
      {!passage.frozen && !objective.archived && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ActionButton
            action={deletePassage.bind(null, courseId, objective.id, passage.id)}
            label="Delete passage"
            pendingLabel="Deleting…"
            tone="danger"
            confirmMessage="Delete this passage? Its questions stay in the skill, on their own."
          />
        </div>
      )}
    </>
  );
}
