import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { NewRubricPage } from "@/app/ui/rubric/rubric-page";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassFrame } from "@/lib/class-content";
import { getRubricStart } from "@/lib/rubric-data";

export const metadata: Metadata = {
  title: "New rubric",
};

export default function NewRubric({ params }: PageProps<"/classes/[id]/rubrics/new">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton label="Loading" />}>{params.then(({ id }) => <Start courseId={id} />)}</Suspense>
    </main>
  );
}

async function Start({ courseId }: { courseId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const [content, start] = await Promise.all([getClassFrame(teacherId, courseId), getRubricStart()]);
  if (!content) notFound();
  return <NewRubricPage courseId={courseId} start={start} />;
}
