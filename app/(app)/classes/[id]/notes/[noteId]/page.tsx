import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassCrumbs } from "@/app/ui/class-crumbs";
import { NotesEditor } from "@/app/ui/notes-editor";
import { SaveChanges } from "@/app/ui/save-changes";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassOutline } from "@/lib/class-content";
import { madeHere } from "@/lib/notes";
import { getNotesToOpen, getSlides } from "@/lib/notes-data";
import { getOpenWork } from "@/lib/open-work-data";
import { unitVisibility } from "@/lib/visibility";

export const metadata: Metadata = {
  title: "Notes",
};

// Notes in their class (docs/notes-design.md): present the slides, see that
// students can open the handout, add videos, and give out the answer key.
export default function NotesPage({ params }: PageProps<"/classes/[id]/notes/[noteId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton label="Loading the notes" />}>{params.then(({ id, noteId }) => <Notes courseId={id} noteId={noteId} />)}</Suspense>
    </main>
  );
}

async function Notes({ courseId, noteId }: { courseId: string; noteId: string }) {
  const { user, teacherId, access } = await requireClassTeacher(courseId, "see");
  const [content, n] = await Promise.all([getClassOutline(teacherId, courseId), getNotesToOpen(noteId, user)]);
  if (!content || !n || n.courseId !== courseId) notFound();
  const unit = content.units.find((u) => u.id === n.unitId);
  const made = madeHere(n.parts);
  const canEdit = access.canEdit && content.course.closedAt === null;
  const unitHidden = unit ? unitVisibility(unit, new Date()) !== "shown" : false;
  const [deck, work] = await Promise.all([made ? getSlides(n.id) : null, made && canEdit ? getOpenWork("notes", n.id) : null]);
  const editor = (
    <NotesEditor
      key={n.id}
      courseId={courseId}
      noteId={n.id}
      activityId={n.activityId}
      title={n.title}
      visible={n.visible}
      unitHidden={unitHidden}
      parts={n.parts}
      videos={n.videos}
      given={n.given}
      waits={n.waits}
      periods={content.periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label }))}
      canEdit={canEdit}
      deck={deck}
      crumbs={<ClassCrumbs content={content} unitId={n.unitId} item={{ id: n.activityId, refId: n.id, kind: "notes", title: n.title }} />}
    />
  );
  if (!work) return editor;
  return (
    <SaveChanges key={n.id} courseId={courseId} kind="notes" itemId={n.id} open={n.visible && !unitHidden} opensAt={n.visible && unit && unitVisibility(unit, new Date()) === "scheduled" ? unit.showsAt : null} who="Students see this now." work={work}>
      {editor}
    </SaveChanges>
  );
}
