"use client";

import { useId, useState, useTransition } from "react";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { RichContent } from "@/app/ui/rich-content";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { newUnitNote, saveHeading, saveNoteText, saveUnitOverview } from "@/lib/unit-note-actions";
import { checkNoteDates } from "@/lib/unit-notes";

// Headings, Text and the unit overview on the teacher's Units list (U2,
// docs/units-page-design.md §2): typed in place in the list, saved as the
// teacher types, never a new page. Text uses the one editor at the Short
// level, the overview at the Full level (docs/resources-design.md §1a);
// heading titles stay plain, like other titles.

/** Saving state for tests and screen readers: "Saving…", then "Saved". */
function SaveWords({ state, error }: { state: string; error: string | null }) {
  return (
    <span className="inline-flex items-center gap-2" data-testid="note-save" data-state={state}>
      <span role="status" className="sr-only">
        {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : ""}
      </span>
      <SavedCheck state={state as never} error={error} />
    </span>
  );
}

/** A heading's title, typed in place: saves on Enter, on leaving the box, or a moment after typing stops. */
export function HeadingTitle({ courseId, noteId, title, hidden }: { courseId: string; noteId: string; title: string; hidden: boolean }) {
  const [value, setValue] = useState(title);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAutosave((t: string) => saveHeading(courseId, noteId, { title: t }), { delay: 1000 });
  const change = (t: string) => {
    setValue(t);
    if (!t.trim()) {
      setProblem("Give the heading a title.");
      return;
    }
    setProblem(null);
    save.schedule(t);
  };
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <input
        value={value}
        onChange={(e) => change(e.target.value)}
        onBlur={() => value.trim() && save.saveNow()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (value.trim()) save.saveNow();
          }
          // Space types a space here; it doesn't tick the row.
          e.stopPropagation();
        }}
        maxLength={200}
        aria-label="Heading"
        data-testid="heading-title"
        className={`min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-lg font-semibold hover:border-slate-200 focus:border-brand-500 focus:outline-none ${hidden ? "text-slate-500" : "text-slate-900"}`}
      />
      {problem ? (
        <span role="alert" className="text-xs font-medium text-red-700">
          {problem}
        </span>
      ) : (
        <SaveWords state={save.state} error={save.error} />
      )}
    </span>
  );
}

/** A heading's optional start and end dates. */
export function HeadingDates({
  courseId,
  noteId,
  startsOn,
  endsOn,
  onDone,
}: {
  courseId: string;
  noteId: string;
  startsOn: string | null;
  endsOn: string | null;
  onDone: () => void;
}) {
  const id = useId();
  const [from, setFrom] = useState(startsOn ?? "");
  const [to, setTo] = useState(endsOn ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAutosave((d: { from: string; to: string }) => saveHeading(courseId, noteId, { startsOn: d.from, endsOn: d.to }), { delay: 0 });
  const change = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
    const bad = checkNoteDates(f || null, t || null);
    setProblem(bad);
    if (!bad) save.schedule({ from: f, to: t });
  };
  return (
    <div className="col-span-full flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 px-3 py-2" data-testid="heading-dates">
      <label htmlFor={`${id}-from`} className="text-sm text-slate-700">
        Starts
        <input id={`${id}-from`} type="date" value={from} onChange={(e) => change(e.target.value, to)} className={`${inputClass} mt-0.5 w-40`} />
      </label>
      <label htmlFor={`${id}-to`} className="text-sm text-slate-700">
        Ends
        <input id={`${id}-to`} type="date" value={to} onChange={(e) => change(from, e.target.value)} className={`${inputClass} mt-0.5 w-40`} />
      </label>
      {(from || to) && (
        <button type="button" onClick={() => change("", "")} className="py-2 text-sm font-medium text-slate-600 hover:text-slate-900">
          Clear dates
        </button>
      )}
      <button type="button" onClick={onDone} className={secondaryButtonClass}>
        Done
      </button>
      {problem ? (
        <p role="alert" className="basis-full text-sm text-red-700">
          {problem}
        </p>
      ) : (
        <SaveWords state={save.state} error={save.error} />
      )}
      <p className="basis-full text-xs text-slate-500">Dates are optional. They say which days this part of the unit covers.</p>
    </div>
  );
}

/** A Text entry: its words in the list, and "Edit" opens the editor in place. */
export function NoteText({ courseId, noteId, html, editing, onDone }: { courseId: string; noteId: string; html: string; editing: boolean; onDone: () => void }) {
  const save = useAutosave((h: string) => saveNoteText(courseId, noteId, h), { delay: 1000 });
  if (!editing) {
    return html ? (
      <RichContent html={html} level="short" className="text-sm text-slate-700" testId="note-text" />
    ) : (
      <p className="text-sm text-slate-500 italic">Empty text. Use Edit to write it.</p>
    );
  }
  return (
    <div className="space-y-2" data-testid="note-text-editor">
      <FullEditor
        level="short"
        label="Text"
        hideLabel
        value={html}
        onChange={(h) => save.schedule(h)}
        onBlur={() => save.saveNow()}
        placeholder="A short note for students, like “Bring a calculator every day.”"
        testId="note-text-box"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            save.saveNow();
            onDone();
          }}
          className={secondaryButtonClass}
        >
          Done
        </button>
        <SaveWords state={save.state} error={save.error} />
        <span className="text-xs text-slate-500">Longer writing belongs in a resource.</span>
      </div>
    </div>
  );
}

/** "+ Add → Heading" or "Text": typed here, added hidden at the spot chosen. */
export function AddNote({
  courseId,
  unitId,
  position,
  kind,
  onDone,
}: {
  courseId: string;
  unitId: string | null;
  /** 1 = first; null = at the end. */
  position: number | null;
  kind: "heading" | "text";
  onDone: () => void;
}) {
  const id = useId();
  const [title, setTitle] = useState("");
  const [html, setHtml] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const add = () => {
    if (kind === "heading" && !title.trim()) return setError("Give the heading a title.");
    start(async () => {
      const r = await newUnitNote(courseId, unitId, position, kind === "heading" ? { kind, title } : { kind, html });
      if (r.error) setError(r.error);
      else onDone();
    });
  };
  return (
    <div className="space-y-2 border-t border-slate-100 bg-brand-50/40 px-5 py-3" data-testid={`add-${kind}`}>
      {kind === "heading" ? (
        <>
          <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
            New heading
          </label>
          <input
            id={`${id}-title`}
            autoFocus
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
              if (e.key === "Escape") onDone();
            }}
            placeholder="e.g. Week 1, or Lab days"
            className={inputClass}
          />
        </>
      ) : (
        <FullEditor
          level="short"
          label="New text"
          value=""
          onChange={setHtml}
          placeholder="A short note for students, like “Bring a calculator every day.”"
          testId="new-text-box"
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={add} disabled={pending} className={primaryButtonClass}>
          {pending ? "Adding…" : kind === "heading" ? "Add heading" : "Add text"}
        </button>
        <button type="button" onClick={onDone} className="py-2 text-sm font-medium text-slate-600 hover:text-slate-900">
          Cancel
        </button>
        <span className="text-xs text-slate-500">It starts hidden from students. Show it with its eye.</span>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** The unit's overview, under its title: shown as written, or edited in place (Full level). */
export function UnitOverview({
  courseId,
  unitId,
  html,
  editing,
  onDone,
}: {
  courseId: string;
  unitId: string;
  html: string;
  editing: boolean;
  onDone: () => void;
}) {
  const save = useAutosave((h: string) => saveUnitOverview(courseId, unitId, h), { delay: 1000 });
  if (!editing) {
    return html ? <RichContent html={html} level="full" className="border-b border-slate-100 px-5 py-3 text-sm text-slate-700" testId="unit-overview" /> : null;
  }
  return (
    <div className="space-y-2 border-b border-slate-100 px-5 py-3" data-testid="unit-overview-editor">
      <FullEditor
        level="full"
        label="Unit overview"
        value={html}
        onChange={(h) => save.schedule(h)}
        onBlur={() => save.saveNow()}
        placeholder="What this unit is about, what students will do, what to bring. Students see it under the unit's title."
        testId="unit-overview-box"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            save.saveNow();
            onDone();
          }}
          className={secondaryButtonClass}
        >
          Done
        </button>
        <SaveWords state={save.state} error={save.error} />
        <span className="text-xs text-slate-500">Students see it when the unit is shown.</span>
      </div>
    </div>
  );
}
