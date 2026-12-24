import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CanvasImport } from "@/app/ui/canvas-import";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent } from "@/lib/class-content";
import { classUnitsPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Import from Canvas",
};

// Import into this class: a new skill here (in a unit you choose), or one of
// the class's skills. ?skill=<id> (Import on a skill page) picks that skill.
export default function ImportPage({ params, searchParams }: PageProps<"/classes/[id]/skills/import">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Importer courseId={id} skillId={typeof query.skill === "string" ? query.skill : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Importer({ courseId, skillId }: { courseId: string; skillId: string | null }) {
  const { user, teacherId } = await requireClassTeacher(courseId, "edit");
  const content = await getClassContent(teacherId, courseId);
  if (!content || content.course.archived) notFound();
  const skills = content.skills
    .filter((s) => !s.archived)
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((s) => ({ id: s.id, label: s.code ? `${s.code} · ${s.title}` : s.title }));
  return (
    <>
      <PageTop>
        <Link href={classUnitsPath(courseId)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
          &larr; {content.course.name}
        </Link>
        <h1 className="mt-1 page-title">Import from Canvas</h1>
        <p className="mt-2 text-slate-600">
          Bring in multiple-choice, true/false, all-that-apply, number and fill-in-the-blank questions, with their
          pictures, from a Canvas New Quizzes export. Other kinds of question are listed and skipped.
        </p>
      </PageTop>
      <div className="mt-6">
        <CanvasImport
          courseId={courseId}
          teacherId={user.id}
          className={content.course.name}
          objectives={skills}
          units={content.units.map((u) => ({ id: u.id, title: u.title }))}
          defaultUnitId={content.course.currentUnitId}
          defaultObjectiveId={skills.some((s) => s.id === skillId) ? skillId : null}
        />
      </div>
    </>
  );
}
