import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassStripPlace } from "@/app/ui/class-strip";
import { ItemStrip } from "@/app/ui/class-strip-for";
import { NotesReader } from "@/app/ui/notes-reader";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
import { WayBack } from "@/app/ui/way";
import { requireUser } from "@/lib/auth";
import { getMyWriting, getNotesToOpen, pageToRead } from "@/lib/notes-data";
import { notesPath, studentNotesPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Notes",
};

// Notes for a student (docs/notes-design.md): the handout, the
// answer key once their period has it, and the videos that come with each. A
// teacher sees the same page, as a preview: all but the slides.
export default function StudentNotesPage({ params, searchParams }: PageProps<"/notes/[noteId]">) {
  return (
    <>
      <Suspense fallback={<ClassStripPlace />}>{params.then(({ noteId }) => <ItemStrip kind="notes" id={noteId} />)}</Suspense>
      <main className="mx-auto max-w-5xl has-data-wide:max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
        <Suspense fallback={<PageSkeleton />}>
          {Promise.all([params, searchParams]).then(([{ noteId }, { show }]) => (
            <Read noteId={noteId} show={typeof show === "string" ? show : null} />
          ))}
        </Suspense>
      </main>
    </>
  );
}

async function Read({ noteId, show }: { noteId: string; show: string | null }) {
  const user = await requireUser();
  const n = await getNotesToOpen(noteId, user);
  if (!n) notFound();
  const pages = await Promise.all(n.parts.filter((p) => p.part !== "slides").map((p) => pageToRead(n.id, p)));
  const handout = pages.find((p) => p.part === "student")?.made;
  const mine = handout && !n.isTeacher ? { me: user.id, writing: await getMyWriting(handout) } : undefined;
  const here = { kind: "notes" as const, id: n.id };
  return (
    <article className="space-y-5" data-testid="student-notes-page">
      <PageTop>
        <header className="space-y-1">
          {n.isTeacher ? <WayBack href={notesPath(n.courseId, n.id)} label="These notes" /> : <UnitBackLink here={here} />}
          <h1 className="page-title">{n.title}</h1>
        </header>
      </PageTop>
      {n.isTeacher && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900" data-testid="notes-preview-note">
          <span>Preview: students get the answer key, and any video that comes with it, only once you give it to their period.</span>
          <Link href={notesPath(n.courseId, n.id)} className="font-medium underline">
            Back to these notes
          </Link>
        </div>
      )}
      <NotesReader noteId={n.id} title={n.title} pages={pages} videos={n.videos} show={show} hrefOf={(part) => studentNotesPath(n.id, part === "finished" ? "finished" : null)} canCopy mine={mine} />
      {!n.isTeacher && <ItemSteps here={here} />}
    </article>
  );
}
