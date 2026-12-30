"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { NotesPages, PageStrip, SlideStrip } from "@/app/ui/notes-pages";
import { NotesView, usePlaces, WhenNear, type NotesViewChoice } from "@/app/ui/notes-view";
import { holdFor, useOpenWork, type FieldSpec } from "@/app/ui/open-work";
import { useReportSaving, type SaveResult } from "@/app/ui/save-status";
import { SlideBlock, type Clash } from "@/app/ui/slide-editor";
import { SlidePicture } from "@/app/ui/slide-view";
import { fromFileMap, useFileUploads } from "@/app/ui/use-file-uploads";
import { useTransition } from "@/app/ui/use-transition";
import { changedParts, clashingParts, emptyHandout, followSlide, handoutOf, pickParts, slideLines, slideName, SLIDE_KINDS, SLIDES_MAX, type Slide, type SlideKind } from "@/lib/made-notes";
import { addSlide, orderSlides, removeSlide, saveSlide, type NotesResult } from "@/lib/notes-actions";
import { printNotesPath } from "@/lib/paths";
import type { FileMap } from "@/lib/rich-render";

// Notes made here, on their teacher's page (docs/made-notes-design.md): every
// slide as it looks in class, and the handout and answer key that make
// themselves from them, as the pages they print on. While students can't open
// the notes a slide saves as it's typed; after that, changes wait for Save
// changes, so a word is never seen before it's a blank.

export type NotesViewId = "slides" | "student" | "finished" | "videos";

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

type Props = {
  courseId: string;
  noteId: string;
  title: string;
  deck: { slides: Slide[]; files: FileMap };
  canEdit: boolean;
  view: NotesViewId;
  onView: (view: NotesViewId) => void;
  views: NotesViewChoice[];
  /** What's in a view that isn't made here: the teacher's own page, or the videos. */
  own: Partial<Record<NotesViewId, ReactNode>>;
  /** Over the answer key: who has it, and giving it. */
  give: ReactNode;
  /** Puts the teacher's own page in for the one made here. */
  onOwn: (part: "student" | "finished") => void;
};

export function MadeNotes({ courseId, noteId, title, deck, canEdit, view, onView, views, own, give, onOwn }: Props) {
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
  /** The slide being typed on. Notes with nothing in them yet open ready to type. */
  const [open, setOpen] = useState<string | null>(() => (canEdit && slides.length === 1 && !slides[0].title && !slides[0].html ? slides[0].id : null));
  const [fresh, setFresh] = useState<string | null>(open);
  const [empty, setEmpty] = useState(false);
  const [pages, setPages] = useState(1);
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const sectionsId = useId();
  const close = () => setOpen(null);
  const places = usePlaces(close);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const uploading = useFileUploads(deck.files);
  // With the pictures in what others saved since.
  const uploads = useMemo(() => ({ ...uploading, files: { ...fromFileMap(deck.files), ...uploading.files } }), [deck.files, uploading]);
  // The same object until a file comes, so a picture of a slide isn't drawn again for nothing.
  const files: FileMap = useMemo(
    () => Object.fromEntries(Object.entries({ ...fromFileMap(deck.files), ...uploading.files }).map(([id, f]) => [id, { url: f.url ?? null, downloadUrl: deck.files[id]?.downloadUrl ?? null, name: f.name, bytes: f.bytes, mime: f.mime }])),
    [deck.files, uploading.files],
  );
  const at = Math.min(places.at, slides.length - 1);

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

  const edit = (i: number) => {
    setOpen(slides[i].id);
    setFresh(null);
    places.goTo(i);
  };
  const add = (kind: SlideKind, after: number) =>
    run(
      () => addSlide(courseId, noteId, kind, after + 2, slides[after]?.section ?? ""),
      ({ id }) => {
        const made: Slide = { id: id!, kind, section: slides[after]?.section ?? "", title: "", html: "", answer: "", onHandout: kind !== "activity", teaching: "" };
        known.current = { ...known.current, [made.id]: made };
        show(here.current.toSpliced(after + 1, 0, made));
        setOpen(made.id);
        setFresh(made.id);
        places.goTo(after + 1);
      },
    );
  const move = (from: number, to: number) => {
    const next = slides.toSpliced(from, 1).toSpliced(to, 0, slides[from]);
    run(
      () => orderSlides(courseId, noteId, next.map((s) => s.id)),
      () => {
        show(next.map((s) => here.current.find((x) => x.id === s.id) ?? s));
        places.goTo(to, true);
      },
    );
  };
  const remove = async (i: number) => {
    const slide = slides[i];
    if (!(await askConfirm({ message: `Remove slide ${i + 1}, “${slideName(slide)}”? It comes off the handout and answer key too, and can’t be brought back.`, action: "Remove" }))) return;
    run(
      () => removeSlide(courseId, noteId, slide.id),
      () => {
        work?.put(`slide.${slide.id}`, null);
        setClash(slide.id, null);
        const left = here.current.filter((s) => s.id !== slide.id);
        show(left);
        if (open === slide.id) close();
        places.goTo(Math.min(i, left.length - 1), true);
      },
    );
  };

  const part = view === "student" || view === "finished" ? view : null;
  const made = view === "slides" || (part !== null && !own[part]);
  const answers = part === "finished";
  const page = useMemo(() => (part && made ? handoutOf(slides, answers) : []), [part, made, slides, answers]);
  const paper = part && made && !emptyHandout(page) ? { title, parts: page, files, answers } : null;
  const go = (next: string) => {
    close();
    onView(next as NotesViewId);
    places.restart();
  };
  const editing = view === "slides" && open !== null;

  return (
    <NotesView
      testId="made-notes"
      label="Slides, handout and answer key"
      views={views}
      view={view}
      onView={go}
      places={places}
      noun={view === "slides" ? "Slide" : "Page"}
      count={view === "slides" ? slides.length : paper ? pages : 0}
      tools={
        <>
          {made && (
            <a href={printNotesPath(noteId, part ?? "slides")} target="_blank" rel="noopener noreferrer" className={smallSecondaryButtonClass} data-testid="made-print">
              Print<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          {view === "slides" && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-navy max-sm:hidden">
              <input type="checkbox" className="size-5" checked={empty} onChange={(e) => setEmpty(e.target.checked)} data-testid="blanks-empty" />
              Show blanks empty
            </label>
          )}
        </>
      }
      under={
        <div className={editing ? "flex items-end gap-2 border-t border-slate-200 py-1 max-sm:hidden" : "hidden"}>
          <div ref={setTools} className="slide-tools min-w-0 flex-1" />
          <button type="button" className="btn btn-main btn-small mb-1" onClick={close} data-testid="slide-done">
            Done
          </button>
        </div>
      }
      strip={view === "slides" ? <SlideStrip slides={slides} files={files} notes={title} empty={empty} places={places} note={(s) => (clashes[s.id] ? "Not saved: choose which to keep" : s.onHandout ? null : "Not on the handout")} /> : paper ? <PageStrip {...paper} places={places} /> : undefined}
    >
      {error && (
        <Message kind="bad" role="alert" className="mb-3">
          <p>{error}</p>
        </Message>
      )}
      {view === "slides" ? (
        <>
          <datalist id={sectionsId}>
            {[...new Set(slides.map((s) => s.section).filter(Boolean))].map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <ol className="space-y-8" data-testid="slides">
            {slides.map((slide, i) =>
              canEdit ? (
                <SlideBlock
                  key={slide.id}
                  spec={specOf(deck.slides.find((s) => s.id === slide.id) ?? slide)}
                  slide={slide}
                  index={i}
                  count={slides.length}
                  here={i === at}
                  editing={open === slide.id}
                  isNew={fresh === slide.id}
                  notes={title}
                  empty={empty}
                  sectionsId={sectionsId}
                  uploads={uploads}
                  files={files}
                  tools={tools}
                  pending={pending}
                  known={() => known.current[slide.id]}
                  round={rounds[slide.id] ?? 0}
                  clash={clashes[slide.id]}
                  save={() => save(slide.id)}
                  onChange={(change) => {
                    const next = { ...here.current.find((s) => s.id === slide.id)!, ...change };
                    show(here.current.map((s) => (s.id === next.id ? next : s)));
                    return next;
                  }}
                  onSettle={(mine) => settle(slide.id, mine)}
                  onEdit={() => edit(i)}
                  onDone={close}
                  onMove={(to) => move(i, to)}
                  onRemove={() => void remove(i)}
                  onAdd={(kind) => add(kind, i)}
                />
              ) : (
                <li key={slide.id} data-place data-testid="slide" className="space-y-2">
                  <div className="slide-frame" data-here={i === at || undefined}>
                    <WhenNear className="aspect-[1280/727]">
                      <SlidePicture slide={slide} files={files} notes={title} empty={empty} />
                    </WhenNear>
                  </div>
                  {slide.teaching && <p className="text-sm whitespace-pre-line">Teaching notes: {slide.teaching}</p>}
                </li>
              ),
            )}
          </ol>
          <div className="h-8" />
          {canEdit && slides.length < SLIDES_MAX && (
            <fieldset disabled={pending} className="panel p-4">
              <legend className="float-left mb-2 font-bold text-navy">Add a slide at the end</legend>
              <div className="clear-both flex flex-wrap gap-2">
                {SLIDE_KINDS.map((k) => (
                  <button key={k.id} type="button" title={k.about} className={smallSecondaryButtonClass} onClick={() => add(k.id, slides.length - 1)}>
                    {k.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </>
      ) : part && made ? (
        <>
          <div className="mx-auto mb-4 flex max-w-[816px] flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <p className="min-w-60 flex-1 text-slate-700">{answers ? "The handout with the words filled in. Students get it when you give it to them." : "What students get. It makes itself from your slides, with a line where you made a blank."}</p>
            {answers && give}
            {canEdit && (
              <button type="button" className={smallSecondaryButtonClass} onClick={() => onOwn(part)} data-testid="use-own">
                Use my own page instead
              </button>
            )}
          </div>
          {paper ? (
            <NotesPages
              key={part}
              {...paper}
              slides={slides}
              onPages={setPages}
              verb={canEdit ? "Change this on" : "See"}
              onSlide={(i) => {
                onView("slides");
                if (canEdit) edit(i);
                else places.goTo(i, true);
              }}
            />
          ) : (
            <p className="empty-state px-5 py-6 text-sm">Nothing here yet. Write a slide, and it shows here.</p>
          )}
        </>
      ) : (
        own[view]
      )}
    </NotesView>
  );
}
