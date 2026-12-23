import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import "katex/dist/katex.min.css";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MarkOpened } from "@/app/ui/mark-opened";
import { PrintNow } from "@/app/ui/print-now";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
import { ReadingUpdated } from "@/app/ui/work-updated";
import { requireUser } from "@/lib/auth";
import { renderMath } from "@/lib/katex-math";
import { resourcePath } from "@/lib/paths";
import { getReadingVersion } from "@/lib/reading-version";
import { renderRich } from "@/lib/rich-render";
import { headingsOf, withHeadingIds } from "@/lib/resource-headings";
import { getResourceToRead } from "@/lib/resources-data";

export const metadata: Metadata = {
  title: "Resource",
};

/** A resource this long or longer (in headings) gets a table of contents. */
const CONTENTS_FROM = 3;

// A resource to read (docs/resources-design.md §4): the teacher's text,
// read-only, with a table of contents from its headings when it's long. It
// prints cleanly and reads well on a phone. The teacher sees the same page
// as a preview, with a way back to editing.
export default function ReadResourcePage({ params }: PageProps<"/resources/[resourceId]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:pb-10 print:max-w-none print:p-0">
      <Suspense fallback={<PageSkeleton />}>{params.then(({ resourceId }) => <Read resourceId={resourceId} />)}</Suspense>
    </main>
  );
}

async function Read({ resourceId }: { resourceId: string }) {
  const user = await requireUser();
  const userId = user.id;
  // Before the text: a change in between is noticed, not missed.
  const version = user.isTeacher ? null : await getReadingVersion("resource", resourceId);
  const r = await getResourceToRead(resourceId, userId);
  if (!r) notFound();
  const rendered = withHeadingIds(renderRich(r.html, "full", renderMath, { files: r.files }));
  const printed = renderRich(r.html, "full", renderMath, { files: r.files, print: true });
  const headings = headingsOf(rendered);

  return (
    <article className="space-y-6" data-testid="resource-read">
      {!r.isTeacher && <MarkOpened resourceId={r.id} />}
      <PageTop>
        <header className="space-y-1">
          {!r.isTeacher && <UnitBackLink here={{ kind: "resource", id: r.id }} />}
          <nav aria-label="Breadcrumb" className="text-sm text-slate-600 print:hidden">
            <Link href="/" className="font-medium hover:text-slate-900">
              Home
            </Link>
            {r.courseName && (
              <>
                <span aria-hidden> / </span>
                <span>{r.courseName}</span>
              </>
            )}
            {r.unitTitle && (
              <>
                <span aria-hidden> / </span>
                <span>{r.unitTitle}</span>
              </>
            )}
          </nav>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="page-title" data-testid="resource-read-title">
              {r.title}
            </h1>
            <div className="print:hidden">
              <PrintNow label="Print" />
            </div>
          </div>
        </header>
      </PageTop>

      {r.isTeacher && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden" data-testid="resource-preview-note">
          <span>Preview: this is what students see{" "}once it&rsquo;s visible.</span>
          <Link href={resourcePath(r.courseId, r.id)} className="font-medium underline">
            Back to editing
          </Link>
        </div>
      )}
      {headings.length >= CONTENTS_FROM && (
        <nav aria-labelledby="contents-title" className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-4 print:hidden" data-testid="resource-contents">
          <h2 id="contents-title" className="text-sm font-semibold text-slate-900">
            On this page
          </h2>
          <ol className="mt-2 space-y-1 text-sm">
            {headings.map((h) => (
              <li key={h.id} className={h.level === 3 ? "pl-4" : ""}>
                <a href={`#${h.id}`} className="text-brand-700 underline-offset-2 hover:underline">
                  {h.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {r.html.trim() ? (
        <>
          <div className="rich-text resource-text break-words print:hidden" data-testid="resource-text" dangerouslySetInnerHTML={{ __html: rendered }} />
          <div className="rich-text resource-text hidden print:block" dangerouslySetInnerHTML={{ __html: printed }} />
        </>
      ) : (
        <p className="text-slate-600" data-testid="resource-empty">
          Nothing here yet.
        </p>
      )}
      {!r.isTeacher && <ReadingUpdated kind="resource" id={r.id} version={version} />}
      {!r.isTeacher && <ItemSteps here={{ kind: "resource", id: r.id }} />}
    </article>
  );
}
