"use client";

import { useEffect, useRef, useState } from "react";
import { PopUp } from "@/app/ui/pop-up";
import { confirmWords } from "@/lib/confirm-text";

// "Are you sure?" in our own pop-up, in place of the browser's boxes. One
// host in the root layout; `await askConfirm({...})` anywhere in a browser
// component. Nothing runs until the button is pressed: Escape, the X, Cancel
// and a click outside all answer no.

type Ask = {
  /** What the app asks, as one text: "Archive Moles? Students stop seeing it." */
  message: string;
  /** Names the action: "Delete unit". */
  action: string;
  /** Red, only when something is deleted or removed. Worked out from the action's word if left out. */
  danger?: boolean;
  /** The other button, when "Cancel" could be read two ways: "Keep editing". */
  stay?: string;
  /** Only something to know: one button, no Cancel. */
  notice?: boolean;
  /** What will happen, one line each, under the message. */
  points?: string[];
  /** One more line, under the points. */
  after?: string;
};
type Open = Ask & { id: number; answer: (yes: boolean) => void };

let show: ((ask: Open) => void) | null = null;
let nextId = 1;

export function askConfirm(ask: Ask): Promise<boolean> {
  return new Promise((resolve) => {
    // No host on the page: fail closed, nothing happens.
    if (!show) return resolve(false);
    show({ ...ask, id: nextId++, answer: resolve });
  });
}

/** Something to know, with one button. */
export function tell(message: string): Promise<boolean> {
  return askConfirm({ message, action: "OK", notice: true });
}

export function ConfirmHost() {
  const [open, setOpen] = useState<Open | null>(null);
  const current = useRef<Open | null>(null);
  useEffect(() => {
    show = (next) => {
      // A second question while one is open: the first is answered no.
      current.current?.answer(false);
      current.current = next;
      setOpen(next);
    };
    return () => {
      show = null;
      current.current?.answer(false);
      current.current = null;
    };
  }, []);
  const answer = (yes: boolean) => {
    if (!open || current.current !== open) return;
    current.current = null;
    setOpen(null);
    // After the pop-up is gone, so focus is back on the button when the action runs.
    setTimeout(() => open.answer(yes), 0);
  };
  // Always the same box under <body>: practice and assessments report anything
  // new that appears directly there (a browser extension), and this isn't one.
  return <div>{open && <ConfirmPopUp key={open.id} ask={open} onAnswer={answer} />}</div>;
}

function ConfirmPopUp({ ask, onAnswer }: { ask: Open; onAnswer: (yes: boolean) => void }) {
  const danger = ask.danger ?? /^(delete|remove)\b/i.test(ask.action);
  const words = ask.notice ? { title: "Good to know", body: ask.message } : confirmWords(ask.message, ask.action);
  const cancel = useRef<HTMLButtonElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Red ones start on Cancel, so a stray Enter deletes nothing.
    (danger ? cancel.current : yes.current)?.focus();
  }, [danger]);
  return (
    <PopUp
      title={words.title}
      size="question"
      role="alertdialog"
      onClose={() => onAnswer(false)}
      testId="confirm"
      describedBy={words.body ? "confirm-body" : undefined}
      strip={
        <>
          {!ask.notice && (
            <button ref={cancel} type="button" className="btn btn-plain" onClick={() => onAnswer(false)} data-testid="confirm-cancel">
              {ask.stay ?? "Cancel"}
            </button>
          )}
          <button ref={yes} type="button" className={`btn ${danger ? "btn-danger" : "btn-main"}`} onClick={() => onAnswer(true)} data-testid="confirm-yes">
            {danger && <TrashIcon />}
            {ask.action}
          </button>
        </>
      }
    >
      <p id="confirm-body" className="text-base [overflow-wrap:anywhere]" data-testid="confirm-message" data-message={ask.message}>
        {words.body || "You can cancel if you're not sure."}
      </p>
      {ask.points && (
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-base [overflow-wrap:anywhere]">
          {ask.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
      {ask.after && <p className="mt-3 text-base">{ask.after}</p>}
    </PopUp>
  );
}

export function TrashIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M3.5 5.5h13M8 5.5V3.5h4v2M5.5 5.5l.7 11h7.6l.7-11" />
    </svg>
  );
}

/**
 * For a form's submit button: `onClick={confirmSubmit({...})}` asks first,
 * and submits the form with that button only on yes.
 */
export function confirmSubmit(ask: Ask) {
  return (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const button = event.currentTarget;
    const form = button.form;
    void askConfirm(ask).then((yes) => {
      if (yes && form?.isConnected) form.requestSubmit(button.isConnected && !button.disabled ? button : undefined);
    });
  };
}
