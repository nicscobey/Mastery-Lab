import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { PassageEditor } from "@/app/ui/passage-editor";
import { requireClassTeacher } from "@/lib/class-access";
import { skillPlace } from "@/lib/class-content";
import { newPassagePath, skillPath } from "@/lib/paths";
import { getObjective } from "@/lib/question-bank";

export const metadata: Metadata = {
  title: "New passage",
};

export default function NewPassagePage({ params }: PageProps<"/classes/[id]/skills/[skillId]/passages/new">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ id, skillId }) => (
          <NewPassage courseId={id} skillId={skillId} />
        ))}
      </Suspense>
    </main>
  );
}

async function NewPassage({ courseId, skillId }: { courseId: string; skillId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const [place, objective] = await Promise.all([skillPlace(teacherId, courseId, skillId), getObjective(teacherId, skillId)]);
  if (!place || !objective || objective.archived) notFound();
  if (place !== "here") redirect(newPassagePath(place.home, skillId));

  return (
    <>
      <PageTop>
        <Link href={skillPath(courseId, objective.id)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
          &larr; {objective.title}
        </Link>
        <h1 className="mt-1 page-title">New passage</h1>
        <p className="mt-1 text-sm text-slate-600">
          Write a reading, data table or scenario once, then add the questions about it. Students see it with each of those questions.
        </p>
      </PageTop>
      <Card className="mt-6 p-6">
        <PassageEditor courseId={courseId} objectiveId={objective.id} passage={null} />
      </Card>
    </>
  );
}
