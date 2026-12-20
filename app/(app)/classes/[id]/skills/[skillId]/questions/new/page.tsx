import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { QuestionEditor } from "@/app/ui/question-editor";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireTeacher } from "@/lib/auth";
import { skillPlace } from "@/lib/class-content";
import { newQuestionPath, skillPath } from "@/lib/paths";
import { getObjective } from "@/lib/question-bank";

export const metadata: Metadata = {
  title: "New question",
};

export default function NewQuestionPage({ params }: PageProps<"/classes/[id]/skills/[skillId]/questions/new">) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ id, skillId }) => (
          <NewQuestion courseId={id} skillId={skillId} />
        ))}
      </Suspense>
    </main>
  );
}

async function NewQuestion({ courseId, skillId }: { courseId: string; skillId: string }) {
  const user = await requireTeacher();
  const [place, objective] = await Promise.all([skillPlace(user.id, courseId, skillId), getObjective(user.id, skillId)]);
  if (!place || !objective || objective.archived) notFound();
  if (place !== "here") redirect(newQuestionPath(place.home, skillId));

  return (
    <>
      <Link href={skillPath(courseId, objective.id)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; {objective.title}
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">New question</h1>
      <SharedSkillNote teacherId={user.id} skillId={objective.id} courseId={courseId} />
      <Card className="mt-6 p-6">
        <QuestionEditor questionId={null} courseId={courseId} objectiveId={objective.id} objectives={[]} status={null} teacherId={user.id} />
      </Card>
    </>
  );
}
