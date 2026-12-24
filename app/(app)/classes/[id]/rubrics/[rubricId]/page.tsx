import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { RubricPage } from "@/app/ui/rubric/rubric-page";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassFrame } from "@/lib/class-content";
import { getRubricPage } from "@/lib/rubric-data";

export const metadata: Metadata = {
  title: "Rubric",
};

export default function OneRubric({ params }: PageProps<"/classes/[id]/rubrics/[rubricId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton label="Loading the rubric" />}>{params.then(({ id, rubricId }) => <Open courseId={id} rubricId={rubricId} />)}</Suspense>
    </main>
  );
}

async function Open({ courseId, rubricId }: { courseId: string; rubricId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const [content, data] = await Promise.all([getClassFrame(teacherId, courseId), getRubricPage(teacherId, courseId, rubricId)]);
  if (!content || !data) notFound();
  return <RubricPage key={rubricId} courseId={courseId} {...data} />;
}
