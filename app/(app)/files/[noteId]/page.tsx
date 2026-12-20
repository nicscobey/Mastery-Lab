import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
import { requireUser } from "@/lib/auth";
import { classPath, classUnitsPath } from "@/lib/paths";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { getUnitFileToOpen } from "@/lib/unit-files-data";

export const metadata: Metadata = {
  title: "File",
};

// A File item from a unit (U3, docs/units-page-design.md §2): the file in
// the browser's viewer where it can show it (pictures, PDFs, sound, video),
// with Open in a new tab and Download. Its teacher sees the same page, with
// whether students can see it yet.
export default function UnitFilePage({ params }: PageProps<"/files/[noteId]">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<FileSkeleton />}>
        {params.then(({ noteId }) => (
          <OpenFile noteId={noteId} />
        ))}
      </Suspense>
    </main>
  );
}

async function OpenFile({ noteId }: { noteId: string }) {
  const user = await requireUser();
  const f = await getUnitFileToOpen(noteId, user.id);
  if (!f) notFound();
  const { mime, url } = f.file;
  const back = f.isTeacher ? classUnitsPath(f.courseId) : classPath(f.courseId);

  return (
    <article className="space-y-5" data-testid="unit-file">
      {f.isTeacher && (
        <p
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900"
          data-testid="unit-file-note"
        >
          {f.visible
            ? "Students in this class can open this file."
            : "Hidden from students. Show it with its eye on the Units list."}
        </p>
      )}
      <header className="space-y-1">
        {f.isTeacher ? (
          <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
            <Link href={back} className="font-medium hover:text-slate-900">
              ‹ {f.courseName ?? "Back to the class"}
            </Link>
            {f.unitTitle && (
              <>
                <span aria-hidden> / </span>
                <span>{f.unitTitle}</span>
              </>
            )}
          </nav>
        ) : (
          // A student: "‹ Unit" back to the class page with this unit open (U4).
          <UnitBackLink here={{ kind: "file", id: noteId }} />
        )}
        <h1
          className="text-2xl font-semibold text-slate-900"
          data-testid="unit-file-title"
        >
          {f.title}
        </h1>
        <p className="text-sm text-slate-600">
          <span data-testid="unit-file-about">
            {fileKindText(mime)} · {f.file.name} · {fileSizeText(f.file.bytes)}
          </span>
        </p>
      </header>

      <div className="flex flex-wrap gap-3">
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            data-testid="unit-file-open"
          >
            Open in a new tab
          </a>
        )}
        {f.file.downloadUrl && (
          <a
            href={f.file.downloadUrl}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
            data-testid="unit-file-download"
          >
            Download
          </a>
        )}
      </div>

      {!url ? (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          This file can&rsquo;t be opened right now. Reload the page.
        </p>
      ) : mime.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element -- a signed link to the stored file, shown as it is
        <img
          src={url}
          alt={f.title}
          className="max-h-[75vh] max-w-full rounded-lg border border-slate-200"
          data-testid="unit-file-picture"
        />
      ) : mime === "application/pdf" ? (
        <iframe
          src={url}
          title={f.title}
          className="h-[75vh] w-full rounded-lg border border-slate-200"
          data-testid="unit-file-pdf"
        />
      ) : mime.startsWith("audio/") ? (
        <audio
          src={url}
          controls
          className="w-full"
          data-testid="unit-file-audio"
        />
      ) : mime.startsWith("video/") ? (
        <video
          src={url}
          controls
          className="max-h-[75vh] w-full rounded-lg bg-black"
          data-testid="unit-file-video"
        />
      ) : (
        <p className="text-sm text-slate-600" data-testid="unit-file-other">
          Your browser can&rsquo;t show this kind of file here. Download it to
          open it.
        </p>
      )}
      {!f.isTeacher && <ItemSteps here={{ kind: "file", id: noteId }} />}
    </article>
  );
}

function FileSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the file">
      <div className="h-8 w-2/3 animate-pulse rounded bg-slate-200" />
      <div className="h-[50vh] w-full animate-pulse rounded bg-slate-200" />
    </div>
  );
}
