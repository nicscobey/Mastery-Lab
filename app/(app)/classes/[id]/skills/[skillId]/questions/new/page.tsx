import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { QuestionEditor } from "@/app/ui/question-editor";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireTeacher } from "@/lib/auth";
import { skillPlace } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { newQuestionPath, skillPath } from "@/lib/paths";
import { skillPassages } from "@/lib/passages";
import { getObjective } from "@/lib/question-bank";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "New question",
};

export default function NewQuestionPage({ params, searchParams }: PageProps<"/classes/[id]/skills/[skillId]/questions/new">) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-200 bg-white" />}>
        {Promise.all([params, searchParams]).then(([{ id, skillId }, search]) => (
          <NewQuestion courseId={id} skillId={skillId} passageId={typeof search.passage === "string" && isUuid(search.passage) ? search.passage : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function NewQuestion({ courseId, skillId, passageId }: { courseId: string; skillId: string; passageId: string | null }) {
  const user = await requireTeacher();
  const supabase = await createClient();
  const [place, objective, passages] = await Promise.all([
    skillPlace(user.id, courseId, skillId),
    getObjective(user.id, skillId),
    skillPassages(supabase, user.id, skillId).catch(() => []),
  ]);
  if (!place || !objective || objective.archived) notFound();
  if (place !== "here") redirect(newQuestionPath(place.home, skillId) + (passageId ? `?passage=${passageId}` : ""));

  return (
    <>
      <Link href={skillPath(courseId, objective.id)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; {objective.title}
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">New question</h1>
      <SharedSkillNote teacherId={user.id} skillId={objective.id} courseId={courseId} />
      <Card className="mt-6 p-6">
        <QuestionEditor key={passageId ?? "none"} questionId={null} courseId={courseId} objectiveId={objective.id} objectives={[]}
          status={null}
          teacherId={user.id}
          passages={passages.filter((p) => !p.earlier).map((p) => ({ id: p.id, title: p.title }))}
          passageId={passageId}
        />
      </Card>
    </>
  );
}
