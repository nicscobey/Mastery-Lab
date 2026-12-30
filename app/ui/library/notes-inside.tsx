"use client";

import { useMemo, useState } from "react";
import { Card } from "@/app/ui/card";
import { NotesPages, PageStrip, SlideStrip } from "@/app/ui/notes-pages";
import { NotesView, usePlaces, WhenNear } from "@/app/ui/notes-view";
import { SlidePicture } from "@/app/ui/slide-view";
import type { LibraryItem } from "@/lib/library/kinds";
import { handoutOf, type Slide } from "@/lib/made-notes";
import type { FileMap } from "@/lib/rich-render";

// What's in the library's notes (docs/library-design.md §9), to look through
// before adding them: the same view as in a class, with nothing to change.

type View = "slides" | "student" | "finished";
const VIEWS = [
  { id: "slides", label: "Slides" },
  { id: "student", label: "Handout" },
  { id: "finished", label: "Answer key" },
];
const NO_FILES: FileMap = {};

export function NotesInside({ item, slides }: { item: LibraryItem; slides: Slide[] | null }) {
  if (!slides)
    return (
      <Card title="Slides">
        <p className="px-5 py-3 text-sm text-slate-700">We couldn’t load the slides. Reload the page to try again.</p>
      </Card>
    );
  return <Inside title={item.name} slides={slides} />;
}

function Inside({ title, slides }: { title: string; slides: Slide[] }) {
  const [view, setView] = useState<View>("slides");
  const [empty, setEmpty] = useState(false);
  const [pages, setPages] = useState(1);
  const places = usePlaces();
  const answers = view === "finished";
  const page = useMemo(() => ({ title, parts: handoutOf(slides, answers), files: NO_FILES, answers }), [title, slides, answers]);
  return (
    <NotesView
      testId="notes-inside"
      label="Slides, handout and answer key"
      views={VIEWS}
      view={view}
      onView={(v) => {
        setView(v as View);
        places.restart();
      }}
      places={places}
      noun={view === "slides" ? "Slide" : "Page"}
      count={view === "slides" ? slides.length : pages}
      tools={
        view === "slides" && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-navy max-sm:hidden">
            <input type="checkbox" className="size-5" checked={empty} onChange={(e) => setEmpty(e.target.checked)} />
            Show blanks empty
          </label>
        )
      }
      strip={view === "slides" ? <SlideStrip slides={slides} files={NO_FILES} notes={title} empty={empty} places={places} /> : <PageStrip {...page} places={places} />}
    >
      <p className="mb-4 text-sm text-slate-700">
        {view === "slides" ? "In your class these are your own copy: change them, move them, take some out or add more." : answers ? "The handout with the words filled in. You choose when each period gets it." : "What students get, with a line for every word to fill in."}
      </p>
      {view === "slides" ? (
        <ol className="space-y-8">
          {slides.map((s, i) => (
            <li key={s.id} data-place data-testid="library-slide">
              <div className="slide-frame" data-here={i === places.at || undefined}>
                <WhenNear className="aspect-[1280/727]">
                  <SlidePicture slide={s} files={NO_FILES} notes={title} empty={empty} />
                </WhenNear>
              </div>
              {s.teaching && (
                <p className="mt-2 text-sm whitespace-pre-line text-slate-700">
                  <b className="text-navy">Teaching notes:</b> {s.teaching}
                </p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <NotesPages
          key={view}
          {...page}
          slides={slides}
          onPages={setPages}
          verb="See"
          onSlide={(i) => {
            setView("slides");
            places.goTo(i, true);
          }}
        />
      )}
    </NotesView>
  );
}
