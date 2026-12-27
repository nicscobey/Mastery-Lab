"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { TRY_AGAIN } from "@/lib/db-errors";
import { NOTE_MAX, type StudentNote } from "@/lib/student-notes";
import { addNote, deleteNote, showNoteWhileGrading, type NoteResult } from "@/lib/student-notes-actions";

// Private notes about a student (docs/co-teachers-design.md §6): on their page
// in a class, and beside their work in the graders when the teacher asks for it.

const textButton = "min-h-8 font-semibold text-brand-700 underline underline-offset-2 disabled:opacity-60";

function Lock() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.2 7V4.8a2.8 2.8 0 0 1 5.6 0V7" />
    </svg>
  );
}

export function NoteIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M3 2.5h10v7.5L9.5 13.5H3z" strokeLinejoin="round" />
      <path d="M5.5 5.5h5M5.5 8h3" strokeLinecap="round" />
    </svg>
  );
}

const whoSees = (n: StudentNote) => (n.shared ? "Teachers in this class" : "Only you");

export function StudentNotes({
  courseId,
  studentId,
  name,
  notes,
  sharedWith,
}: {
  courseId: string;
  studentId: string;
  name: string;
  notes: StudentNote[];
  /** "Mr. Osei will see it." */
  sharedWith: string;
}) {
  const first = name.split(" ")[0];
  const [draft, setDraft] = useState("");
  const [shared, setShared] = useState(false);
  const [gone, setGone] = useState<StudentNote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const run = (change: () => Promise<NoteResult>, then: () => void) =>
    start(async () => {
      setError(null);
      const r = await change().catch(() => ({ error: TRY_AGAIN }));
      if (r.error) {
        setAdding(false);
        return setError(r.error);
      }
      // Its answer brings the page with the new list. A transition, so the box empties when the note is there, not before.
      start(then);
    });

  return (
    <section className="panel overflow-hidden" aria-labelledby="notes-title" data-testid="student-notes">
      <header className="bar flex flex-wrap items-center justify-between gap-2 px-4 py-2">
        <h2 id="notes-title" className="text-lg font-bold">
          Private notes
        </h2>
        <p className="flex items-center gap-1.5 text-sm">
          <Lock />
          Never shown to {first} or observers
        </p>
      </header>
      <form
        className="px-4 py-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          setAdding(true);
          run(
            () => addNote(courseId, studentId, draft, shared),
            () => {
              setAdding(false);
              setDraft("");
              // Each note starts as "Only me", so none is shared by accident.
              setShared(false);
              setGone(null);
            },
          );
        }}
      >
        <textarea
          rows={3}
          value={draft}
          maxLength={NOTE_MAX}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={`New note about ${first}`}
          placeholder={`Write a note about ${first}`}
          className={`${inputClass} mt-0`}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2">
            Who sees it
            <select value={shared ? "all" : "me"} onChange={(e) => setShared(e.target.value === "all")} className={`${inputClass} mt-0 w-auto`}>
              <option value="me">Only me</option>
              <option value="all">Teachers in this class</option>
            </select>
          </label>
          <button type="submit" className={primaryButtonClass} disabled={pending || !draft.trim()} aria-busy={pending}>
            {adding ? "Adding…" : "Add note"}
          </button>
        </div>
        {shared && <p className="mt-2 text-slate-700">{sharedWith} A family can ask the school to show them shared notes about their child.</p>}
        {error && (
          <p role="alert" className="mt-2 font-semibold text-red-800">
            {error}
          </p>
        )}
      </form>
      <div role="status">
        {gone && (
          <div className="message message-info mx-4 mb-3 items-center">
            <p className="min-w-0 flex-1">Note deleted.</p>
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={pending}
              onClick={() =>
                run(
                  () => addNote(courseId, studentId, gone.body, gone.shared, gone),
                  () => setGone(null),
                )
              }
            >
              Undo
            </button>
          </div>
        )}
      </div>
      {notes.length > 0 && (
        <ul className="divide-y divide-slate-200 border-t border-itemline text-sm">
          {notes.map((n) => (
            <li key={n.id} className="px-4 py-3" data-testid="student-note">
              {n.pinned && <p className="mb-1 font-semibold text-accent-700">Shows while you grade</p>}
              <p className="whitespace-pre-wrap text-slate-900 [overflow-wrap:anywhere]">{n.body}</p>
              <p className="mt-1 text-slate-600">
                {n.mine ? "You" : n.author} · <LocalTime value={n.createdAt} dateOnly /> · {whoSees(n)}
              </p>
              <div className="flex flex-wrap gap-x-4">
                <button type="button" className={textButton} disabled={pending} onClick={() => run(() => showNoteWhileGrading(courseId, n.id, !n.pinned), () => {})}>
                  {n.pinned ? "Stop showing while I grade" : "Show while I grade"}
                </button>
                {n.mine && (
                  <button type="button" className={textButton} disabled={pending} onClick={() => run(() => deleteNote(courseId, n.id), () => setGone(n))}>
                    Delete
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Notes kept beside a student's work while it's graded. Nothing without any. */
export function NotesWhileGrading({ courseId, name, notes }: { courseId: string; /** Null: names are hidden. */ name: string | null; notes: StudentNote[] | undefined }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown = (notes ?? []).filter((n) => !hidden.includes(n.id));
  if (shown.length === 0) return null;
  const about = name ? name.split(" ")[0] : "this student";
  return (
    <div className="space-y-2 text-sm" data-testid="notes-while-grading">
      {shown.map((n) => (
        <div key={n.id} className="rounded-lg border border-box bg-slate-50 px-4 py-3">
          <p className="flex items-center gap-2 font-semibold text-navy">
            <NoteIcon />
            {n.mine ? "Your note" : `${n.author}’s note`} about {about}
          </p>
          <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{n.body}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-4 text-slate-600">
            {n.shared ? "Only teachers in this class see this" : "Only you see this"}
            <button
              type="button"
              className={textButton}
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await showNoteWhileGrading(courseId, n.id, false).catch(() => ({ error: TRY_AGAIN }));
                  setError(r.error ?? null);
                  if (!r.error) setHidden((h) => [...h, n.id]);
                })
              }
            >
              Stop showing it here
            </button>
          </p>
        </div>
      ))}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}
