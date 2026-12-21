import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CourseImportProgress } from "@/app/ui/course-import-progress";
import { CourseImportReport } from "@/app/ui/course-import-report";
import { CourseImportReview } from "@/app/ui/course-import-review";
import { CourseImportUpload } from "@/app/ui/course-import-upload";
import { LocalTime } from "@/app/ui/local-time";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { getCourseImportItems, getCourseImports } from "@/lib/course-import-data";
import { classUnitsPath, courseImportPath, skillImportPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Import a Canvas course",
};

// Import a whole Canvas course into this class
// (docs/canvas-course-import-plan.md §3): one page that moves from getting the
// file, to reviewing, to importing, to the report. Where it is lives in the
// database, so a teacher can leave and come back. ?report=<id> shows an
// earlier import's report.
export default function CourseImportPage({ params, searchParams }: PageProps<"/classes/[id]/import">) {
  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="h-64 rounded-xl border border-slate-300 bg-white" />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <CourseImport courseId={id} report={typeof query.report === "string" ? query.report : null} />
        ))}
      </Suspense>
    </main>
  );
}

const STEPS = ["Get your course", "Review", "Import"];

async function CourseImport({ courseId, report }: { courseId: string; report: string | null }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  if (!content || content.course.archived) notFound();
  const imports = await getCourseImports(courseId);
  const past = imports.filter((i) => i.status === "done");
  const asked = report ? past.find((i) => i.id === report) : undefined;
  if (report && !asked) notFound();

  // The newest import is where the teacher is. An upload that never finished,
  // or a file that couldn't be read, is back at the first step.
  const latest = imports[0];
  const current = asked ?? latest;
  const step = !current || current.status === "uploading" || current.status === "failed" ? 0 : current.status === "done" || current.status === "importing" ? 2 : 1;
  const items = current && (current.status === "review" || current.status === "done") ? await getCourseImportItems(current.id) : [];

  return (
    <>
      <Link href={classUnitsPath(courseId)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; {content.course.name}
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
        {asked ? "Import report" : "Import a Canvas course"}
      </h1>
      {!asked && (
        <ol className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Steps">
          {STEPS.map((name, i) => (
            <li key={name} aria-current={i === step ? "step" : undefined} className={i === step ? "font-semibold text-brand-800" : "text-slate-500"}>
              {i + 1}. {name}
              {i < step && <span className="sr-only"> (done)</span>}
            </li>
          ))}
        </ol>
      )}

      <div className="mt-6">
        {step === 0 && (
          // A new import or status starts it afresh, so a file the server
          // refused quickly still shows why (its own state would keep the old).
          <CourseImportUpload
            key={current ? `${current.id}:${current.status}` : "none"}
            courseId={courseId}
            className={content.course.name}
            problem={current?.error ?? null}
          />
        )}
        {current && (current.status === "reading" || current.status === "importing") && (
          <CourseImportProgress key={current.status} courseId={courseId} importId={current.id} status={current.status} />
        )}
        {current?.status === "review" && (
          <CourseImportReview
            key={current.id}
            courseId={courseId}
            importId={current.id}
            courseTitle={current.courseTitle ?? current.fileName}
            initial={items}
            contents={current.contents}
            teacherId={user.id}
            pictures={current.pictures}
            files={current.files}
            keepPublished={current.keepPublished}
            dateShift={current.dateShift}
            units={content.units.map((u) => ({ id: u.id, title: u.title }))}
            skills={content.skills
              .filter((s) => !s.archived)
              .map((s) => ({ id: s.id, title: s.title }))
              .sort((a, b) => a.title.localeCompare(b.title))}
          />
        )}
        {current?.status === "done" && (
          <CourseImportReport
            courseId={courseId}
            courseTitle={current.courseTitle ?? current.fileName}
            items={items}
            contents={current.contents}
            keepPublished={current.keepPublished}
          />
        )}
      </div>

      {!asked && (step === 0 || current?.status === "done") && (
        <div className="mt-8 space-y-2 border-t border-slate-200 pt-5 text-sm text-slate-600">
          {current?.status === "done" && <CourseImportUpload courseId={courseId} className={content.course.name} problem={null} again />}
          <p>
            Only want the questions from one quiz?{" "}
            <Link href={skillImportPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
              Import questions from one quiz
            </Link>
          </p>
          {past.filter((p) => p.id !== current?.id).length > 0 && (
            <div>
              <h2 className="font-medium text-slate-700">Earlier imports</h2>
              <ul className="mt-1 space-y-1">
                {past
                  .filter((p) => p.id !== current?.id)
                  .map((p) => (
                    <li key={p.id}>
                      <Link href={courseImportPath(courseId, p.id)} className="font-medium text-brand-700 hover:text-brand-800">
                        {p.courseTitle ?? p.fileName}
                      </Link>{" "}
                      <LocalTime value={p.createdAt} dateOnly />
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {asked && (
        <p className="mt-8 text-sm">
          <Link href={courseImportPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
            Back to importing
          </Link>
        </p>
      )}
    </>
  );
}
