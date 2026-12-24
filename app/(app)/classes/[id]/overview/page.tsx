import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { TeacherOverview } from "@/app/ui/class-overview-teacher";
import { requireUser } from "@/lib/auth";
import { findTeacherClass, getClassFrame } from "@/lib/class-content";
import { getOverviewSetup } from "@/lib/class-overview-data";
import { classOverviewPath, classUnitsPath, classPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Overview",
};

// The teacher's Overview tab: what students and parents see first in the
// class, and where the teacher fills in the rest (docs/class-overview-design.md).
// A student's Overview is the class's own address.
export default function OverviewPage({ params }: PageProps<"/classes/[id]/overview">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>{params.then(({ id }) => <OverviewTab id={id} />)}</Suspense>
    </main>
  );
}

async function OverviewTab({ id }: { id: string }) {
  const user = await requireUser();
  const found = user.isTeacher ? await findTeacherClass(id) : null;
  if (!found) redirect(classPath(id));
  if (found.kind === "period") redirect(classOverviewPath(found.courseId));
  if (!found.access.canEdit) redirect(classPath(id));
  const [content, setup] = await Promise.all([getClassFrame(found.access.ownerId, id), getOverviewSetup(id)]);
  if (!content) notFound();
  if (content.course.closedAt) redirect(classUnitsPath(id));
  return (
    <div className="space-y-4">
      <ClassHeader content={content} tab="overview" />
      <p className="text-sm text-slate-700">This is the first page your students and their observers see in this class. Most of it fills itself in from Units.</p>
      <TeacherOverview courseId={id} own={found.access.ownerId === user.id} setup={setup} periods={content.periods} />
    </div>
  );
}
