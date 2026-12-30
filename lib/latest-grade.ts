import { sameGrade, type Grade } from "@/lib/test-grading";

// Points given from this browser tab: on their way, and saved, and when
// (docs/review/points-stay.md). Kept outside the page, because a page left for
// a few others is dropped while its save goes on. A page can also be read from
// the database just before a save and arrive just after it: its older points
// must not replace the ones that were saved.

/** One opened copy of the page, and how many of the changes below are its own. */
export type Copy = { own: number };

/** `by`: who gave it. */
type Known = { grade: Grade; by: string | null };
const saved = new Map<string, Known & { at: number }>();
/** `owner`: the page that is saving them. */
const sending = new Map<string, { grade: Grade; owner: Copy }>();
const failed = new Map<string, { grade: Grade; owner: Copy; problem: string }>();

let changes = 0;
const listeners = new Set<() => void>();
const changed = (owner: Copy) => {
  changes++;
  owner.own++;
  listeners.forEach((f) => f());
};
/** For useSyncExternalStore, with sendsElsewhere: a number that goes up when another copy of the page starts or ends a save. */
export const onSends = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const sendsElsewhere = (copy: Copy) => changes - copy.own;

/** Points given, from the click until their save is in or has failed. Again with newer ones while it lasts. */
export function startSending(key: string, grade: Grade, owner: Copy) {
  sending.set(key, { grade, owner });
  failed.delete(key);
  warnBeforeLeaving(key, true);
  changed(owner);
}

/** `problem`: `tried` didn't save. */
export function stopSending(key: string, problem?: { tried: Grade; message: string }) {
  const was = sending.get(key);
  sending.delete(key);
  if (was && problem) failed.set(key, { grade: problem.tried, owner: was.owner, problem: problem.message });
  warnBeforeLeaving(key, false);
  if (was) changed(was.owner);
}

/** What the database has. `at`: the server's clock, once it was saved or read. */
export function rememberSaved(key: string, grade: Grade, at: number, by: string | null = null) {
  saved.set(key, { grade, at, by });
}

/** What's known here that a page read at `readAt` (the server's clock, before the read) may not have. `me`: whose points are on their way. */
export function newerThanPage(key: string, readAt: number, me: string | null = null): Known | null {
  const going = sending.get(key);
  if (going) return { grade: going.grade, by: me };
  const mine = saved.get(key);
  return mine && readAt < mine.at ? mine : null;
}

/** Another copy of the page, left since, is still saving this one. */
export const sendingElsewhere = (key: string, owner: Copy) => sending.has(key) && sending.get(key)!.owner !== owner;

/** Why points given on a copy of the page that's gone weren't saved, unless what's `shown` is them after all. */
export function failedElsewhere(key: string, owner: Copy, shown: Grade): string | null {
  const f = failed.get(key);
  return f && f.owner !== owner && !sameGrade(f.grade, shown) ? f.problem : null;
}

const unsaved = new Set<string>();
const warn = (e: BeforeUnloadEvent) => e.preventDefault();

/** While anything isn't saved yet, closing or reloading the page asks first. For points on their way, also once the page has been left for another. */
export function warnBeforeLeaving(key: string, on: boolean) {
  if (on) unsaved.add(key);
  else unsaved.delete(key);
  if (typeof window === "undefined") return;
  // Adding it twice is the same as once.
  if (unsaved.size) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
}
