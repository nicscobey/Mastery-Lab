import Link from "next/link";
import { CopyIntoButton, type IntoClass } from "@/app/ui/copy-into";
import { DetailsCaret } from "@/app/ui/caret";
import { KindTag } from "@/app/ui/kind-tag";
import { RichContent } from "@/app/ui/rich-content";
import type { BoardSection } from "@/app/ui/units-board";
import { requireTeacher } from "@/lib/auth";
import { things } from "@/lib/class-copy";
import { getIntoClasses } from "@/lib/class-copy-data";
import { formatSchoolYear } from "@/lib/school-year";
import { shownKind } from "@/lib/lessons/kind";

/** A closed class's units: open anything, and copy a unit or one thing into a class of this year. */
export async function ClosedUnits({ course, sections, canCopy }: { course: { id: string; name: string; schoolYear: string }; sections: BoardSection[]; canCopy: boolean }) {
  const user = await requireTeacher();
  const { into, admins } = await getIntoClasses(user.id);
  const from = { id: course.id, name: `${course.name}, ${formatSchoolYear(course.schoolYear)}` };
  const shown = sections.filter((s) => s.id !== null || s.activities.length + s.skills.length > 0);
  if (shown.length === 0) return <p className="empty-state px-5 py-6 text-sm">This class has nothing in it.</p>;
  return (
    <div className="space-y-4" data-testid="closed-units">
      {shown.map((s, i) => (
        <Unit key={s.id ?? "none"} s={s} open={i === 0} copy={canCopy ? { from, into, admins } : null} />
      ))}
    </div>
  );
}

function Unit({ s, open, copy }: { s: BoardSection; open: boolean; copy: { from: { id: string; name: string }; into: IntoClass[]; admins: string[] } | null }) {
  return (
    <section className="panel relative overflow-hidden" data-testid="closed-unit">
      {s.id && copy && (
        <div className="absolute top-1 right-4 z-10 lg:top-2">
          <CopyIntoButton {...copy} what={{ kind: "unit", id: s.id, title: s.title }} />
        </div>
      )}
      <details open={open} className="group">
        <summary className="unit-summary flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 py-3 pr-36 pl-4">
          <DetailsCaret />
          <h2 className="unit-name min-w-0 text-base font-semibold wrap-anywhere">{s.title}</h2>
          <span className="text-sm">{things(s.activities.length)}</span>
        </summary>
        {s.overviewHtml && <RichContent html={s.overviewHtml} level="full" className="border-t border-slate-300 px-4 py-3 text-sm" />}
        <ul className="divide-y divide-slate-300 border-t border-slate-300 text-sm">
          {s.activities.length === 0 && s.skills.length === 0 && <li className="px-4 py-3">Nothing in this unit.</li>}
          {s.activities.map((a) => (
            <li key={a.activityId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5" data-testid="closed-item">
              <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-3 gap-y-1">
                {a.kind !== "heading" && a.kind !== "text" && <KindTag kind={shownKind(a)} testKind={"testKind" in a ? a.testKind : undefined} />}
                {a.href ? (
                  a.kind === "link" ? (
                    <a href={a.href} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                      {a.title}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    <Link href={a.href} className="font-semibold underline underline-offset-2">
                      {a.title}
                    </Link>
                  )
                ) : a.kind === "heading" ? (
                  <h3 className="font-bold text-navy">{a.title}</h3>
                ) : (
                  <span>{a.title}</span>
                )}
                {a.detail && <span className="text-slate-600">{a.detail}</span>}
              </div>
              {a.kind !== "heading" && copy && <CopyIntoButton {...copy} what={{ kind: "item", id: a.activityId, title: a.title }} />}
            </li>
          ))}
          {s.skills.length > 0 && (
            <li className="px-4 py-3">
              <b>Skills:</b>{" "}
              {s.skills.map((k, i) => (
                <span key={k.id}>
                  {i > 0 && ", "}
                  <Link href={k.href} className="underline underline-offset-2">
                    {k.title}
                  </Link>
                </span>
              ))}
            </li>
          )}
        </ul>
      </details>
    </section>
  );
}
