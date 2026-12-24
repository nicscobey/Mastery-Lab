"use client";

import { Card } from "@/app/ui/card";
import { NameBox, Notes, type Change } from "@/app/ui/course-import-review";
import { RubricToRead } from "@/app/ui/rubric/view";
import { countOf, neededFiles, sizeText, type ImportItem } from "@/lib/canvas-course/report";
import { andList, TITLE_MOST } from "@/lib/class-news";
import { rubricLine } from "@/lib/rubric";

// The review's rubrics and announcements: they belong to the class, not to a
// unit (docs/canvas-course-import-plan.md §2).

export function ImportRubrics({ items, change }: { items: ImportItem[]; change: Change }) {
  const rubrics = items.filter((i) => i.kind === "rubric");
  if (rubrics.length === 0) return null;
  const linked = items.some((i) => i.grade?.rubric);
  return (
    <Card
      title="Rubrics"
      description={
        linked
          ? "They go in this class's list of rubrics, and on the hand-ins that used them."
          : "They go in this class's list of rubrics. The file doesn't say what each one was for, so you pick one when you set up a hand-in."
      }
    >
      <ul className="divide-y divide-slate-100" data-testid="import-rubrics">
        {rubrics.map((r) => {
          const work = items.filter((i) => i.include && i.grade?.rubric?.id === r.sourceId);
          const handIns = work.filter((i) => i.target === "hand_in");
          const others = work.filter((i) => i.target !== "hand_in");
          return (
            <li key={r.id} className="px-4 py-3" data-testid="import-rubric">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  aria-label={`Import ${r.canvasTitle}`}
                  checked={r.include}
                  disabled={!r.rubric}
                  onChange={(e) => change([{ ids: [r.id], set: { include: e.target.checked } }])}
                  className="mt-8 size-4 shrink-0 accent-brand-600"
                />
                <div className="min-w-0 flex-1">
                  <NameBox item={r} label="Rubric name" max={200} onChange={(title) => change([{ ids: [r.id], set: { title } }], true)} />
                  <Notes item={r}>
                    {r.rubric && <p>{rubricLine(r.rubric)}.</p>}
                    {r.include && handIns.length > 0 && <p>Goes on {andList(handIns.map((i) => i.title))}.</p>}
                    {r.include && others.length > 0 && <p>Canvas also used it on {andList(others.map((i) => i.title))}. You choose where it goes there.</p>}
                  </Notes>
                  {r.rubric && (
                    <details className="mt-1.5 text-sm">
                      <summary className="cursor-pointer font-medium text-brand-700 hover:text-brand-800">See its rows</summary>
                      <div className="mt-2 rounded-lg border border-slate-200">
                        <RubricToRead rubric={r.rubric} />
                        {r.rubric.rows
                          .filter((row) => row.kind === "note")
                          .map((row, i) => (
                            <div key={i} className="border-t border-slate-200 px-4 py-3 first:border-t-0">
                              <p className="text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{row.title}</p>
                              <p className="text-sm text-slate-600">Only for a comment.</p>
                              {row.desc && <p className="mt-0.5 whitespace-pre-line text-sm text-slate-700">{row.desc}</p>}
                            </div>
                          ))}
                      </div>
                    </details>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function ImportNews({ items, change }: { items: ImportItem[]; change: Change }) {
  const news = items.filter((i) => i.kind === "news");
  if (news.length === 0) return null;
  const on = news.filter((i) => i.include).length;
  return (
    <Card title="Announcements" description="Each one you tick becomes a class news draft for this class's periods. Nothing is posted until you post it.">
      <label className="flex items-start gap-3 px-4 py-3 text-sm text-slate-700">
        <input
          type="checkbox"
          data-testid="import-all-news"
          checked={on === news.length}
          ref={(box) => {
            if (box) box.indeterminate = on > 0 && on < news.length;
          }}
          onChange={(e) => change([{ ids: news.map((i) => i.id), set: { include: e.target.checked } }])}
          className="mt-0.5 size-4 shrink-0 accent-brand-600"
        />
        <span>
          <span className="font-medium text-slate-900">Bring {news.length === 1 ? "it" : news.length === 2 ? "both announcements" : `all ${countOf(news.length, "announcement")}`} over</span>
          <span className="block text-xs text-slate-500">They start unticked, because most are about last year. Comments on them stay in Canvas.</span>
        </span>
      </label>
      <ul className="divide-y divide-slate-100 border-t border-slate-100" data-testid="import-news">
        {news.map((a) => (
          <li key={a.id} className="px-4 py-3" data-testid="import-announcement">
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                aria-label={`Import ${a.canvasTitle}`}
                checked={a.include}
                onChange={(e) => change([{ ids: [a.id], set: { include: e.target.checked } }])}
                className={`${a.include ? "mt-8" : "mt-0.5"} size-4 shrink-0 accent-brand-600`}
              />
              <div className="min-w-0 flex-1">
                {a.include ? (
                  <NameBox item={a} label="Title" max={TITLE_MOST} onChange={(title) => change([{ ids: [a.id], set: { title } }], true)} />
                ) : (
                  <p className="text-sm font-medium text-slate-900 [overflow-wrap:anywhere]">{a.title}</p>
                )}
                <Notes item={a}>
                  {a.preview && <p className="line-clamp-2">{a.preview}</p>}
                  {a.files.length > 0 && (
                    <p>
                      With {countOf(a.files.length, "file")} ({sizeText(neededFiles([{ ...a, include: true }]).bytes)}).
                    </p>
                  )}
                </Notes>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
