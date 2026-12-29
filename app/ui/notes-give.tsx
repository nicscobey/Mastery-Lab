"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { useTransition } from "@/app/ui/use-transition";
import { givenWords, periodNames } from "@/lib/notes";
import { giveFinished } from "@/lib/notes-actions";
import { hideItems } from "@/lib/visibility-actions";

// Presenting notes and giving out the answer key (docs/notes-design.md):
// on the notes' own page and on their row in Units.

/**
 * Opens the slides in a new tab. `onBack`: when the teacher comes back to this
 * tab, to ask who gets the answer key.
 */
export function PresentButton({ href, title, small = false, onBack }: { href: string; title: string; small?: boolean; onBack?: () => void }) {
  const away = useRef(false);
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  }, [onBack]);
  useEffect(() => {
    // Some browsers tell a tab it's looked at again only one of these ways.
    const returned = () => {
      if (!away.current || document.visibilityState !== "visible") return;
      away.current = false;
      back.current?.();
    };
    document.addEventListener("visibilitychange", returned);
    window.addEventListener("focus", returned);
    return () => {
      document.removeEventListener("visibilitychange", returned);
      window.removeEventListener("focus", returned);
    };
  }, []);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      draggable={false}
      onClick={() => {
        // After the press itself has settled: the tab is still in front for a moment.
        window.setTimeout(() => (away.current = true), 300);
      }}
      className={small ? smallSecondaryButtonClass : primaryButtonClass}
      data-testid="present"
    >
      <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="size-4">
        <path d="M5 3.500v9l7.500-4.500z" />
      </svg>
      Present
      <span className="sr-only">
        {" "}
        {title} (opens in a new tab)
      </span>
    </a>
  );
}

/** "Give students the answer key?": a tick for each period that has it. */
export function GiveNotes({
  courseId,
  noteId,
  activityId,
  title,
  periods,
  given,
  hidden,
  unitHidden,
  onClose,
}: {
  courseId: string;
  noteId: string;
  activityId: string;
  title: string;
  periods: { id: string; label: string }[];
  given: string[];
  /** Students can't see the notes yet. */
  hidden: boolean;
  /** Nor anything in their unit. */
  unitHidden: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [ticked, setTicked] = useState(() => periods.filter((p) => given.includes(p.id) || periods.length === 1).map((p) => p.id));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const give = ticked.filter((id) => !given.includes(id));
  const takeBack = given.filter((id) => periods.some((p) => p.id === id) && !ticked.includes(id));
  const names = (ids: string[]) => periodNames(periods.filter((p) => ids.includes(p.id)).map((p) => p.label));
  const save = () =>
    start(async () => {
      const r = await giveFinished(courseId, noteId, { give, takeBack });
      if (r.error) return setError(r.error);
      const after = [...given.filter((id) => !takeBack.includes(id)), ...give];
      toast({
        message: `${givenWords(after, periods) || "No period has the answer key"} for “${title}”${after.length === 0 ? " now" : ""}.`,
        undo: async () => {
          const r = await giveFinished(courseId, noteId, { give: takeBack, takeBack: give });
          // Giving it showed hidden notes: they go back to hidden.
          return r.error || !hidden || give.length === 0 ? r : hideItems(courseId, [activityId], true);
        },
      });
      onClose();
    });
  return (
    <PopUp
      title="Give students the answer key?"
      size="question"
      onClose={onClose}
      testId="give-notes"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Not now
          </button>
          <button type="button" onClick={save} disabled={pending || give.length + takeBack.length === 0} aria-busy={pending} className={primaryButtonClass} data-testid="give-notes-save">
            {pending ? "Saving…" : give.length === 0 && takeBack.length > 0 ? `Take it back from ${names(takeBack)}` : give.length > 0 && takeBack.length === 0 ? `Give it to ${names(give)}` : "Save"}
          </button>
        </>
      }
    >
      <p>The periods you tick can open the answer key for the notes “{title}”, and any video that comes with it.</p>
      <fieldset className="mt-3 divide-y divide-slate-200 rounded-lg border border-box">
        <legend className="sr-only">Periods</legend>
        {periods.map((p) => (
          <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2">
            <input type="checkbox" className="size-5 shrink-0" checked={ticked.includes(p.id)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, p.id] : t.filter((id) => id !== p.id)))} />
            <span className="min-w-0 flex-1 font-semibold text-navy">{p.label}</span>
            {given.includes(p.id) && <span className="text-sm text-slate-600">Has it now</span>}
          </label>
        ))}
        {periods.length === 0 && <p className="px-4 py-3 text-sm">This class has no periods yet.</p>}
      </fieldset>
      {hidden && give.length > 0 && (
        <Message kind="info" className="mt-3" testId="give-notes-hidden">
          <p>These notes are hidden now. This also shows them to students: every period can open the handout, and any video that comes with it.</p>
        </Message>
      )}
      {unitHidden && give.length > 0 && (
        <Message kind="warn" className="mt-3" testId="give-notes-unit-hidden">
          <p>Students can’t open it yet, because its unit is hidden from them. They can once you show the unit.</p>
        </Message>
      )}
      {error && (
        <Message kind="bad" role="alert" className="mt-3">
          <p>{error}</p>
        </Message>
      )}
    </PopUp>
  );
}

/** "Give to a period…" with its pop-up. */
export function GiveButton(props: Omit<Parameters<typeof GiveNotes>[0], "onClose">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={smallPrimaryButtonClass} onClick={() => setOpen(true)} data-testid="give-open">
        Give to a period…
      </button>
      {open && <GiveNotes {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
