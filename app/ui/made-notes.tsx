"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { inputClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Handout } from "@/app/ui/handout";
import { Message } from "@/app/ui/message";
import { useHold, useOpenWork, holdFor, type FieldSpec } from "@/app/ui/open-work";
import { RichContent } from "@/app/ui/rich-content";
import { SavedCheck, useAutosave, useReportSaving, type SaveResult } from "@/app/ui/save-status";
import { fromFileMap, useFileUploads, type FileUploads } from "@/app/ui/use-file-uploads";
import { useTransition } from "@/app/ui/use-transition";
import { changedParts, clashingParts, emptyHandout, followSlide, handoutOf, partWords, pickParts, SECTION_MAX, slideFacts, slideLines, slideName, SLIDE_KINDS, SLIDE_MAX_LENGTH, SLIDE_TITLE_MAX, SLIDES_MAX, TEACHING_MAX, type Slide, type SlideKind, type SlidePart } from "@/lib/made-notes";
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
  // Another page can change its title while this one changes its words.
  parts: true,
});

/** Changed here and somewhere else, to different things: it isn't saved until the teacher picks. */
type Clash = { parts: SlidePart[]; theirs: Slide };

export function MadeNotes({ courseId, noteId, title, deck, canEdit, give, given, notYet }: { courseId: string; noteId: string; title: string; deck: { slides: Slide[]; files: FileMap }; canEdit: boolean; give: ReactNode; given: string; notYet: string }) {
  const work = useOpenWork();
  const router = useRouter();
  // Every slide as it is on this page, with what's waiting to be saved.
  const [slides, setSlides] = useState<Slide[]>(() => deck.slides.map((s) => holdFor(work, specOf(s)).start));
  /** The same, for a save that ends after more was typed. */
  const here = useRef(slides);
  const show = (next: Slide[]) => {
    here.current = next;
    setSlides(next);
  };
  // Each slide as this page knows it to be saved. Only what differs from that is a change made here, so nobody else's is ever put back.
  const [atFirst] = useState<Record<string, Slide>>(() =>
    Object.fromEntries(
      deck.slides.map((s) => {
        const hold = holdFor(work, specOf(s));
        return [s.id, (hold.edit?.was as Slide | undefined) ?? hold.base];
      }),
    ),
  );
  const known = useRef(atFirst);
  /** What of `work.since` is in there already. */
  const seen = useRef<Record<string, Slide>>({});
  const [clashes, setClashes] = useState<Record<string, Clash>>({});
  /** Counts up when a slide's words come from somewhere else: its editors start over with them. */
  const [rounds, setRounds] = useState<Record<string, number>>({});
  const [chosen, setChosen] = useState(slides[0]?.id ?? "");
  const [fresh, setFresh] = useState<string | null>(null);
  const [view, setView] = useState<View>("slides");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const uploading = useFileUploads(deck.files);
  // With the pictures in what others saved since.
  const uploads = { ...uploading, files: { ...fromFileMap(deck.files), ...uploading.files } };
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

  /** Puts a slide on the page as it came from somewhere else. */
  const take = (next: Slide) => {
    const was = here.current.find((s) => s.id === next.id);
    if (!was) return;
    if (was.html !== next.html || was.answer !== next.answer) setRounds((r) => ({ ...r, [next.id]: (r[next.id] ?? 0) + 1 }));
    show(here.current.map((s) => (s.id === next.id ? next : s)));
  };
  const setClash = (id: string, clash: Clash | null) =>
    setClashes((all) => {
      const { [id]: had, ...rest } = all;
      return clash ? { ...rest, [id]: clash } : had ? rest : all;
    });
  /** One save at a time for a slide: away from it and back, its old editor may still be saving, and the next save counts from what that one saved. */
  const turns = useRef<Record<string, Promise<unknown>>>({});
  const save = (id: string): Promise<SaveResult> => {
    const mine = (turns.current[id] ?? Promise.resolve()).then(() => saveNow(id));
    turns.current[id] = mine.catch(() => {});
    return mine;
  };
  /** Saves what was changed on a slide here, while students can't open the notes. */
  const saveNow = async (id: string): Promise<SaveResult> => {
    // As it is now: something may have come from somewhere else since this save was asked for.
    const slide = here.current.find((s) => s.id === id);
    if (!slide) return;
    const was = known.current[slide.id];
    const parts = changedParts(was, slide);
    if (parts.length === 0) return setClash(slide.id, null);
    const change = pickParts(slide, parts);
    const r = await saveSlide(courseId, noteId, slide.id, change, pickParts(was, parts));
    const mine = here.current.find((s) => s.id === slide.id);
    if (!mine) return;
    // The teacher may have picked which to keep while this was on its way.
    const base = known.current[slide.id];
    if (r.now) {
      const next = followSlide(base, mine, r.now, r.error ? {} : change);
      known.current = { ...known.current, [slide.id]: next.known };
      if (changedParts(mine, next.mine).length > 0) take(next.mine);
    }
    if (r.stopped === "showing" && work) {
      // They opened while this page was up. What isn't saved waits for Save changes, like any change from now on.
      const both = r.now ? clashingParts(base, mine, r.now) : [];
      if (r.now && both.length > 0) setClash(slide.id, { parts: both, theirs: r.now });
      for (const s of here.current) if (changedParts(known.current[s.id], s).length > 0) holdFor({ ...work, holding: true }, specOf(s)).put(s, known.current[s.id]);
      router.refresh();
      return;
    }
    if (r.stopped === "clash" && r.now) {
      const both = clashingParts(base, mine, r.now);
      // Picked: that asked for its own save, which is next.
      if (both.length === 0) return base !== was ? undefined : { error: r.error, retry: true };
      setClash(slide.id, { parts: both, theirs: r.now });
    }
    if (r.error) return r;
    setClash(slide.id, null);
    seen.current[slide.id] = known.current[slide.id];
    work?.savedSince(`slide.${slide.id}`, known.current[slide.id]);
  };
  /** Both changed the same thing: the teacher picked. What's left of the change can be saved then. */
  const settle = (id: string, mine: boolean) => {
    const { parts, theirs } = clashes[id];
    known.current = { ...known.current, [id]: { ...known.current[id], ...pickParts(theirs, parts) } };
    const slide = here.current.find((s) => s.id === id)!;
    const next = mine ? slide : { ...slide, ...pickParts(theirs, parts) };
    take(next);
    setClash(id, null);
    return next;
  };
  // Save changes went through: the slides are as it saved them, with what others had changed.
  const since = work?.since;
  const edits = work?.edits;
  const afterSave = useRef<() => void>(() => {});
  useEffect(() => {
    afterSave.current = () => {
      for (const mine of here.current) {
        const now = since?.[`slide.${mine.id}`] as Slide | undefined;
        const was = known.current[mine.id];
        if (!now || now === seen.current[mine.id]) continue;
        seen.current[mine.id] = now;
        setClash(mine.id, null);
        known.current = { ...known.current, [mine.id]: now };
        // Typed again while it saved: that waits, and the rest follows.
        const next = edits?.some((e) => e.key === `slide.${mine.id}`) ? followSlide(was, mine, now).mine : now;
        if (changedParts(mine, next).length > 0) take(next);
      }
    };
  });
  useEffect(() => afterSave.current(), [since]);

  // Leaving asks first while one waits for the teacher to pick.
  useReportSaving(slides.some((s) => clashes[s.id]) ? "waiting" : "idle");

  const add = (kind: SlideKind) =>
    run(
      () => addSlide(courseId, noteId, kind, at + 2, slide?.section ?? ""),
      ({ id }) => {
        const made: Slide = { id: id!, kind, section: slide?.section ?? "", title: "", html: "", answer: "", onHandout: kind !== "activity", teaching: "" };
        known.current = { ...known.current, [made.id]: made };
        show(here.current.toSpliced(at + 1, 0, made));
        setChosen(made.id);
        setFresh(made.id);
      },
    );
  const move = (by: -1 | 1) => {
    const next = slides.toSpliced(at, 1).toSpliced(at + by, 0, slide);
    run(() => orderSlides(courseId, noteId, next.map((s) => s.id)), () => show(next.map((s) => here.current.find((x) => x.id === s.id) ?? s)));
  };
  const remove = async () => {
    if (!(await askConfirm({ message: `Remove slide ${at + 1}, “${slideName(slide)}”? It comes off the handout and answer key too, and can’t be brought back.`, action: "Remove" }))) return;
    run(
      () => removeSlide(courseId, noteId, slide.id),
      () => {
        work?.put(`slide.${slide.id}`, null);
        setClash(slide.id, null);
        const left = here.current.filter((s) => s.id !== slide.id);
        show(left);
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
        {notYet && view === "finished" && (
          <span className="text-sm text-slate-700" data-testid="notes-not-yet">
            {notYet}.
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
            {view === "student" ? "What students get. It makes itself from your slides, with a line where you made a blank." : "The handout with the words filled in. Students get it when you give it to them."}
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
                      <span className={`block ${s.id === slide.id ? "text-white" : "text-slate-600"}`}>{clashes[s.id] ? "Not saved: choose which to keep" : slideFacts(s)}</span>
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
                saved={deck.slides.find((s) => s.id === slide.id) ?? slide}
                slide={slide}
                sections={[...new Set(slides.map((s) => s.section).filter(Boolean))]}
                isNew={fresh === slide.id}
                uploads={uploads}
                known={() => known.current[slide.id]}
                round={rounds[slide.id] ?? 0}
                clash={clashes[slide.id]}
                files={files}
                save={(s) => save(s.id)}
                onChange={(part) => {
                  const next = { ...here.current.find((s) => s.id === slide.id)!, ...part };
                  show(here.current.map((s) => (s.id === next.id ? next : s)));
                  return next;
                }}
                onSettle={(mine) => settle(slide.id, mine)}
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
  saved,
  slide,
  sections,
  isNew,
  uploads,
  known,
  round,
  clash,
  files,
  save: saveIt,
  onChange,
  onSettle,
}: {
  /** As the server has it. */
  saved: Slide;
  slide: Slide;
  sections: string[];
  isNew: boolean;
  uploads: FileUploads;
  /** The slide as this page knows it to be saved. */
  known: () => Slide;
  /** Its words came from somewhere else: the editors start over. */
  round: number;
  clash: Clash | undefined;
  files: FileMap;
  save: (slide: Slide) => Promise<SaveResult>;
  /** Puts a change on the page. The slide after that. */
  onChange: (part: Partial<Slide>) => Slide;
  /** Keeps this page's version of what clashed, or takes the other. The slide after that. */
  onSettle: (mine: boolean) => Slide;
}) {
  const id = useId();
  const hold = useHold(specOf(saved));
  const work = useOpenWork();
  // `saveIt` says itself what's saved: what others changed comes with it.
  const save = useAutosave(saveIt, { delay: 900, hold: { ...hold, put: (v) => hold.put(v, known()), saved: () => {} } });
  const pick = (mine: boolean) => save.saveNow(onSettle(mine));
  const change = (part: Partial<Slide>) => save.schedule(onChange(part));
  const kind = SLIDE_KINDS.find((k) => k.id === slide.kind)!;
  const label = "mb-1 block text-sm font-semibold text-navy";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]" onBlur={() => save.saveNow()}>
      <div className="notes-slide-editor min-w-0 space-y-3">
        {clash && (
          <Message kind="warn" role="alert" testId="slide-clash">
            <p className="font-semibold">This slide’s {partWords(clash.parts)} changed somewhere else too, so yours isn’t saved yet.</p>
            <p className="mt-1">In another window, or by another teacher, it’s now:</p>
            <div className="mt-2 max-h-60 space-y-2 overflow-y-auto rounded-md border border-box bg-white p-3 text-slate-900" data-testid="slide-theirs">
              {clash.parts.map((p) =>
                p === "html" || p === "answer" ? <RichContent key={p} html={clash.theirs[p] || "<p>Nothing</p>"} files={files} /> : <p key={p} className="whitespace-pre-line">{p === "onHandout" ? (clash.theirs.onHandout ? "On the handout" : "Not on the handout") : clash.theirs[p] || "Nothing"}</p>,
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={smallSecondaryButtonClass} onClick={() => pick(true)}>
                Keep mine
              </button>
              <button type="button" className={smallSecondaryButtonClass} onClick={() => pick(false)}>
                Use the other one
              </button>
            </div>
          </Message>
        )}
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
          key={`words-${round}`}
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
          <FullEditor key={`answer-${round}`} level="full" label="Answer" value={slide.answer} onChange={(answer) => change({ answer })} placeholder="Covered until you press Next. Students get it with the answer key." maxLength={20_000} files={uploads} testId="slide-answer" />
        )}
        <div className="min-h-5">
          {!work?.holding && !clash && <SavedCheck state={save.state} error={save.error} />}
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
