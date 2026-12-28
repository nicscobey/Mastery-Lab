import { FamilyClassStrip } from "@/app/ui/family-class";
import { WayBack } from "@/app/ui/way";
import "katex/dist/katex.min.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FileView } from "@/app/ui/file-view";
import { StudentStrip } from "@/app/ui/observers/student-strip";
import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import { NotesReader } from "@/app/ui/notes-reader";
import { PrintNow } from "@/app/ui/print-now";
import { RichContent } from "@/app/ui/rich-content";
import { requireUser } from "@/lib/auth";
import { getFamilyOverview, getFamilyReading } from "@/lib/class-overview-data";
import { getLinkedStudents } from "@/lib/family";
import { familyClassPath, familyReadPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Reading",
};

/** A resource, file or notes from the class, for an observer: what their student can open, to read. */
export default function FamilyReadingPage({ params, searchParams }: PageProps<"/family/[studentId]/classes/[courseId]/read/[kind]/[itemId]">) {
  return (
    <main className="mx-auto max-w-5xl has-data-wide:max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10 print:max-w-none print:p-0">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([p, { show }]) => (
          <Reading {...p} show={typeof show === "string" ? show : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Reading({ studentId, courseId, kind, itemId, show }: { studentId: string; courseId: string; kind: string; itemId: string; show: string | null }) {
  await requireUser();
  const [overview, r, students] = await Promise.all([getFamilyOverview(studentId, courseId), getFamilyReading(studentId, courseId, kind, itemId), getLinkedStudents()]);
  if (!overview || !r) notFound();
  return (
    <article data-testid="family-reading">
      <StudentStrip students={students} current={studentId} />
      <FamilyClassStrip studentId={studentId} courseId={courseId} overview={overview} />
      <PageTop>
        <WayBack href={familyClassPath(studentId, courseId)} label="Overview" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="page-title">{r.title}</h1>
          {kind === "resource" && (
            <div className="print:hidden">
              <PrintNow label="Print" />
            </div>
          )}
        </div>
      </PageTop>
      {kind === "notes" ? (
        <NotesReader noteId={itemId} title={r.title} pages={r.pages} videos={r.videos} show={show} hrefOf={(part) => `${familyReadPath(studentId, courseId, "notes", itemId)}${part === "finished" ? "?show=finished" : ""}`} />
      ) : kind === "file" ? (
        <FileView title={r.title} file={r.file ?? { mime: "", url: null, downloadUrl: null }} />
      ) : r.html.trim() ? (
        <>
          <RichContent html={r.html} files={r.files} className="resource-text max-w-3xl print:hidden" testId="resource-text" />
          <RichContent html={r.html} files={r.files} print className="hidden print:block" />
        </>
      ) : (
        <p className="text-slate-600">Nothing here yet.</p>
      )}
    </article>
  );
}
