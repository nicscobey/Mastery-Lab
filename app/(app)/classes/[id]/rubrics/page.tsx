import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { RubricLibrary } from "@/app/ui/rubric/library";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassFrame } from "@/lib/class-content";
import { getRubricLibrary } from "@/lib/rubric-data";

export const metadata: Metadata = {
  title: "Rubrics",
};

// A class's rubrics (docs/rubrics-design.md).
export default function RubricsPage({ params }: PageProps<"/classes/[id]/rubrics">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton label="Loading rubrics" />}>{params.then(({ id }) => <Rubrics courseId={id} />)}</Suspense>
    </main>
  );
}

async function Rubrics({ courseId }: { courseId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const content = await getClassFrame(teacherId, courseId);
  if (!content) notFound();
  return <RubricLibrary courseId={courseId} className={content.course.name} {...await getRubricLibrary(teacherId, courseId)} />;
}
