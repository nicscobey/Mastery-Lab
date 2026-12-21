/**
 * The one dropdown arrow (docs/ui-polish-dec21.md §4): a small chevron at
 * the right end of a button that opens a menu or a list, after a gap.
 * Points down when closed, up when open. Hidden from screen readers: the
 * button's own state (aria-expanded or <details open>) says it.
 */
export function Caret({ open = false, className = "" }: { open?: boolean; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""} ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

/** A <details> menu's arrow: turns when the menu is open, from CSS alone (the summary needs the "group" class on its <details>). */
export function DetailsCaret({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`size-3.5 shrink-0 transition-transform group-open:rotate-180 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}
