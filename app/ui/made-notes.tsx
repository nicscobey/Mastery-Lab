"use client";

import { useId, useState, type ReactNode } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { inputClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Handout } from "@/app/ui/handout";
import { Message } from "@/app/ui/message";
import { useHold, useOpenWork, holdFor, type FieldSpec } from "@/app/ui/open-work";
import { RichContent } from "@/app/ui/rich-content";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useFileUploads, type FileUploads } from "@/app/ui/use-file-uploads";
import { useTransition } from "@/app/ui/use-transition";
import { emptyHandout, handoutOf, SECTION_MAX, slideFacts, slideLines, slideName, SLIDE_KINDS, SLIDE_MAX_LENGTH, SLIDE_TITLE_MAX, SLIDES_MAX, TEACHING_MAX, type Slide, type SlideKind } from "@/lib/made-notes";
import { addSlide, orderSlides, removeSlide, saveSlide, type NotesResult } from "@/lib/notes-actions";
import { printNotesPath } from "@/lib/paths";
import type { FileMap } from "@/lib/rich-render";

// Notes made here, on their teacher's page (docs/made-notes-design.md): the
// slides, and the handout and answer key that make themselves from them.
// While students can't open the notes a slide saves as it's typed; after
// that, changes wait for Save changes, so a word is never seen before it's a
// blank.

type View = "slides" | "student" | "finished";
const VIEWS: { id: View; label: string }[] = [
  { id: "slides", label: "Slides" },
  { id: "student", label: "Handout" },
  { id: "finished", label: "Answer key" },
];

const specOf = (saved: Slide): FieldSpec<Slide> => ({
  key: `slide.${saved.id}`,
  op: "slide",
  saved,
  send: (v) => v,
  read: (sent) => sent as Slide,
  lines: slideLines,
});

export function MadeNotes({ courseId, noteId, title, deck, canEdit, give, given }: { courseId: string; noteId: string; title: string; deck: { slides: Slide[]; files: FileMap }; canEdit: boolean; give: ReactNode; given: string }) {
  const work = useOpenWork();
  // Every slide as it is on this page, with what's waiting to be saved.
  const [slides, setSlides] = useState<Slide[]>(() => deck.slides.map((s) => holdFor(work, specOf(s)).start));
  const [chosen, setChosen] = useState(slides[0]?.id ?? "");
  const [fresh, setFresh] = useState<string | null>(null);
  const [view, setView] = useState<View>("slides");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const uploads = useFileUploads(deck.files);
  const files: FileMap = Object.fromEntries(Object.entries(uploads.files).map(([id, f]) => [id, { url: f.url ?? null, downloadUrl: deck.files[id]?.downloadUrl ?? null, name: f.name, bytes: f.bytes, mime: f.mime }]));
  const at = Math.max(0, slides.findIndex((s) => s.id === chosen));
  const slide = slides[at];

  const run = (action: () => Promise<NotesResult>, done: (r: NotesResult) => void) =>
    start(async () => {
      setError(null);
      const r = await action();
      if (r.error) return setError(r.error);
      work?.touched();
      done(r);
    });
  const add = (kind: SlideKind) =>
    run(
      () => addSlide(courseId, noteId, kind, at + 2, slide?.section ?? ""),
      ({ id }) => {
        const made: Slide = { id: id!, kind, section: slide?.section ?? "", title: "", html: "", answer: "", onHandout: kind !== "activity", teaching: "" };
        setSlides((all) => all.toSpliced(at + 1, 0, made));
        setChosen(made.id);
        setFresh(made.id);
      },
    );
  const move = (by: -1 | 1) => {
    const next = slides.toSpliced(at, 1).toSpliced(at + by, 0, slide);
    run(() => orderSlides(courseId, noteId, next.map((s) => s.id)), () => setSlides(next));
  };
  const remove = async () => {
    if (!(await askConfirm({ message: `Remove slide ${at + 1}, “${slideName(slide)}”? It comes off the handout and answer key too, and can’t be brought back.`, action: "Remove" }))) return;
    run(
      () => removeSlide(courseId, noteId, slide.id),
      () => {
        work?.put(`slide.${slide.id}`, null);
        const left = slides.filter((s) => s.id !== slide.id);
        setSlides(left);
        setChosen(left[Math.min(at, left.length - 1)].id);
      },
    );
  };

  const printing = (part: View) => (
    <a href={printNotesPath(noteId, part)} target="_blank" rel="noopener noreferrer" className={smallSecondaryButtonClass} data-testid="made-print">
      Print<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
  const page = view === "slides" ? [] : handoutOf(slides, view === "finished");

  return (
    <section aria-label="Slides, handout and answer key" className="space-y-3" data-testid="made-notes">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Show" className="segments">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className="segment" aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        {printing(view)}
        {view === "finished" && give}
        {given && view === "finished" && (
          <span className="text-sm font-semibold text-navy" data-testid="notes-given">
            {given}.
          </span>
        )}
      </div>
      {error && (
        <Message kind="bad" role="alert">
          <p>{error}</p>
        </Message>
      )}
      {view !== "slides" ? (
        <>
          <p className="text-sm text-slate-600">
            {view === "student" ? "What students get. It makes itself from your slides, with a line where you made a blank." : "The handout with the words filled in. Students get it when you give it to their period."}
          </p>
          {emptyHandout(page) ? <p className="empty-state px-5 py-6 text-sm">Nothing here yet. Write a slide, and it shows here.</p> : <Handout title={title} parts={page} files={files} answers={view === "finished"} />}
        </>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div className="panel overflow-hidden">
            <ol className="max-h-64 divide-y divide-slate-200 overflow-y-auto lg:max-h-[70vh]" data-testid="slide-list">
              {slides.map((s, i) => (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-current={s.id === slide.id ? "true" : undefined}
                    onClick={() => (setFresh(null), setChosen(s.id))}
                    className={`flex min-h-11 w-full items-start gap-2.5 px-3 py-2 text-left text-sm ${s.id === slide.id ? "bg-navy text-white" : "hover:bg-slate-50"}`}
                  >
                    <span className="w-5 shrink-0 text-right">{i + 1}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold [overflow-wrap:anywhere]">{slideName(s)}</span>
                      <span className={`block ${s.id === slide.id ? "text-white" : "text-slate-600"}`}>{slideFacts(s)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            {canEdit && slides.length < SLIDES_MAX && (
              <fieldset disabled={pending} className="border-t border-slate-300 p-3">
                <legend className="float-left mb-1.5 text-sm font-bold text-navy">Add a slide</legend>
                <div className="clear-both flex flex-wrap gap-2">
                  {SLIDE_KINDS.map((k) => (
                    <button key={k.id} type="button" title={k.about} className={smallSecondaryButtonClass} onClick={() => add(k.id)}>
                      {k.label}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          {canEdit ? (
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-lg font-bold text-navy" data-testid="slide-heading">
                  Slide {at + 1} of {slides.length}
                </h2>
                <button type="button" className="icon-button" aria-label="Move this slide up" disabled={at === 0 || pending} onClick={() => move(-1)}>
                  ↑
                </button>
                <button type="button" className="icon-button" aria-label="Move this slide down" disabled={at === slides.length - 1 || pending} onClick={() => move(1)}>
                  ↓
                </button>
                {slides.length > 1 && (
                  <button type="button" className="btn btn-small btn-remove" disabled={pending} onClick={() => void remove()}>
                    Remove<span className="sr-only"> this slide</span>
                  </button>
                )}
              </div>
              <SlideEditor
                key={slide.id}
                courseId={courseId}
                noteId={noteId}
                saved={deck.slides.find((s) => s.id === slide.id) ?? slide}
                slide={slide}
                sections={[...new Set(slides.map((s) => s.section).filter(Boolean))]}
                isNew={fresh === slide.id}
                uploads={uploads}
                onChange={(next) => setSlides((all) => all.map((s) => (s.id === next.id ? next : s)))}
              />
            </div>
          ) : (
            <div className="panel notes-slide-editor min-w-0 space-y-3 p-5">
              <h2 className="text-lg font-bold text-navy">{slide.title || `Slide ${at + 1}`}</h2>
              <RichContent html={slide.html} files={files} />
              {slide.answer && (
                <div className="handout-answer">
                  <p className="font-bold">Answer</p>
                  <RichContent html={slide.answer} files={files} />
                </div>
              )}
              {slide.teaching && <p className="text-sm whitespace-pre-line">Teaching notes: {slide.teaching}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function SlideEditor({
  courseId,
  noteId,
  saved,
  slide,
  sections,
  isNew,
  uploads,
  onChange,
}: {
  courseId: string;
  noteId: string;
  /** As the server has it. */
  saved: Slide;
  slide: Slide;
  sections: string[];
  isNew: boolean;
  uploads: FileUploads;
  onChange: (next: Slide) => void;
}) {
  const id = useId();
  const hold = useHold(specOf(saved));
  const save = useAutosave((s: Slide) => saveSlide(courseId, noteId, s.id, s), { delay: 900, hold });
  const change = (part: Partial<Slide>) => {
    const next = { ...slide, ...part };
    onChange(next);
    save.schedule(next);
  };
  const kind = SLIDE_KINDS.find((k) => k.id === slide.kind)!;
  const label = "mb-1 block text-sm font-semibold text-navy";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]" onBlur={() => save.saveNow()}>
      <div className="notes-slide-editor min-w-0 space-y-3">
        <div>
          <label htmlFor={`${id}-title`} className={label}>
            {slide.kind === "question" ? "Question" : "Title"}
          </label>
          <input
            id={`${id}-title`}
            value={slide.title}
            maxLength={SLIDE_TITLE_MAX}
            onChange={(e) => change({ title: e.target.value })}
            autoFocus={isNew}
            placeholder={slide.kind === "notes" ? "On the handout, this is beside the notes. A question works well: What is a tissue?" : undefined}
            className={`${inputClass} font-semibold`}
            data-testid="slide-title"
          />
        </div>
        <FullEditor
          level="full"
          label={slide.kind === "question" ? "More about it (if you need it)" : slide.kind === "activity" ? "What to do" : "Notes"}
          value={slide.html}
          onChange={(html) => change({ html })}
          placeholder={slide.kind === "notes" ? "Write your notes. Click a word, then press Make a blank." : ""}
          maxLength={SLIDE_MAX_LENGTH - 5_000}
          files={uploads}
          fills
          testId="slide-words"
        />
        {slide.kind === "question" && (
          <FullEditor level="full" label="Answer" value={slide.answer} onChange={(answer) => change({ answer })} placeholder="Covered until you press Next. Students get it with the answer key." maxLength={20_000} files={uploads} testId="slide-answer" />
        )}
        <div className="min-h-5">
          <SavedCheck state={save.state} error={save.error} />
        </div>
      </div>
      <div className="panel space-y-4 p-4 text-sm">
        <p>
          <b className="block text-navy">{kind.label}</b>
          <span className="text-slate-600">{kind.about}</span>
        </p>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 font-semibold text-navy">
          <input type="checkbox" checked={slide.onHandout} onChange={(e) => change({ onHandout: e.target.checked })} data-testid="slide-on-handout" />
          On the handout
        </label>
        <div>
          <label htmlFor={`${id}-section`} className={label}>
            Section
          </label>
          <input id={`${id}-section`} list={`${id}-sections`} value={slide.section} maxLength={SECTION_MAX} onChange={(e) => change({ section: e.target.value })} aria-describedby={`${id}-section-help`} className={inputClass} data-testid="slide-section" />
          <datalist id={`${id}-sections`}>
            {sections.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <p id={`${id}-section-help`} className="mt-1 text-slate-600">
            A heading on the handout. Slides in a row with the same one go under it together.
          </p>
        </div>
        <div>
          <label htmlFor={`${id}-teaching`} className={label}>
            Teaching notes
          </label>
          <textarea id={`${id}-teaching`} rows={5} value={slide.teaching} maxLength={TEACHING_MAX} onChange={(e) => change({ teaching: e.target.value })} aria-describedby={`${id}-teaching-help`} className={inputClass} data-testid="slide-teaching" />
          <p id={`${id}-teaching-help`} className="mt-1 text-slate-600">
            Students never get these.
          </p>
        </div>
      </div>
    </div>
  );
}
