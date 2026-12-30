// The Mac app a test can open in (docs/assessments-design.md, decision 3): the
// page asks it to lock the Mac before the questions show, and it says when the
// student gets out. The app only tells the page how to behave. It proves
// nothing, since anyone can pretend to be it, so the server never relies on it.

/** Reasons only the app can give. */
export type AppReason = "other_app" | "mac_slept" | "user_switched" | "lock_ended";
const REASONS = new Set<string>(["other_app", "mac_slept", "user_switched", "lock_ended"]);
/** `at`: when, by this Mac's clock (ms), or null if the app didn't say. */
export type AppDeparture = { id: string; reason: AppReason; at: number | null };

type Ask = { type: "status" | "lock" | "unlock" } | { type: "reported"; ids: string[] };
type Handler = { postMessage: (ask: Ask) => Promise<unknown> };

const handler = (): Handler | null =>
  typeof window === "undefined" ? null : ((window as { webkit?: { messageHandlers?: { stemwiseLock?: Handler } } }).webkit?.messageHandlers?.stemwiseLock ?? null);

/** Open in the Mac app, whose window is already full screen (the page's own full screen isn't used there). */
export const inMacApp = () => handler() !== null;

export function readDeparture(v: unknown): AppDeparture | null {
  const d = v as { id?: unknown; reason?: unknown; at?: unknown } | null;
  if (!d || (typeof d.id !== "string" && typeof d.id !== "number") || typeof d.reason !== "string" || !REASONS.has(d.reason)) return null;
  const at = typeof d.at === "string" ? Date.parse(d.at) : NaN;
  return { id: String(d.id), reason: d.reason as AppReason, at: Number.isNaN(at) ? null : at };
}

const NOT_LOCKED = "The Mac couldn’t be locked for this test. Try again, or tell your teacher.";

const NOT_IN_FRONT = "The test isn’t in front yet. Click this window, then try again.";

// Locking and unlocking go out in turn, so a page that unlocks as it loads can't undo a Start pressed at once.
let before: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = before.then(work);
  before = mine.catch(() => {});
  return mine;
}

/** The app's window may still be going full screen as the lock comes on, and lose the focus for a moment. */
async function inFront(): Promise<boolean> {
  for (let n = 0; n < 15; n++) {
    if (!document.hidden && document.hasFocus()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

/** Locks the Mac. Null once it's really locked and the page is in front (or this isn't the app); otherwise what to tell the student. */
export async function lockMac(): Promise<string | null> {
  const app = handler();
  if (!app) return null;
  try {
    const r = (await inTurn(() => app.postMessage({ type: "lock" }))) as { ok?: unknown; message?: unknown } | null;
    // True arrives as 1.
    if (r?.ok) return (await inFront()) ? null : NOT_IN_FRONT;
    return typeof r?.message === "string" && r.message ? r.message : NOT_LOCKED;
  } catch {
    return NOT_LOCKED;
  }
}

/** However a test ends, or the student stays locked in the app. Harmless when it's already off. */
export async function unlockMac(): Promise<void> {
  const app = handler();
  if (app) await inTurn(() => app.postMessage({ type: "unlock" })).catch(() => {});
}

/** Departures the page may have missed (the Mac slept, the page reloaded). */
export async function missedDepartures(): Promise<AppDeparture[]> {
  const r = (await handler()?.postMessage({ type: "status" }).catch(() => null)) as { departures?: unknown } | null | undefined;
  return Array.isArray(r?.departures) ? r.departures.flatMap((d) => readDeparture(d) ?? []) : [];
}

/** The server has it: the app can forget it. */
export const departureReported = (id: string) => void handler()?.postMessage({ type: "reported", ids: [id] }).catch(() => {});
