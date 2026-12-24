import Link from "next/link";
import { Card } from "@/app/ui/card";
import { StaysInCanvas } from "@/app/ui/course-import-left";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { attentionGroups, countOf, noteText, type CourseContents, type ImportItem } from "@/lib/canvas-course/report";
import { isTableUnit } from "@/lib/canvas-course/table-choice";
import type { CourseImport } from "@/lib/course-import-data";
import { lateWords } from "@/lib/canvas-course/grade-setup";
import { classSettingsPath, classSyllabusPath, handInPath, classUnitsPath, editClassNewsPath, practicePath, resourcePath, rubricPath, skillPath, testPath, videoPath } from "@/lib/paths";

// The report: what came over, what needs the teacher, what stays in Canvas.

const KIND = { unit: "Unit", skill: "Skill", practice: "Practice", assessment: "Assessment", hand_in: "Hand-in", video: "Video lesson", resource: "Resource", rubric: "Rubric", news: "Class news draft", syllabus: "Syllabus" } as const;

function hrefOf(courseId: string, item: ImportItem): string | null {
  if (!item.resultId) return null;
  switch (item.resultKind) {
    case "practice":
      return practicePath(courseId, item.resultId);
    case "assessment":
      return testPath(courseId, item.resultId);
    case "hand_in":
      return handInPath(courseId, item.resultId);
    case "video":
      return videoPath(courseId, item.resultId);
    case "skill":
      return skillPath(courseId, item.resultId);
    case "unit":
    case "note":
      return classUnitsPath(courseId);
    case "resource":
      return resourcePath(courseId, item.resultId);
    case "rubric":
      return rubricPath(courseId, item.resultId);
    case "news":
      return editClassNewsPath(item.resultId);
    case "syllabus":
      return classSyllabusPath(courseId);
    default:
      return null;
  }
}

/** What the import did with Canvas's grade setup. */
function gradeLines({ made, late }: NonNullable<CourseImport["gradeSetup"]>): string[] {
  if (!made) return [];
  return [
    made.new > 0 && `${countOf(made.new, "new grade category", "new grade categories")}${made.joined > 0 ? `, and ${made.joined} you already had` : ""}.`,
    made.items > 0 && `${countOf(made.items, "item")} went into ${made.items === 1 ? "its category" : "their categories"}.`,
    made.late && `Late rules from Canvas: ${lateWords(late)}`,
    made.due > 0 && `${countOf(made.due, "Canvas due date")} kept. Any still to come is filled in when you assign the item.`,
  ].filter((l): l is string => Boolean(l));
}

export function CourseImportReport({
  courseId,
  courseTitle,
  items,
  contents,
  keepPublished = false,
  gradeSetup = null,
}: {
  courseId: string;
  courseTitle: string;
  items: ImportItem[];
  contents: CourseContents | null;
  /** U6: what Canvas showed was kept shown. */
  keepPublished?: boolean;
  gradeSetup?: CourseImport["gradeSetup"];
}) {
  const made = items.filter((i) => i.status === "imported");
  const withPages = items.some((i) => i.kind === "page");
  const kinds = (["unit", "skill", "practice", "assessment", ...(items.some((i) => i.resultKind === "hand_in") ? (["hand_in"] as const) : []), ...(items.some((i) => i.resultKind === "video") ? (["video"] as const) : []), ...(withPages ? (["resource", "syllabus"] as const) : []), ...(items.some((i) => i.resultKind === "rubric") ? (["rubric"] as const) : []), ...(items.some((i) => i.resultKind === "news") ? (["news"] as const) : [])] as const).map((kind) => ({
    kind,
    // Banks combined into one skill are one skill.
    items: made.filter((i) => i.resultKind === kind && !i.mergeInto),
  }));
  // A practice's own questions became a skill too; the practice's line says so.
  const ownSkills = made.filter((i) => i.notes.some((n) => n.code === "own-skill"));
  const questions = made.reduce((n, i) => n + i.imported, 0);
  const attention = attentionGroups(items);
  const nothingNew = questions === 0 && made.length > 0 && made.every((i) => (i.kind !== "quiz" && i.kind !== "rubric" && i.kind !== "news") || i.notes.some((n) => n.code === "quiz-already-here"));
  // A home-page table's rows that didn't start a unit were never units.
  const left = items.filter((i) => !i.include && ((i.kind === "unit" && !isTableUnit(i.sourceId)) || i.questions > 0 || i.kind === "quiz" || i.kind === "page" || i.kind === "rubric" || i.kind === "news"));
  // U6: headings, text and links.
  const notes = made.filter((i) => i.resultKind === "note");
  return (
    <div className="space-y-6" data-testid="import-report">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{courseTitle} is in STEMwise</h2>
            <p className="mt-1 text-sm text-slate-600">
              {nothingNew
                ? "Everything in this file was already here, so nothing was copied twice."
                : keepPublished
                  ? `What students could see in Canvas is shown. Practice, assessments and hand-ins are hidden until you show them.${made.some((i) => i.resultKind === "news") ? " Class news isn’t posted until you post it." : ""}`
                  : withPages
                  ? "Everything is a draft. Students see nothing until you assign it, post it or make it visible."
                  : "Every practice and assessment is a draft. Students see nothing until you assign it."}
            </p>
          </div>
          <Link href={classUnitsPath(courseId)} className={primaryButtonClass}>
            Go to Units
          </Link>
        </div>
        <dl className="flex flex-wrap gap-px border-t border-slate-100 bg-slate-100">
          {[...kinds.filter((k) => k.kind !== "syllabus").map((k) => [KIND[k.kind] + (k.kind === "practice" ? "" : "s"), k.items.length + (k.kind === "skill" ? ownSkills.length : 0)] as const), ["New questions", questions] as const].map(([name, n]) => (
            <div key={name} className="min-w-32 flex-1 bg-white px-5 py-3">
              <dt className="text-xs text-slate-500">{name}</dt>
              <dd className="text-xl font-semibold text-slate-900">{n.toLocaleString("en-US")}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {attention.length > 0 && (
        <Card title="Before you assign" description="What's left to do, by kind. Open a line to see each one.">
          <div className="divide-y divide-slate-100 text-sm" data-testid="import-attention">
            {attention.map((g) => (
              <details key={g.key} className="px-5 py-3">
                <summary className="cursor-pointer font-medium text-slate-900">{g.title}</summary>
                {g.help && <p className="mt-1.5 text-slate-600">{g.help}</p>}
                <ul className="mt-2 space-y-1.5 text-slate-600">
                  {g.rows.map(({ item, detail }) => {
                    const href = hrefOf(courseId, item);
                    return (
                      <li key={item.id}>
                        {href ? (
                          <Link href={href} className="font-medium text-brand-700 hover:text-brand-800">
                            {item.title}
                          </Link>
                        ) : (
                          <span className="font-medium text-slate-900">{item.title}</span>
                        )}
                        {detail && <span className="text-slate-500"> · {detail}</span>}
                      </li>
                    );
                  })}
                </ul>
              </details>
            ))}
          </div>
        </Card>
      )}

      {gradeSetup?.made && gradeLines(gradeSetup).length > 0 && (
        <Card title="Grade setup">
          <ul className="list-disc space-y-1 py-4 pl-10 pr-5 text-sm text-slate-700" data-testid="import-grades-made">
            {gradeLines(gradeSetup).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <p className="px-5 pb-4 text-sm">
            <Link href={classSettingsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
              Change it in Class settings
            </Link>
          </p>
        </Card>
      )}

      <Card title="What came over">
        <div className="divide-y divide-slate-100 text-sm">
          {kinds
            .filter((k) => k.items.length > 0)
            .map((k) => (
              <details key={k.kind} className="px-5 py-3">
                <summary className="cursor-pointer font-medium text-slate-900">
                  {countOf(k.items.length + (k.kind === "skill" ? ownSkills.length : 0), KIND[k.kind].toLowerCase(), k.kind === "practice" ? "practices" : undefined)}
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
                  {k.kind === "skill" &&
                    ownSkills.map((item) => (
                      <li key={item.id}>
                        <span className="font-medium text-slate-900">{item.title.slice(0, 180)} questions</span>
                        <span className="text-slate-500"> · the questions written in that quiz itself</span>
                      </li>
                    ))}
                </ul>
              </details>
            ))}
          {notes.length > 0 && (
            <details className="px-5 py-3">
              <summary className="cursor-pointer font-medium text-slate-900">{countOf(notes.length, "heading, text or link", "headings, text and links")}</summary>
              <p className="mt-2 text-slate-600">
                In their units, in Canvas&rsquo;s order.{" "}
                <Link href={classUnitsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                  See them in Units
                </Link>
              </p>
            </details>
          )}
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
        <StaysInCanvas items={items} contents={contents} withGrades={Boolean(gradeSetup)} />
      </Card>
    </div>
  );
}
