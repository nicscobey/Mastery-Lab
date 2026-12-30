"use client";

import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { inputClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { MenuLine, MenuWords } from "@/app/ui/menu";
import { Message } from "@/app/ui/message";
import { WhenNear } from "@/app/ui/notes-view";
import { useHold, useOpenWork, type FieldSpec } from "@/app/ui/open-work";
import { RichContent } from "@/app/ui/rich-content";
import { SavedCheck, useAutosave, type SaveResult } from "@/app/ui/save-status";
import { fitSlide, keepFitted, SlidePicture, SLIDE_WIDTH } from "@/app/ui/slide-view";
import type { FileUploads } from "@/app/ui/use-file-uploads";
import { partWords, SECTION_MAX, SLIDE_KINDS, SLIDES_MAX, SLIDE_MAX_LENGTH, SLIDE_TITLE_MAX, TEACHING_MAX, type Slide, type SlideKind, type SlidePart } from "@/lib/made-notes";
import type { FileMap } from "@/lib/rich-render";

// One slide on its teacher's page (docs/made-notes-design.md §1): as it looks
// in class, and typed on right there. What isn't on the slide itself, such as
// its teaching notes, is under it.

/** Changed here and somewhere else, to different things: it isn't saved until the teacher picks. */
export type Clash = { parts: SlidePart[]; theirs: Slide };

/** Room to type on the slide itself. Less than this, such as a phone: a form. */
const ROOM = 640;

export type SlideBlockProps = {
  spec: FieldSpec<Slide>;
  slide: Slide;
  index: number;
  count: number;
  /** The slide the teacher is at. */
  here: boolean;
  /** Being typed on. */
  editing: boolean;
  isNew: boolean;
  notes: string;
  /** Its picture has its blanks empty. */
  empty: boolean;
  /** Every section there is, to pick again. */
  sectionsId: string;
  uploads: FileUploads;
  files: FileMap;
  /** Where the formatting goes, in the bar that stays put. */
  tools: HTMLElement | null;
  pending: boolean;
  /** The slide as this page knows it to be saved. */
  known: () => Slide;
  /** Its words came from somewhere else: the editors start over. */
  round: number;
  clash: Clash | undefined;
  save: () => Promise<SaveResult>;
  /** Puts a change on the page. The slide after that. */
  onChange: (part: Partial<Slide>) => Slide;
  /** Keeps this page's version of what clashed, or takes the other. The slide after that. */
  onSettle: (mine: boolean) => Slide;
  onEdit: () => void;
  onDone: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onAdd: (kind: SlideKind) => void;
};

export function SlideBlock({ spec, slide, index, count, here, editing, isNew, notes, empty, sectionsId, uploads, files, tools, pending, known, round, clash, save: saveIt, onChange, onSettle, onEdit, onDone, onMove, onRemove, onAdd }: SlideBlockProps) {
  const id = useId();
  const hold = useHold(spec);
  const work = useOpenWork();
  // `saveIt` says itself what's saved: what others changed comes with it.
  const save = useAutosave<Slide>(saveIt, { delay: 900, hold: { ...hold, put: (v) => hold.put(v, known()), saved: () => {} } });
  const pick = (mine: boolean) => save.saveNow(onSettle(mine));
  const change = (part: Partial<Slide>) => save.schedule(onChange(part));
  const changeButton = useRef<HTMLButtonElement>(null);
  const done = () => {
    save.saveNow();
    onDone();
    // After the slide is a picture again.
    window.setTimeout(() => changeButton.current?.focus({ preventScroll: true }), 0);
  };
  const moves: [string, number][] = [
    ["Move up one", index - 1],
    ["Move down one", index + 1],
    ["Move to the start", 0],
    ["Move to the end", count - 1],
  ];
  return (
    <li data-place data-testid="slide" className="space-y-2" onBlur={() => save.saveNow()}>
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
      <div
        className="slide-frame"
        data-here={here || undefined}
        title={editing ? undefined : "Double-click to change this slide"}
        onDoubleClick={editing ? undefined : onEdit}
        onKeyDown={(e) => {
          // From the slide itself, not from the formatting in the bar, which has menus of its own to close.
          if (!editing || e.key !== "Escape" || !(e.target instanceof Node && e.currentTarget.contains(e.target))) return;
          e.preventDefault();
          done();
        }}
      >
        {editing ? (
          <Typing slide={slide} isNew={isNew} notes={notes} sectionsId={sectionsId} uploads={uploads} tools={tools} round={round} change={change} />
        ) : (
          <WhenNear className="aspect-[1280/727]">
            <SlidePicture slide={slide} files={files} notes={notes} empty={empty} />
          </WhenNear>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-bold text-navy max-sm:w-full" data-testid="slide-heading">
          Slide {index + 1} of {count}
        </h2>
        <span className="min-w-5">{!work?.holding && !clash && <SavedCheck state={save.state} error={save.error} />}</span>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-navy sm:ml-auto">
          <input type="checkbox" className="size-5" checked={slide.onHandout} onChange={(e) => change({ onHandout: e.target.checked })} data-testid="slide-on-handout" />
          On the handout
        </label>
        <button ref={changeButton} type="button" className={smallSecondaryButtonClass} onClick={editing ? done : onEdit} data-testid="slide-change">
          {editing ? "Done" : "Change this slide"}
        </button>
        {count < SLIDES_MAX && (
          <SmallMenu label="Add after" name={`Add a slide after slide ${index + 1}`} testId="slide-add">
            {SLIDE_KINDS.map((k) => (
              <button key={k.id} type="button" className="menu-item" disabled={pending} onClick={() => onAdd(k.id)}>
                <MenuWords label={k.label} hint={k.about} />
              </button>
            ))}
          </SmallMenu>
        )}
        {count > 1 && (
          <>
            <SmallMenu label="Move" name={`Move slide ${index + 1}`} testId="slide-move">
              {moves.map(([label, to], i) => (
                <div key={label} className="contents">
                  {i === 2 && <MenuLine />}
                  <button type="button" className="menu-item" disabled={pending || to < 0 || to >= count || to === index} onClick={() => onMove(to)}>
                    {label}
                  </button>
                </div>
              ))}
            </SmallMenu>
            <button type="button" className="btn btn-small btn-remove" disabled={pending} onClick={onRemove}>
              Remove<span className="sr-only"> slide {index + 1}</span>
            </button>
          </>
        )}
      </div>
      <div>
        <label htmlFor={`${id}-teaching`} className="text-sm font-semibold text-navy">
          Teaching notes <span className="font-normal text-slate-600">Only teachers see these.</span>
        </label>
        <textarea
          id={`${id}-teaching`}
          rows={Math.min(8, Math.max(1, slide.teaching.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 110)), 0)))}
          value={slide.teaching}
          maxLength={TEACHING_MAX}
          onChange={(e) => change({ teaching: e.target.value })}
          className={`${inputClass} mt-1`}
          data-testid="slide-teaching"
        />
      </div>
    </li>
  );
}

/** A small button with a menu under it, which closes once something in it is pressed. */
function SmallMenu({ label, name, testId, children }: { label: string; name: string; testId: string; children: ReactNode }) {
  return (
    <details className="relative" data-testid={testId}>
      <summary className={`${smallSecondaryButtonClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-label={name}>
        {label} <span aria-hidden="true">▾</span>
      </summary>
      <div
        className="menu menu-sheet paper absolute right-0 z-10 mt-1 flex w-64 flex-col items-stretch"
        onClick={(e) => {
          const menu = e.currentTarget.parentElement as HTMLDetailsElement;
          if (e.target instanceof Element && e.target.closest(".menu-item")) menu.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

/** The slide with a cursor in it: the same letters in the same places as in class. */
function Typing({ slide, isNew, notes, sectionsId, uploads, tools, round, change }: { slide: Slide; isNew: boolean; notes: string; sectionsId: string; uploads: FileUploads; tools: HTMLElement | null; round: number; change: (part: Partial<Slide>) => void }) {
  const id = useId();
  const page = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState<boolean | null>(null);
  /** Whose formatting is in the bar: the box last typed in. */
  const [using, setUsing] = useState<"html" | "answer">("html");
  useLayoutEffect(() => setRoomy((outer.current?.clientWidth ?? 0) >= ROOM), []);

  const fit = useCallback(() => page.current && fitSlide(page.current, page.current.clientWidth / SLIDE_WIDTH), []);
  useLayoutEffect(() => {
    if (roomy && page.current) return keepFitted(page.current, fit);
  }, [roomy, fit]);
  useEffect(() => {
    if (roomy) fit();
  }, [slide, roomy, fit]);

  // The cursor goes in the words, or in the title of a slide with none yet.
  const started = useRef(false);
  const first = isNew || !slide.html ? "title" : "words";
  const ready = useCallback(
    (editor: Editor | null) => {
      if (!editor || started.current) return;
      started.current = true;
      if (first !== "words") return;
      editor.commands.focus("end", { scrollIntoView: false });
      // On a slide longer than the screen that's below what shows: the slide scrolls to it, once its letters are their size.
      requestAnimationFrame(() => {
        const box = page.current;
        if (!box || editor.isDestroyed) return;
        fit();
        const below = editor.view.coordsAtPos(editor.state.selection.head).bottom - box.getBoundingClientRect().bottom;
        if (below > -8) box.scrollTop += below + 24;
      });
    },
    [first, fit],
  );

  const question = slide.kind === "question";
  const titleLabel = question ? "Question" : "Title";
  const title = {
    value: slide.title,
    maxLength: SLIDE_TITLE_MAX,
    autoFocus: first === "title",
    "data-testid": "slide-title",
  };
  const section = {
    list: sectionsId,
    value: slide.section,
    maxLength: SECTION_MAX,
    onChange: (e: { target: { value: string } }) => change({ section: e.target.value }),
    "data-testid": "slide-section",
  };
  const words = (bare?: { tools: HTMLElement | null; on: boolean }): ReactNode => (
    <FullEditor
      key={`words-${round}`}
      level="full"
      label={question ? "More about it (if you need it)" : slide.kind === "activity" ? "What to do" : "Notes"}
      value={slide.html}
      onChange={(html) => change({ html })}
      placeholder={slide.kind === "notes" ? "Write your notes. Click a word, then press Make a blank." : question ? "More about it, if you need it" : "What to do"}
      maxLength={SLIDE_MAX_LENGTH - 5_000}
      files={uploads}
      fills
      editorRef={ready}
      bare={bare}
      testId="slide-words"
    />
  );
  const answer = (bare?: { tools: HTMLElement | null; on: boolean }): ReactNode => (
    <FullEditor key={`answer-${round}`} level="full" label="Answer" value={slide.answer} onChange={(html) => change({ answer: html })} placeholder="Covered until you press Next. Students get it with the answer key." maxLength={20_000} files={uploads} bare={bare} testId="slide-answer" />
  );
  if (roomy === null) return <div ref={outer} className="aspect-[1280/727]" />;
  if (!roomy) {
    const label = "mb-1 block text-sm font-semibold text-navy";
    return (
      <div className="notes-slide-editor space-y-3 p-3">
        <div>
          <label htmlFor={`${id}-title`} className={label}>
            {titleLabel}
          </label>
          <input id={`${id}-title`} {...title} onChange={(e) => change({ title: e.target.value })} className={`${inputClass} font-semibold`} />
        </div>
        {words()}
        {question && answer()}
        <div>
          <label htmlFor={`${id}-section`} className={label}>
            Section
          </label>
          <input id={`${id}-section`} {...section} className={inputClass} aria-describedby={`${id}-section-help`} />
          <p id={`${id}-section-help`} className="mt-1 text-sm text-slate-600">
            A heading on the handout. Slides in a row with the same one go under it together.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="present flex" data-testid="slide-typing">
      <div className="present-slide slide-typing flex min-h-0 flex-1 flex-col">
        <div className="present-bar">
          <input {...section} aria-label="Section, a heading on the handout" placeholder={`Section, a heading on the handout. Empty shows “${notes}”`} />
        </div>
        <div ref={page} className="present-page min-h-0 flex-1 overflow-y-auto">
          <h3 className="present-title">
            <textarea
              {...title}
              rows={1}
              aria-label={titleLabel}
              placeholder={question ? "Your question" : slide.kind === "notes" ? "Title. A question works well: What is a tissue?" : "Title"}
              // One line, that wraps.
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              onChange={(e) => change({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
            />
          </h3>
          <div onFocus={() => setUsing("html")}>{words({ tools, on: using === "html" })}</div>
          {question && (
            <div className="present-answer" onFocus={() => setUsing("answer")}>
              <p className="present-answer-tab">
                <span aria-hidden="true">✓ </span>Answer
              </p>
              {answer({ tools, on: using === "answer" })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
