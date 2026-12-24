import { countOf, skippedGroups, assignmentKind, type CourseContents, type ImportItem } from "@/lib/canvas-course/report";

// What stays in Canvas, and why. The review page and the report share it.

const SHOWN = 100;

export function StaysInCanvas({ items, contents, withGrades = false }: { items: ImportItem[]; contents: CourseContents | null; withGrades?: boolean }) {
  const groups = skippedGroups(items);
  const total = groups.reduce((n, g) => n + g.questions.length, 0);
  const c = contents?.counts;
  // Since R5 pages, assignments, files and the syllabus come over, as rows above.
  const withPages = items.some((i) => i.kind === "page");
  // Since U6 modules' headings and links come over too.
  const withNotes = contents?.dateShift !== undefined;
  const news = items.filter((i) => i.kind === "news").length;
  const others = c
    ? [
        !withPages && c.files > 0 && `${countOf(c.files, "file")} (pictures, videos and documents)`,
        !withNotes && c.links > 0 && countOf(c.links, "link"),
        c.tools > 0 && countOf(c.tools, "outside tool"),
        c.discussions > 0 && countOf(c.discussions, "discussion"),
        // Rubrics and announcements come over, as rows above (only a very long list of announcements is cut).
        c.announcements > news && countOf(c.announcements - news, news > 0 ? "older announcement" : "announcement"),
        !withNotes && c.headings > 0 && `${countOf(c.headings, "heading")} inside modules`,
        c.rubrics > 0 && !items.some((i) => i.kind === "rubric") && countOf(c.rubrics, "rubric"),
        c.outcomes > 0 && countOf(c.outcomes, "outcome"),
        !withGrades && c.assignmentGroups > 0 && `${countOf(c.assignmentGroups, "assignment group")} and their weights`,
        !withPages && contents.hasSyllabus && "The syllabus",
      ].filter(Boolean)
    : [];
  return (
    <div className="divide-y divide-slate-100 text-sm text-slate-700">
      {total > 0 && (
        <div className="px-5 py-4">
          <h3 className="font-semibold text-slate-900">{countOf(total, "question")}</h3>
          <div className="mt-2 space-y-1.5">
            {groups.map((g) => (
              <details key={g.why}>
                <summary className="cursor-pointer">
                  <span className="font-medium text-slate-900">{g.questions.length}</span> · {g.why}
                </summary>
                <ul className="mb-3 mt-1.5 space-y-1 border-l-2 border-slate-100 pl-4 text-slate-600">
                  {g.questions.slice(0, SHOWN).map((q, i) => (
                    <li key={i}>
                      <span className="font-medium">{q.where}:</span> {q.preview || "(no text)"}
                    </li>
                  ))}
                  {g.questions.length > SHOWN && <li>…and {g.questions.length - SHOWN} more like these.</li>}
                </ul>
              </details>
            ))}
          </div>
        </div>
      )}
      {!withPages && contents && contents.pages.length > 0 && (
        <div className="px-5 py-4">
          <details>
            <summary className="cursor-pointer">
              <span className="font-semibold text-slate-900">{countOf(contents.pages.length, "page")}</span> · STEMwise doesn&rsquo;t have pages yet
            </summary>
            <ul className="mt-2 space-y-1 text-slate-600">
              {contents.pages.map((p) => (
                <li key={p.slug}>
                  {contents.url ? (
                    <a href={`${contents.url}/pages/${encodeURIComponent(p.slug)}`} target="_blank" rel="noreferrer" className="font-medium text-brand-700 hover:text-brand-800">
                      {p.title}
                      <span className="sr-only"> (opens Canvas in a new tab)</span>
                    </a>
                  ) : (
                    p.title
                  )}
                  {p.moduleTitle && <span className="text-slate-500"> · {p.moduleTitle}</span>}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
      {!withPages && contents && contents.assignments.length > 0 && (
        <div className="px-5 py-4">
          <details>
            <summary className="cursor-pointer">
              <span className="font-semibold text-slate-900">{countOf(contents.assignments.length, "Canvas assignment")}</span> · students can&rsquo;t hand in
              files or writing in STEMwise yet
            </summary>
            <ul className="mt-2 space-y-1 text-slate-600">
              {contents.assignments.map((a, i) => (
                <li key={i}>
                  {a.title} <span className="text-slate-500">· {assignmentKind(a.kind)}</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
      {others.length > 0 && (
        <div className="px-5 py-4">
          <h3 className="font-semibold text-slate-900">Also in the course</h3>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-slate-600">
            {others.map((o) => (
              <li key={String(o)}>{o}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="px-5 py-4 text-slate-600">
        {withGrades ? "Access codes aren’t copied: set new ones if you want them." : "Due dates and access codes aren’t copied: you set those when you assign."} Grades and student work are never in a Canvas export.
        {contents?.url && (
          <>
            {" "}
            <a href={contents.url} target="_blank" rel="noreferrer" className="font-medium text-brand-700 hover:text-brand-800">
              Open the course in Canvas
            </a>
          </>
        )}
      </p>
    </div>
  );
}
