import Link from "next/link";
import { assignmentAction } from "@/app/ui/student-work";
import { requireUser } from "@/lib/auth";
import { studentResourcePath } from "@/lib/paths";
import { getStudentCourses, type StudentCourse } from "@/lib/student-pages-data";
import { unitFilePath } from "@/lib/unit-links";
import { classStops, neighbors, type Stop } from "@/lib/student-unit-page";

// Next / Previous at the bottom of every item a student opens, in the
// teacher's order (crossing units, skipping headings, text and links), and "‹ Unit"
// at the top back to the list (U4, docs/units-page-design.md §4).

/** Which item this page shows: its kind and the id its own page uses. */
export type ItemKey = { kind: "practice" | "lab" | "test" | "video" | "handin" | "resource" | "file"; id: string };

const KIND_WORDS = { practice: "Practice", lab: "Lab", test: "Test", video: "Video", handin: "Hand-in", resource: "Resource" } as const;
const keyOf = (k: ItemKey) => `${k.kind}:${k.id}`;

function stopsOf(course: StudentCourse): Stop[] {
  return classStops(course.units, [
    ...course.assignments.map((a) => ({
      key: `${a.kind}:${a.id}`,
      title: a.title,
      kind: a.kind === "test" && a.test?.kind === "quiz" ? "Quiz" : KIND_WORDS[a.kind],
      href: assignmentAction(a).page,
      unitId: a.unitId,
      position: a.position,
    })),
    ...(course.resources ?? []).map((r) => ({
      key: `resource:${r.id}`,
      title: r.title,
      kind: "Resource",
      href: studentResourcePath(r.id),
      unitId: r.unitId,
      position: r.position,
    })),
    // File items (U3) have a page here; links open another site in a new
    // tab, so they stay on the class page and aren't stops.
    ...(course.notes ?? [])
      .filter((n) => n.kind === "file")
      .map((n) => ({ key: `file:${n.id}`, title: n.title, kind: "File", href: unitFilePath(n.id), unitId: n.unitId, position: n.position })),
  ]);
}

/** The class, its order and this item's place in it; null if it isn't one of the student's items. */
async function placeOf(here: ItemKey) {
  const key = keyOf(here);
  const user = await requireUser();
  for (const course of await getStudentCourses(user.id)) {
    const found = neighbors(stopsOf(course), key);
    if (found) {
      const unit = course.units.find((u) => u.id === found.here.unitId) ?? null;
      return { course, unit, ...found };
    }
  }
  return null;
}

/** "← Unit 4: Moles": back to the class page with that unit open. */
export async function UnitBackLink({ here }: { here: ItemKey }) {
  const place = await placeOf(here);
  if (!place) return null;
  const href = place.unit ? `/classes/${place.course.id}?unit=${place.unit.id}#unit-${place.unit.id}` : `/classes/${place.course.id}`;
  return (
    <Link href={href} className="text-sm font-medium text-slate-600 hover:text-slate-900 print:hidden" data-testid="item-unit-link">
      &larr; {place.unit?.title ?? place.course.name}
    </Link>
  );
}

/** Previous and Next at the bottom of the page. Hidden while a quiz or test is under way (look.css, data-focus-page). */
export async function ItemSteps({ here }: { here: ItemKey }) {
  const place = await placeOf(here);
  if (!place || (!place.previous && !place.next)) return null;
  return (
    <nav aria-label="Previous and next in this class" className="item-steps mt-10 grid grid-cols-2 gap-3 border-t border-slate-200 pt-5 print:hidden" data-testid="item-steps">
      <div>
        {place.previous && (
          <Link href={place.previous.href} className="block rounded-lg px-3 py-2 hover:bg-slate-50" data-testid="item-previous" rel="prev">
            <span className="block text-xs font-medium text-slate-500">&larr; Previous · {place.previous.kind}</span>
            <span className="block truncate font-medium text-slate-900">{place.previous.title}</span>
          </Link>
        )}
      </div>
      <div className="text-right">
        {place.next && (
          <Link href={place.next.href} className="block rounded-lg px-3 py-2 hover:bg-slate-50" data-testid="item-next" rel="next">
            <span className="block text-xs font-medium text-slate-500">Next · {place.next.kind} &rarr;</span>
            <span className="block truncate font-medium text-slate-900">{place.next.title}</span>
          </Link>
        )}
      </div>
    </nav>
  );
}
