"use client";

import { useEffect, useId, useRef } from "react";

// One pop-up for the whole site: a gray title bar with a close button, a
// body that scrolls, and a pale strip at the bottom for its buttons. It's the
// browser's own <dialog>, so the page behind can't be used, Escape closes it,
// focus goes back where it was, and it also shows over a full-screen page.

export function CloseIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <path d="m5 5 10 10M15 5 5 15" />
    </svg>
  );
}

/**
 * `ref` for the box a pop-up opens in, instead of its close button. React's own
 * autoFocus runs before the pop-up is open, so it does nothing there.
 */
export const openHere = (el: HTMLElement | null) => el?.setAttribute("autofocus", "");

export function PopUp({
  title,
  onClose,
  children,
  strip,
  size = "form",
  testId,
  describedBy,
  role,
}: {
  title: string;
  /** The X, Escape, or a click outside. */
  onClose: () => void;
  children: React.ReactNode;
  /** The buttons at the bottom. */
  strip?: React.ReactNode;
  /** "form": up to 720 px; "question": 480 px; "wide": 900 px. */
  size?: "question" | "form" | "wide";
  testId?: string;
  describedBy?: string;
  role?: "alertdialog";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    const from = document.activeElement as HTMLElement | null;
    if (el && !el.open) el.showModal();
    return () => {
      if (el?.open) el.close();
      if (from?.isConnected) from.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      role={role}
      className={`pop-up paper ${size === "question" ? "max-w-[480px]" : size === "wide" ? "max-w-[900px]" : "max-w-[720px]"}`}
      aria-labelledby={id}
      aria-describedby={describedBy}
      data-testid={testId}
      onCancel={(e) => {
        // A file picker or menu inside sends its own "cancel" up: not ours.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bar pop-up-title">
        <h2 id={id} className="min-w-0 text-xl font-bold [overflow-wrap:anywhere] sideways:text-base">
          {title}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="pop-up-close">
          <CloseIcon />
        </button>
      </div>
      <div className="pop-up-body">{children}</div>
      {strip && <div className="pop-up-strip">{strip}</div>}
    </dialog>
  );
}
