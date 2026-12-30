import type { Grade } from "@/lib/test-grading";

// Points saved from this browser tab, and when (docs/review/points-stay.md).
// A page can be read from the database just before a save and arrive just after
// it: its older points must not replace the ones that were saved.

const saved = new Map<string, { grade: Grade; at: number }>();

/** `at`: the server's clock, once the save was in. */
export function rememberSaved(key: string, grade: Grade, at: number) {
  saved.set(key, { grade, at });
}

/** The newer of what a page says and what was saved here. `readAt`: the server's clock, before the page was read. */
export function latestGrade(key: string, fromPage: Grade, readAt: number): Grade {
  const mine = saved.get(key);
  return mine && readAt < mine.at ? mine.grade : fromPage;
}

const sending = new Set<string>();
const warn = (e: BeforeUnloadEvent) => e.preventDefault();

/** While any points are on their way, closing or reloading the page asks first. Also once the page has been left for another. */
export function warnWhileSaving(key: string, on: boolean) {
  if (on) sending.add(key);
  else sending.delete(key);
  // Adding it twice is the same as once.
  if (sending.size) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
}
