"use client";

import { useEffect, useRef, useState } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass, secondaryButtonClass, smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import { useToast } from "@/app/ui/toast";
import { useTransition } from "@/app/ui/use-transition";
import { NOBODY, periodNames, whoWords, type WhoHas } from "@/lib/notes";
import { setNotesPeriods } from "@/lib/notes-actions";
import { hideItems } from "@/lib/visibility-actions";

// Presenting notes, and which periods have the handout and the answer key
// (docs/notes-design.md): on the notes' own page and on their row in Units.
// Every period together is one press; "Set by period…" is the rest.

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

export type PeriodsProps = {
  courseId: string;
  noteId: string;
  activityId: string;
  title: string;
  periods: { id: string; label: string }[];
  /** How the notes are set, for when they're shown. */
  set: WhoHas;
  /** Students can't see the notes yet: no period has anything. */
  hidden: boolean;
  /** Nor anything in their unit. */
  unitHidden: boolean;
  /** Something in them comes with the handout; with the answer key. */
  handout: boolean;
  answers: boolean;
};

/** Changes which periods have what, says so, and offers Undo. */
function usePeriods({ courseId, noteId, activityId, title, periods, set, hidden }: PeriodsProps, onDone?: () => void) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const was = hidden ? NOBODY : set;
  const ids = periods.map((p) => p.id);
  const all: WhoHas = { handout: ids, answers: ids };
  const change = (next: WhoHas) =>
    start(async () => {
      setError(null);
      const r = await setNotesPeriods(courseId, noteId, ids, next, was);
      if (r.error) return setError(r.error);
      toast({
        message: `“${title}”: ${whoWords(next, periods)}.`,
        undo: async () => {
          // Hidden before: as they were set, and hidden.
          const back = await setNotesPeriods(courseId, noteId, ids, set, next);
          return back.error || !hidden ? back : hideItems(courseId, [activityId], true);
        },
      });
      onDone?.();
    });
  /** What giving every period the answer key does besides; "" when it's only that. */
  const waiting = periods.filter((p) => !was.handout.includes(p.id));
  const besides =
    was.handout.length === 0
      ? "These notes are hidden now. This also shows them to students, with any video that comes with the handout."
      : waiting.length > 0
        ? `${periodNames(waiting.map((p) => p.label))} can’t open the handout yet. This gives ${waiting.length === 1 ? "it" : "them"} that too.`
        : "";
  return { was, all, change, besides, error, pending, everyone: periods.length > 0 && was.answers.length === periods.length };
}

const giveWords = (periods: unknown[]) => (periods.length > 1 ? "Give to every period" : "Give to students");
const takeBack = (was: WhoHas): WhoHas => ({ handout: was.handout, answers: [] });

function Problem({ error }: { error: string | null }) {
  return error ? (
    <Message kind="bad" role="alert" className="mt-3">
      <p>{error}</p>
    </Message>
  ) : null;
}
function UnitHidden() {
  return (
    <Message kind="warn" className="mt-3" testId="give-notes-unit-hidden">
      <p>Students can’t open these yet, because their unit is hidden from them. They can once you show the unit.</p>
    </Message>
  );
}

/** Gives every period the answer key in one press, or takes it back. */
export function AnswerKeyButtons(props: PeriodsProps) {
  const { was, all, change, besides, error, pending, everyone } = usePeriods(props);
  const press = async () => {
    if (everyone) return change(takeBack(was));
    // It does more than its words say: that's asked first.
    if (besides && !(await askConfirm({ message: `Give ${props.periods.length > 1 ? "every period" : "students"} the answer key? ${besides}`, action: giveWords(props.periods) }))) return;
    change(all);
  };
  return (
    <>
      <button type="button" className={everyone ? smallSecondaryButtonClass : smallPrimaryButtonClass} disabled={pending || props.periods.length === 0} aria-busy={pending} onClick={() => void press()} data-testid="give-all">
        {everyone ? "Take back" : giveWords(props.periods)}
        <span className="sr-only">{everyone ? " the answer key" : ": the answer key"}</span>
      </button>
      <Problem error={error} />
    </>
  );
}

/** "Set by period…" with its pop-up; nothing in a class with one period. */
export function PeriodsButton(props: PeriodsProps) {
  const [open, setOpen] = useState(false);
  if (props.periods.length < 2) return null;
  return (
    <>
      <button type="button" className={secondaryButtonClass} onClick={() => setOpen(true)} data-testid="by-period">
        Set by period…
      </button>
      {open && <PeriodsPopUp {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** After presenting, and from a row in Units: "Give students the answer key?" */
export function AnswerKeyPopUp({ onByPeriod, onClose, ...props }: PeriodsProps & { onByPeriod: () => void; onClose: () => void }) {
  const { was, all, change, besides, error, pending, everyone } = usePeriods(props, onClose);
  const many = props.periods.length > 1;
  return (
    <PopUp
      title={everyone ? "Take back the answer key?" : "Give students the answer key?"}
      size="question"
      onClose={onClose}
      testId="give-notes"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Not now
          </button>
          {many && (
            <button type="button" onClick={onByPeriod} className={secondaryButtonClass} data-testid="give-notes-by-period">
              Set by period…
            </button>
          )}
          <button type="button" onClick={() => change(everyone ? takeBack(was) : all)} disabled={pending || props.periods.length === 0} aria-busy={pending} className={primaryButtonClass} data-testid="give-notes-save">
            {pending ? "Saving…" : everyone ? "Take it back" : giveWords(props.periods)}
          </button>
        </>
      }
    >
      <p>
        {everyone ? "Students won’t be able to open" : many ? "Every period can open" : "Students can open"} the answer key for the notes “{props.title}”, {everyone ? "or" : "and"} any video that comes with it.
      </p>
      {!everyone && besides && (
        <Message kind="info" className="mt-3" testId="give-notes-hidden">
          <p>{besides}</p>
        </Message>
      )}
      {!everyone && props.unitHidden && <UnitHidden />}
      <Problem error={error} />
    </PopUp>
  );
}

/** A tick for each period and part. The answer key brings the handout with it. */
export function PeriodsPopUp({ onClose, ...props }: PeriodsProps & { onClose: () => void }) {
  const { periods, title, handout, answers } = props;
  const { was, change, error, pending } = usePeriods(props, onClose);
  const [who, setWho] = useState(was);
  const without = (ids: string[], id: string) => ids.filter((x) => x !== id);
  const tick = (part: keyof WhoHas, id: string, on: boolean) =>
    setWho((w) => {
      const next = { ...w, [part]: on ? [...without(w[part], id), id] : without(w[part], id) };
      if (part === "answers" && on) next.handout = [...without(w.handout, id), id];
      // With nothing that comes with the handout, the answer key is all there is.
      if (part === "answers" && !on && !handout) next.handout = without(w.handout, id);
      if (part === "handout" && !on) next.answers = without(w.answers, id);
      return next;
    });
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));
  const changed = !same(who.handout, was.handout) || !same(who.answers, was.answers);
  const columns = [...(handout ? [{ part: "handout" as const, label: "Handout" }] : []), ...(answers ? [{ part: "answers" as const, label: "Answer key" }] : [])];
  return (
    <PopUp
      title="Which periods have these notes?"
      size="question"
      onClose={onClose}
      testId="notes-periods"
      strip={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={() => change(who)} disabled={pending || !changed} aria-busy={pending} className={primaryButtonClass} data-testid="notes-periods-save">
            {pending ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <p>Tick what each period can open now for “{title}”. A video opens with the part it goes with.</p>
      <div className="table-box mt-3">
        <table className="site-table w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className="px-3 py-2 text-left">Period</th>
              {columns.map((c) => (
                <th key={c.part} scope="col" className="px-2 py-2 text-center">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="px-3 text-left font-semibold text-navy">{p.label}</th>
                {columns.map((c) => (
                  <td key={c.part} className="text-center">
                    <label className="flex min-h-11 cursor-pointer items-center justify-center">
                      <input type="checkbox" className="size-5" aria-label={`${c.label} for ${p.label}`} checked={who[c.part].includes(p.id)} onChange={(e) => tick(c.part, p.id, e.target.checked)} />
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-slate-700" role="status" data-testid="notes-periods-words">
        {changed ? `After you save: ${whoWords(who, periods)}.` : `Now: ${whoWords(who, periods)}.`}
      </p>
      {props.unitHidden && who.handout.length > 0 && <UnitHidden />}
      <Problem error={error} />
    </PopUp>
  );
}
