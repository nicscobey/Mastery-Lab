import Link from "next/link";
import { FindBox } from "@/app/ui/find-box";
import { UnitBox, type Movable } from "@/app/ui/unit-choice";
import { getClassAccess } from "@/lib/class-access";
import type { ClassFrame } from "@/lib/class-content";
import { classMaterialsPath, classPath, classUnitsPath } from "@/lib/paths";

/**
 * The top line of a thing's own page: the way back, which unit it's in (to
 * change right there), and the Find box (docs/materials-design.md §5). A thing
 * in no unit goes back to Materials, the page it's listed on. In a closed class
 * nothing moves, and the boxes on these pages are off: Find is on its tabs.
 */
export async function ClassCrumbs({
  content,
  unitId,
  item,
  archived = false,
  here,
}: {
  content: ClassFrame;
  unitId: string | null;
  /** Left out if it can't be moved. */
  item?: Movable;
  archived?: boolean;
  /** "Assessment", or the thing's name. */
  here: string;
}) {
  const { course, units } = content;
  const access = await getClassAccess(course.id);
  const canEdit = access?.canEdit ?? false;
  const closed = course.closedAt !== null;
  const unit = units.find((u) => u.id === unitId);
  const listed = unit || !canEdit ? { name: "Units", href: classUnitsPath(course.id) } : { name: "Materials", href: classMaterialsPath(course.id) };
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-600">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5">
          <Link href={classPath(course.id)} className="font-medium hover:text-slate-900">
            {course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={listed.href} className="font-medium hover:text-slate-900">
            {listed.name}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">{here}</span>
        </nav>
        {item && canEdit && !archived && !closed ? (
          <UnitBox courseId={course.id} item={item} unitId={unit?.id ?? null} units={units.map((u) => ({ id: u.id, title: u.title }))} />
        ) : (
          <span>{unit?.title ?? "No unit"}</span>
        )}
      </div>
      {!closed && <FindBox courseId={course.id} helper={!canEdit} className="w-full sm:w-72 sideways:hidden" />}
    </div>
  );
}
