import { PageTop, backLinkClass } from "@/app/ui/page-top";
import "katex/dist/katex.min.css";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { SaveChanges } from "@/app/ui/save-changes";
import { PrintNow } from "@/app/ui/print-now";
import { RichContent } from "@/app/ui/rich-content";
import { StudentClassGone, StudentClassHeader } from "@/app/ui/student-class";
import { SyllabusBlocks } from "@/app/ui/syllabus-blocks";
import { SyllabusEditor } from "@/app/ui/syllabus-editor";
import { ReadingUpdated } from "@/app/ui/work-updated";
import { requireUser } from "@/lib/auth";
import { getOpenWork } from "@/lib/open-work-data";
import { findTeacherClass, getClassFrame } from "@/lib/class-content";
import { classSettingsPath, classSyllabusPath } from "@/lib/paths";
import { getReadingVersion } from "@/lib/reading-version";
import type { FileMap } from "@/lib/rich-render";
import { getStudentCourses, resolveStudentClass } from "@/lib/student-pages-data";
import type { Syllabus } from "@/lib/syllabus";
import { getSyllabus } from "@/lib/syllabus-data";

export const metadata: Metadata = {
  title: "Syllabus",
};

// The Syllabus tab (docs/resources-design.md §4, R4). Teacher: the editor,
// Show to students, and the filled-in blocks. Student: the syllabus to read
// and print, once shown. ?preview=1 shows the teacher the student's page.
export default function SyllabusPage({ params, searchParams }: PageProps<"/classes/[id]/syllabus">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10 print:max-w-none print:p-0">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <SyllabusTab id={id} preview={query.preview === "1"} />
        ))}
      </Suspense>
    </main>
  );
}

async function SyllabusTab({ id, preview }: { id: string; preview: boolean }) {
  const user = await requireUser();
  if (user.isTeacher) {
    const found = await findTeacherClass(user.id, id);
    if (found?.kind === "period") redirect(classSyllabusPath(found.courseId));
    const content = found?.kind === "course" ? await getClassFrame(user.id, id) : null;
    if (!content) notFound();
    const data = await getSyllabus(id);
    if (!data) notFound();
    if (preview) {
      return (
        <>
          <PageTop className="print:hidden">
            <Link href={classSyllabusPath(id)} className={backLinkClass}>
              &larr; Back to editing
            </Link>
            <p className="page-title">{content.course.name}</p>
          </PageTop>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden" data-testid="syllabus-preview-note">
            <span>{data.syllabus.visible ? "Preview: what students see." : "Preview: what students will see once you show it."}</span>
          </div>
          <SyllabusRead name={content.course.name} syllabus={data.syllabus} files={data.files} />
        </>
      );
    }
    const work = await getOpenWork("syllabus", id);
    return (
      <div className="space-y-6">
        <ClassHeader content={content} tab="syllabus" />
        <SaveChanges key={id} courseId={id} kind="syllabus" itemId={id} open={data.syllabus.visible} who="Students in every period see this now." work={work}>
          <SyllabusEditor
            courseId={id}
            syllabus={data.syllabus}
            files={data.files}
            settingsHref={classSettingsPath(id)}
            printHref={`${classSyllabusPath(id)}?preview=1`}
          />
        </SaveChanges>
      </div>
    );
  }

  const found = await resolveStudentClass(user.id, id);
  if (!found) notFound();
  if (found.kind === "period") redirect(classSyllabusPath(found.courseId));
  if (found.status !== "active") return <StudentClassGone name={found.name} archived={found.status === "archived"} />;
  const course = (await getStudentCourses(user.id)).find((c) => c.id === id);
  if (!course) notFound();
  const version = await getReadingVersion("syllabus", id);
  const data = await getSyllabus(id);
  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <StudentClassHeader course={course} tab="syllabus" />
      </div>
      {data ? (
        <>
          <SyllabusRead name={course.name} syllabus={data.syllabus} files={data.files} />
          <ReadingUpdated kind="syllabus" id={id} version={version} />
        </>
      ) : (
        <p className="text-slate-600" data-testid="syllabus-none">
          Your teacher hasn&rsquo;t shared a syllabus yet.
        </p>
      )}
    </div>
  );
}

/** The syllabus to read: the teacher's text, then the filled-in blocks. Prints on its own. */
function SyllabusRead({ name, syllabus, files }: { name: string; syllabus: Syllabus; files: FileMap }) {
  return (
    <article className="mx-auto max-w-3xl space-y-6" data-testid="syllabus-read">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="page-title">
          {name}: Syllabus
        </h1>
        <div className="print:hidden">
          <PrintNow label="Print or save as PDF" />
        </div>
      </div>
      <RichContent html={syllabus.html} files={files} className="print:hidden" testId="syllabus-text" />
      <RichContent html={syllabus.html} files={files} print className="hidden print:block" />
      <SyllabusBlocks s={syllabus} />
    </article>
  );
}
