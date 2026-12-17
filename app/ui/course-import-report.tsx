import Link from "next/link";
import { Card } from "@/app/ui/card";
import { StaysInCanvas } from "@/app/ui/course-import-left";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { countOf, noteText, type CourseContents, type ImportItem } from "@/lib/canvas-course/report";
import { classUnitsPath, practicePath, skillPath, testPath } from "@/lib/paths";

// The report: what came over, what needs the teacher, what stays in Canvas.

const KIND = { unit: "Unit", skill: "Skill", practice: "Practice", assessment: "Assessment" } as const;

function hrefOf(courseId: string, item: ImportItem): string | null {
  if (!item.resultId) return null;
  switch (item.resultKind) {
    case "practice":
      return practicePath(courseId, item.resultId);
    case "assessment":
      return testPath(courseId, item.resultId);
    case "skill":
      return skillPath(courseId, item.resultId);
    case "unit":
      return classUnitsPath(courseId);
    default:
      return null;
  }
}

export function CourseImportReport({ courseId, courseTitle, items, contents }: { courseId: string; courseTitle: string; items: ImportItem[]; contents: CourseContents | null }) {
  const made = items.filter((i) => i.status === "imported");
  const kinds = (["unit", "skill", "practice", "assessment"] as const).map((kind) => ({
    kind,
    // Banks combined into one skill are one skill.
    items: made.filter((i) => i.resultKind === kind && !i.mergeInto),
  }));
  const questions = made.reduce((n, i) => n + i.imported, 0);
  const attention = items
    .map((item) => ({ item, notes: item.notes.map(noteText).filter((n) => n?.attention).map((n) => n!.text) }))
    .filter((x) => x.notes.length > 0 && x.item.include);
  const left = items.filter((i) => !i.include && (i.kind === "unit" || i.questions > 0 || i.kind === "quiz"));
  return (
    <div className="space-y-6" data-testid="import-report">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{courseTitle} is in STEMwise</h2>
            <p className="mt-1 text-sm text-slate-600">Every practice and assessment is a draft. Students see nothing until you assign it.</p>
          </div>
          <Link href={classUnitsPath(courseId)} className={primaryButtonClass}>
            Go to Units
          </Link>
        </div>
        <dl className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 sm:grid-cols-5">
          {[...kinds.map((k) => [KIND[k.kind] + (k.kind === "practice" ? "" : "s"), k.items.length] as const), ["Questions", questions] as const].map(([name, n]) => (
            <div key={name} className="bg-white px-5 py-3">
              <dt className="text-xs text-slate-500">{name}</dt>
              <dd className="text-xl font-semibold text-slate-900">{n.toLocaleString("en-US")}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {attention.length > 0 && (
        <Card title={`Needs a look (${attention.length})`} description="Open each one to finish it before you assign it.">
          <ul className="divide-y divide-slate-100 text-sm">
            {attention.map(({ item, notes }) => {
              const href = hrefOf(courseId, item);
              return (
                <li key={item.id} className="px-5 py-3">
                  {href ? (
                    <Link href={href} className="font-medium text-brand-700 hover:text-brand-800">
                      {item.title}
                    </Link>
                  ) : (
                    <span className="font-medium text-slate-900">{item.title}</span>
                  )}
                  <span className="text-slate-500"> · {item.resultKind ? KIND[item.resultKind] : item.kind === "quiz" ? "Quiz" : KIND[item.kind]}</span>
                  {notes.map((n) => (
                    <p key={n} className="mt-0.5 text-slate-600">
                      {n}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Card title="What came over">
        <div className="divide-y divide-slate-100 text-sm">
          {kinds
            .filter((k) => k.items.length > 0)
            .map((k) => (
              <details key={k.kind} className="px-5 py-3">
                <summary className="cursor-pointer font-medium text-slate-900">
                  {countOf(k.items.length, KIND[k.kind].toLowerCase(), k.kind === "practice" ? "practices" : undefined)}
                </summary>
                <ul className="mt-2 space-y-1.5 text-slate-600">
                  {k.items.map((item) => (
                    <li key={item.id}>
                      <Link href={hrefOf(courseId, item)!} className="font-medium text-brand-700 hover:text-brand-800">
                        {item.title}
                      </Link>
                      {item.title !== item.canvasTitle && <span className="text-slate-500"> · “{item.canvasTitle}” in Canvas</span>}
                      {item.notes
                        .map(noteText)
                        .filter((n) => n && !n.attention)
                        .map((n) => (
                          <span key={n!.text} className="block text-slate-500">
                            {n!.text}
                          </span>
                        ))}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          {left.length > 0 && (
            <details className="px-5 py-3">
              <summary className="cursor-pointer font-medium text-slate-900">{countOf(left.length, "thing")} left out</summary>
              <ul className="mt-2 space-y-1 text-slate-600">
                {left.map((i) => (
                  <li key={i.id}>{i.title}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </Card>

      <Card title="What stays in Canvas">
        <StaysInCanvas items={items} contents={contents} />
      </Card>
    </div>
  );
}
