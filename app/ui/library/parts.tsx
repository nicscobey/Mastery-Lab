import Link from "next/link";
import { KindIcon } from "@/app/ui/kind-tag";
import { Message } from "@/app/ui/message";
import { StatusBadge } from "@/app/ui/student-class-list";
import { KINDS, type LibraryItem, type LibraryKind } from "@/lib/library/kinds";
import { practiceSize } from "@/lib/library/practice";
import type { LibraryClass } from "@/lib/library/place";
import { labActivityPath, notesPath, practicePath, testPath } from "@/lib/paths";
import { subjectLabel } from "@/lib/school-year";

/** A check is a quiz, and a test draft a test, once it's in a class. */
export const iconOf = (kind: LibraryKind) => (kind === "check" ? "test" : kind);
const pathOf = (kind: LibraryKind) => (kind === "notes" ? notesPath : kind === "practice" ? practicePath : kind === "check" || kind === "test" ? (courseId: string, id: string) => testPath(courseId, id) : labActivityPath);

/** "Lab · about 40 min · Chemistry, Stoichiometry", and "Preview only" when it can't be added yet. */
export function KindLine({ item, place = true }: { item: LibraryItem; place?: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
      <span className="flex min-w-0 items-center gap-2">
        <KindIcon kind={iconOf(item.kind)} className="size-4" />
        <span>
          {KINDS[item.kind].one} · {item.kind === "notes" ? `${item.slides} slides` : item.kind === "practice" ? practiceSize(item.skills) : item.kind === "check" || item.kind === "test" ? `${item.questions} questions` : `about ${item.minutes} min`}
          {item.kind === "lesson" && item.goesWith && ` · comes with practice${item.notes && item.check ? ", and you can add notes and a check" : item.check ? ", and you can add a check" : ""}`}
          {place && ` · ${subjectLabel(item.subject)}, ${item.group}`}
        </span>
      </span>
      {!item.ready && <StatusBadge tone="slate">Preview only</StatusBadge>}
    </span>
  );
}

export function PreviewOnly({ className = "" }: { className?: string }) {
  return (
    <div className={className}>
      <Message kind="info">
        <p className="text-sm">
          <b>You can try this one, but not add it to a class yet.</b> It doesn’t save students’ work or score it so far.
        </p>
      </Message>
    </div>
  );
}

/** Where it already is, each a way there. */
export function InClasses({ item, classes }: { item: LibraryItem; classes: LibraryClass[] }) {
  const places = classes.flatMap((c) =>
    c.has.filter((h) => h.itemId === item.id).map((h) => ({ id: h.activityId, courseId: c.id, words: `${c.name}, ${c.units.find((u) => u.id === h.unitId)?.title ?? "no unit"}` })),
  );
  if (places.length === 0) return null;
  return (
    <p className="mt-1 text-sm text-slate-700" data-testid="library-in-classes">
      In{" "}
      {places.map((p, i) => (
        <span key={p.id}>
          {i > 0 && "; "}
          <Link href={pathOf(item.kind)(p.courseId, p.id)} className="font-medium text-brand-700 underline hover:text-brand-800">
            {p.words}
          </Link>
        </span>
      ))}
    </p>
  );
}
