import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Handout } from "@/app/ui/handout";
import { PrintNotes } from "@/app/ui/print-notes";
import { SlidePicture } from "@/app/ui/slide-view";
import { requireUser } from "@/lib/auth";
import { emptyHandout, type Slide } from "@/lib/made-notes";
import { getMadePage, getMyWriting, getNotesToOpen, getSlides } from "@/lib/notes-data";
import { printNotesPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Print notes",
};

type Part = "student" | "finished" | "slides";
const PARTS: { id: Part; label: string }[] = [
  { id: "student", label: "Handout" },
  { id: "finished", label: "Answer key" },
  { id: "slides", label: "Slides, 2 a page" },
];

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
  const n = await getNotesToOpen(noteId, user);
  const page = part === "slides" ? null : await getMadePage(noteId, part);
  const deck = part === "slides" && n?.isTeacher ? await getSlides(noteId) : null;
  if (!page && !deck?.slides.length) notFound();
  // A student's handout has what they typed on it.
  const writing = page && part === "student" && user.roles.includes("student") ? await getMyWriting(page) : undefined;
  const title = page?.title ?? n!.title;
  // Its teacher picks here; a student or an observer comes for one page.
  const choices = PARTS.filter((p) => p.id === part || (n?.isTeacher && n.parts.some((x) => x.part === p.id && x.made)));
  return (
    <PrintNotes title={title} choices={choices.map((p) => ({ label: p.label, href: printNotesPath(noteId, p.id), here: p.id === part }))} look={deck ? "" : undefined}>
      {page && (emptyHandout(page.parts) ? <p>There’s nothing on this page yet.</p> : <Handout title={title} parts={page.parts} files={page.files} answers={part === "finished"} writing={writing} print />)}
      {deck &&
        pairs(deck.slides).map((two, i) => (
          <div key={i} className="printed-pair" data-keep="row">
            {two.map((s, j) => (
              <div key={s.id} className="printed-slide" data-testid="printed-slide">
                <SlidePicture slide={s} files={deck.files} notes={title} />
                <p className="mt-1 text-right text-sm">
                  {i * 2 + j + 1} of {deck.slides.length}
                </p>
              </div>
            ))}
          </div>
        ))}
    </PrintNotes>
  );
}

const pairs = (slides: Slide[]) => slides.flatMap((s, i) => (i % 2 ? [] : [slides.slice(i, i + 2)]));
