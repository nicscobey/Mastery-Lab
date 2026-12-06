// The one exception to "leaving full screen voids the card"
// (docs/practice-integrity-design.md §4.5): a student who leaves full screen
// while the reference panel is open (Esc is the natural way to close a panel,
// and the browser turns it into "exit full screen") gets 5 seconds to return.
//
//   - Back in full screen within 5 seconds, with no tab change, window blur
//     or page exit in between: excused. Logged, the card still counts.
//   - Anything else (the 5 seconds run out, the tab is hidden, the window
//     loses focus, the page closes): voided as usual, at once.
//
// Pure logic with injectable timers, so it can be tested without a browser.
// The practice page decides when to ask (a card on screen, panel open).

export const REFERENCE_GRACE_MS = 5000;

export type GraceVoidCause = "timeout" | "tab_hidden" | "window_blur" | "page_left";

export function createFullscreenGrace(options: {
  /** A grace period started (show "Return to full screen"). */
  onStart: () => void;
  /** Back in time: log it, don't void. */
  onExcused: (awayMs: number) => void;
  /** The grace period failed: void the card as usual. */
  onVoid: (cause: GraceVoidCause) => void;
  graceMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}) {
  const graceMs = options.graceMs ?? REFERENCE_GRACE_MS;
  const now = options.now ?? (() => performance.now());
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let startedAt: number | null = null;
  let timer: unknown = null;

  const stop = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    startedAt = null;
  };

  return {
    get active() {
      return startedAt !== null;
    },
    /**
     * Full screen was left while a card is on screen. Returns true if a grace
     * period started (the panel was open); false means void as usual.
     */
    exit(panelOpen: boolean): boolean {
      if (!panelOpen || startedAt !== null) return false;
      startedAt = now();
      timer = setTimer(() => {
        stop();
        options.onVoid("timeout");
      }, graceMs);
      options.onStart();
      return true;
    },
    /** Back in full screen. Returns true if this ended a grace period. */
    returned(): boolean {
      if (startedAt === null) return false;
      const away = now() - startedAt;
      stop();
      if (away > graceMs) options.onVoid("timeout");
      else options.onExcused(away);
      return true;
    },
    /** Tab hidden, window blur or page exit. Returns true if this ended a grace period (voided). */
    disturbed(cause: Exclude<GraceVoidCause, "timeout">): boolean {
      if (startedAt === null) return false;
      stop();
      options.onVoid(cause);
      return true;
    },
    /** The page stopped watching (e.g. the session ended): drop any grace period silently. */
    dispose() {
      stop();
    },
  };
}
