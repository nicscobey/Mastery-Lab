import Link from "next/link";
import { KindTag } from "@/app/ui/kind-tag";
import { LocalTime } from "@/app/ui/local-time";
import { RichContent } from "@/app/ui/rich-content";
import { SubmitWord } from "@/app/ui/submit-by";
import type { BoardActivity, BoardSection } from "@/app/ui/units-board";
import { shownKind } from "@/lib/lessons/kind";

// Units for a helper (docs/co-teachers-design.md §4): the class's work in
// order, to open and grade. The teachers' page for the same list is where
// it's made and moved.

export function UnitsList({ sections }: { sections: BoardSection[] }) {
  const shown = sections.filter((s) => s.id !== null || s.activities.length > 0);
  if (shown.length === 0) return <div className="empty-state px-5 py-6 text-sm">No units in this class yet.</div>;
  return (
    <div className="space-y-4" data-testid="units-list">
      {shown.map((s) => (
        <details key={s.id ?? "none"} open={s.state === "current" || s.id === null} className="unit-open panel overflow-hidden">
          <summary className="unit-bar flex cursor-pointer flex-wrap items-center gap-x-3.5 gap-y-1 px-4 py-2">
            <h2 className="unit-name min-w-0 text-lg font-bold [overflow-wrap:anywhere]">{s.title}</h2>
            {s.state === "current" && <span className="unit-current px-2 text-xs font-semibold">Current</span>}
            <span className="text-sm sm:ml-auto">{s.visibility === "hidden" ? "Hidden from students" : s.summary}</span>
          </summary>
          {s.activities.length === 0 && <p className="px-4 py-3 text-sm text-slate-600">Nothing in this unit yet.</p>}
          <ul className="divide-y divide-slate-200">
            {s.activities.some((a) => a.submitBy) && (
              <li aria-hidden="true" className="flex gap-x-3 px-4 py-1.5 text-xs font-semibold text-slate-600 max-sm:hidden">
                <span className="flex-1" />
                <span className="w-40">Submitted</span>
                <span className="w-32 text-right">Due</span>
              </li>
            )}
            {s.activities.map((a) => (
              <Row key={a.activityId} a={a} />
            ))}
          </ul>
          {s.skills.length > 0 && (
            <p className="border-t border-slate-200 px-4 py-2.5 text-sm text-slate-700">
              <span className="font-semibold">Skills:</span>{" "}
              {s.skills
                .filter((k) => !k.archived)
                .map((k) => k.title)
                .join(" · ")}
            </p>
          )}
        </details>
      ))}
    </div>
  );
}

function Row({ a }: { a: BoardActivity }) {
  if (a.kind === "heading") {
    return (
      <li className="unit-heading px-4 py-2 text-sm font-bold" data-testid="unit-row">
        {a.title}
      </li>
    );
  }
  if (a.kind === "text") {
    return (
      <li className="px-4 py-2.5 text-sm" data-testid="unit-row">
        <RichContent html={a.note?.html ?? ""} level="full" />
      </li>
    );
  }
  const outside = a.kind === "link";
  const name = "text-[15px] leading-snug font-semibold text-slate-900 hover:text-brand-700";
  const facts = [a.archived ? "Archived" : a.visibility.hidden ? "Hidden from students" : null, a.visibility.only && !a.visibility.hidden ? `Only ${a.visibility.only}` : null, a.detail || null].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm" data-testid="unit-row">
      <KindTag kind={shownKind(a)} testKind={a.testKind} />
      <span className="min-w-0 flex-1 basis-48">
        {outside ? (
          <a href={a.href} target="_blank" rel="noopener noreferrer" className={name}>
            {a.title}
            <span aria-hidden className="ml-1 text-sm font-normal">
              ↗
            </span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <Link href={a.href} className={name}>
            {a.title}
          </Link>
        )}
        <span className="block text-xs text-slate-600">
          {facts}
          {a.toGrade && (
            <>
              {facts && " · "}
              <Link href={a.toGrade.href} className="font-semibold text-brand-700 underline underline-offset-2">
                {a.toGrade.count} to grade
              </Link>
            </>
          )}
          {a.toCheckIn && (
            <>
              {(facts || a.toGrade) && " · "}
              <Link href={a.toCheckIn.href} className="font-semibold text-brand-700 underline underline-offset-2">
                {a.toCheckIn.count} to check in
              </Link>
            </>
          )}
        </span>
      </span>
      <SubmitWord by={a.submitBy} heading="Submitted" className="w-40 text-slate-900 max-sm:hidden" />
      <SubmitWord by={a.submitBy} whole className="text-slate-900 sm:hidden" />
      <span className={`text-slate-600 sm:w-32 sm:text-right ${a.due ? "" : "max-sm:hidden"}`}>
        {a.due && (
          <>
            {a.closes ? "Closes" : "Due"} <LocalTime value={a.due.dueAt} dateOnly />
            {a.due.varies && " (varies)"}
          </>
        )}
      </span>
    </li>
  );
}
