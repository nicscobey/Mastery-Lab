import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CopyInForm } from "@/app/ui/copy-in";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassFrame } from "@/lib/class-content";
import { sortSources } from "@/lib/class-copy";
import { getClassYears, getCopyChoices } from "@/lib/class-copy-data";
import { classUnitsPath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";

export const metadata: Metadata = {
  title: "Copy in a past class",
};

// ?from= picks the class; ?unit= ticks one of its units.
export default function CopyInPage({ params, searchParams }: PageProps<"/classes/[id]/copy">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, q]) => (
          <CopyIn courseId={id} from={typeof q.from === "string" ? q.from : null} unit={typeof q.unit === "string" ? q.unit : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function CopyIn({ courseId, from, unit }: { courseId: string; from: string | null; unit: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "settings");
  const frame = await getClassFrame(teacherId, courseId);
  if (!frame || frame.course.closedAt || frame.course.archived) notFound();
  const [{ classes }, years] = await Promise.all([getCopyChoices(courseId), getClassYears()]);
  const { name, schoolYear } = frame.course;
  return (
    <>
      <PageTop>
        <Link href={classUnitsPath(courseId)} className={backLinkClass}>
          ← {name}, {formatSchoolYear(schoolYear)}
        </Link>
        <h1 className="page-title">Copy in a past class</h1>
      </PageTop>
      <CopyInForm course={{ id: courseId, name, schoolYear, empty: years.empty.includes(courseId) }} sources={sortSources(classes, name)} from={from} unit={unit} />
    </>
  );
}
