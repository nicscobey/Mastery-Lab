import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PresentNotes } from "@/app/ui/present-notes";
import { requireTeacher } from "@/lib/auth";
import { madeHere } from "@/lib/notes";
import { getNotesToOpen, getSlides } from "@/lib/notes-data";
import { notesPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Present",
};

// Notes made here, on the class's screen: teachers of the class only.
export default function PresentNotesPage({ params }: PageProps<"/present/notes/[noteId]">) {
  return <Suspense fallback={<p className="p-8 text-sm text-slate-600">Getting the slides ready…</p>}>{params.then(({ noteId }) => <Present noteId={noteId} />)}</Suspense>;
}

async function Present({ noteId }: { noteId: string }) {
  const user = await requireTeacher();
  const n = await getNotesToOpen(noteId, user);
  if (!n?.isTeacher || !madeHere(n.parts)) notFound();
  const { slides, files } = await getSlides(noteId);
  if (slides.length === 0) notFound();
  return <PresentNotes title={n.title} slides={slides} files={files} back={notesPath(n.courseId, n.id)} />;
}
