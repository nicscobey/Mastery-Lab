import { Card } from "@/app/ui/card";
import { Handout } from "@/app/ui/handout";
import { RichContent } from "@/app/ui/rich-content";
import type { LibraryItem } from "@/lib/library/kinds";
import { handoutOf, SLIDE_KINDS, type Slide } from "@/lib/made-notes";

// What's in the library's notes (docs/library-design.md §9), to read before
// adding them: every slide with its answer and teaching notes, then the
// handout as students get it.

export function NotesInside({ item, slides }: { item: LibraryItem; slides: Slide[] | null }) {
  if (!slides)
    return (
      <Card title="Slides">
        <p className="px-5 py-3 text-sm text-slate-700">We couldn’t load the slides. Reload the page to try again.</p>
      </Card>
    );
  return (
    <div className="space-y-5">
      <Card title="Slides" description="In your class they’re your own copy: change them, move them, take some out or add more. Underlined words are blanks on the handout.">
        <ol className="notes-inside divide-y divide-slate-300" data-testid="notes-inside">
          {slides.map((s, i) => (
            <li key={s.id} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 px-5 py-3" data-testid="library-slide">
              <span className="text-sm text-slate-600 tabular-nums">{i + 1}</span>
              <div className="min-w-0 space-y-2">
                <div>
                  {(s.kind !== "notes" || s.section !== slides[i - 1]?.section) && (
                    <p className="text-sm text-slate-600">{[s.section !== slides[i - 1]?.section && s.section, s.kind !== "notes" && SLIDE_KINDS.find((k) => k.id === s.kind)?.label].filter(Boolean).join(" · ")}</p>
                  )}
                  <h3 className="font-semibold text-navy">{s.title}</h3>
                </div>
                <RichContent html={s.html} files={{}} />
                {s.answer && (
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Answer</p>
                    <RichContent html={s.answer} files={{}} />
                  </div>
                )}
                {s.teaching && (
                  <p className="text-sm text-slate-600">
                    <b>Only you see this:</b> {s.teaching}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      </Card>
      <Card title="Handout" description="What students get. You choose when each period gets the answer key.">
        <details className="px-5 py-3" data-testid="library-handout">
          <summary className="cursor-pointer font-semibold text-brand-700">See the handout</summary>
          <div className="mt-3">
            <Handout title={item.name} parts={handoutOf(slides, false)} files={{}} answers={false} />
          </div>
        </details>
      </Card>
    </div>
  );
}
