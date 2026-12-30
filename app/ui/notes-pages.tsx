"use client";

import { Handout } from "@/app/ui/handout";
import { WhenNear, Thumb, type Places } from "@/app/ui/notes-view";
import { PaperPages } from "@/app/ui/paper-pages";
import { SlidePicture } from "@/app/ui/slide-view";
import { slideName, type HandoutPart, type Slide } from "@/lib/made-notes";
import type { FileMap } from "@/lib/rich-render";

// What goes in the notes' view (app/ui/notes-view.tsx): the small pictures of
// the slides and of the pages, and the handout or answer key as pages.

export function SlideStrip({ slides, files, notes, empty, places, note }: { slides: Slide[]; files: FileMap; notes: string; empty: boolean; places: Places; /** Something about one slide, under its name. */ note?: (s: Slide) => string | null }) {
  return (
    <ol className="space-y-3" data-testid="slide-list">
      {slides.map((s, i) => (
        <li key={s.id}>
          <Thumb
            here={i === places.at}
            label={`Slide ${i + 1}: ${slideName(s)}`}
            caption={
              <>
                {i + 1}. {slideName(s)}
                {note?.(s) && <span className="block font-semibold text-[#573a00]">{note(s)}</span>}
              </>
            }
            onGo={() => (places.onMove?.(), places.goTo(i))}
          >
            <WhenNear className="aspect-[1280/727]">
              <SlidePicture slide={s} files={files} notes={notes} empty={empty} still />
            </WhenNear>
          </Thumb>
        </li>
      ))}
    </ol>
  );
}

type Pages = { title: string; parts: HandoutPart[]; files: FileMap; answers: boolean };

export function PageStrip({ places, ...page }: Pages & { places: Places }) {
  return (
    <div className="pb-7" data-testid="page-list">
      <PaperPages
        still
        gap={230}
        over={(i, count) => (
          <button type="button" className="notes-thumb-page" data-thumb aria-label={`Page ${i + 1} of ${count}`} aria-current={i === places.at ? "true" : undefined} onClick={() => places.goTo(i)}>
            <span aria-hidden="true">Page {i + 1}</span>
          </button>
        )}
      >
        <Handout {...page} print testId="handout-small" />
      </PaperPages>
    </div>
  );
}

/** `onSlide`: a row goes to the slide it's from. `verb`: "Change this on" slide 3. */
export function NotesPages({ slides, onPages, onSlide, verb, ...page }: Pages & { slides: Slide[]; onPages: (count: number) => void; onSlide: (index: number) => void; verb: string }) {
  return (
    <div className="mx-auto max-w-[816px]">
      <PaperPages onPages={onPages}>
        <Handout
          {...page}
          print
          onRow={(id) => {
            const i = slides.findIndex((s) => s.id === id);
            return (
              <button type="button" className="handout-go" onClick={() => onSlide(i)} data-testid="handout-go">
                <span>
                  {verb} slide {i + 1}
                </span>
              </button>
            );
          }}
        />
      </PaperPages>
    </div>
  );
}
