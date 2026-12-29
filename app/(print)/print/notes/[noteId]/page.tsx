import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Handout } from "@/app/ui/handout";
import { PrintNow } from "@/app/ui/print-now";
import { RichContent } from "@/app/ui/rich-content";
import { OverPage } from "@/app/ui/over-page";
import { requireUser } from "@/lib/auth";
import { emptyHandout } from "@/lib/made-notes";
import { getMadePage, getMyWriting, getNotesToOpen, getSlides } from "@/lib/notes-data";

export const metadata: Metadata = {
  title: "Print notes",
};

type Part = "student" | "finished" | "slides";
const NAME: Record<Part, string> = { student: "Handout", finished: "Answer key", slides: "Slides" };

// Notes made here, on paper (docs/made-notes-design.md). Whoever may read a
// page may print it; the slides, with every word, are only for teachers.
export default function PrintNotesPage({ params, searchParams }: PageProps<"/print/notes/[noteId]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-slate-600">Getting the page ready…</p>}>
      {Promise.all([params, searchParams]).then(([{ noteId }, { part }]) => (
        <Paper noteId={noteId} part={part === "finished" || part === "slides" ? part : "student"} />
      ))}
    </Suspense>
  );
}

async function Paper({ noteId, part }: { noteId: string; part: Part }) {
  const user = await requireUser();
  const n = part === "slides" ? await getNotesToOpen(noteId, user) : null;
  const page = part === "slides" ? null : await getMadePage(noteId, part);
  const deck = part === "slides" && n?.isTeacher ? await getSlides(noteId) : null;
  if (!page && !deck?.slides.length) notFound();
  // A student's handout has what they typed on it.
  const writing = page && part === "student" && user.roles.includes("student") ? await getMyWriting(page) : undefined;
  const title = page?.title ?? n!.title;
  return (
    <>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-6 py-3 print:hidden">
        <p className="min-w-0 flex-1 text-sm text-slate-700">
          <span className="font-semibold text-slate-900">{title}</span>: {NAME[part].toLowerCase()}
        </p>
        <PrintNow label="Print or save as PDF" />
        <OverPage />
      </div>
      <main className="mx-auto max-w-[10in] px-6 py-8 text-black print:max-w-none print:p-0">
        <h1 className="sr-only">
          {title}: {NAME[part].toLowerCase()}
        </h1>
        {page && (emptyHandout(page.parts) ? <p>There’s nothing on this page yet.</p> : <Handout title={title} parts={page.parts} files={page.files} answers={part === "finished"} writing={writing} print />)}
        {deck && (
          <ol className="space-y-4">
            {deck.slides.map((s, i) => (
              <li key={s.id} className="break-inside-avoid rounded border border-black p-4" data-testid="printed-slide">
                <p className="text-sm">
                  {i + 1}
                  {s.section && ` · ${s.section}`}
                </p>
                {s.title && <h2 className="mb-2 text-lg font-bold">{s.title}</h2>}
                <RichContent html={s.html} files={deck.files} print />
                {s.answer && (
                  <div className="handout-answer">
                    <p className="font-bold">Answer</p>
                    <RichContent html={s.answer} files={deck.files} print />
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </main>
    </>
  );
}
