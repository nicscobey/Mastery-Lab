// Dates on assigned work wait for a click (docs/ux-principles.md §5): what
// differs from the saved dates, and the words that say so. Used by
// app/ui/confirm-dates.tsx. Times are read in the browser's zone, like the
// fields themselves.

/** An assigned period's dates. A kind of work without one of them leaves it out. */
export type WorkDates = {
  opensAt?: string | null;
  dueAt?: string | null;
  /** When the grade locks (assessments, practice), and what happens then. */
  locksAt?: string | null;
  afterLock?: "closed" | "practice";
  /** The last time to hand in. */
  closesAt?: string | null;
};
type Field = "opensAt" | "dueAt" | "locksAt" | "closesAt";
const FIELDS: Field[] = ["opensAt", "dueAt", "locksAt", "closesAt"];

/** The fields hold whole minutes, so a saved time's seconds never count as a change. */
const minute = (iso: string | null | undefined) => (iso ? Math.floor(Date.parse(iso) / 60_000) : null);

/** Which of the dates differ. What happens after the lock only counts when there is one. */
export function changedDates(saved: WorkDates, next: WorkDates): (Field | "afterLock")[] {
  const out: (Field | "afterLock")[] = FIELDS.filter((f) => minute(saved[f]) !== minute(next[f]));
  if (next.locksAt && saved.afterLock !== next.afterLock) out.push("afterLock");
  return out;
}

const dayOf = (iso: string, now: number, zone?: string) => {
  const year = (t: string | number) => new Date(t).toLocaleDateString("en-US", { year: "numeric", timeZone: zone });
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: zone,
    ...(year(iso) === year(now) ? {} : { year: "numeric" }),
  });
};
const timeOf = (iso: string, zone?: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }).replace(/\u202f/g, " ");

/**
 * What's still true, the button that changes it, and what can't be undone.
 * `oneWay`: once this work opens, its dates can only move later (assessments).
 */
export function confirmWords(
  label: string,
  saved: WorkDates,
  next: WorkDates,
  { now, oneWay = false, zone }: { now: number; oneWay?: boolean; zone?: string },
): { still: string; button: string; warning: string | null } {
  const changed = changedDates(saved, next);
  const when = (iso: string) => `${dayOf(iso, now, zone)}, ${timeOf(iso, zone)}`;
  const is = (f: Field | "afterLock") => changed.includes(f);

  // The button names the change that matters most to students.
  let still: string;
  let button: string;
  if (is("dueAt")) {
    still = saved.dueAt ? `${label} is still due ${when(saved.dueAt)}.` : `${label} still has no due time.`;
    if (!next.dueAt) button = `Remove ${label}’s due time`;
    else if (saved.dueAt && dayOf(saved.dueAt, now, zone) === dayOf(next.dueAt, now, zone)) button = `Make ${label} due at ${timeOf(next.dueAt, zone)}`;
    else button = saved.dueAt ? `Move ${label} to ${dayOf(next.dueAt, now, zone)}` : `Make ${label} due ${dayOf(next.dueAt, now, zone)}`;
  } else if (is("opensAt")) {
    still = saved.opensAt ? `${label} still ${Date.parse(saved.opensAt) <= now ? "opened" : "opens"} ${when(saved.opensAt)}.` : `${label} still has no opening time.`;
    button = next.opensAt && Date.parse(next.opensAt) > now ? `Open ${label} ${when(next.opensAt)}` : `Open ${label} now`;
  } else if (is("locksAt")) {
    still = saved.locksAt ? `${label}’s grade still locks ${when(saved.locksAt)}.` : `${label}’s grade still never locks.`;
    button = next.locksAt ? `Lock ${label}’s grade ${dayOf(next.locksAt, now, zone)}` : `Never lock ${label}’s grade`;
  } else if (is("closesAt")) {
    still = saved.closesAt ? `${label} can still hand in until ${when(saved.closesAt)}.` : `${label} can still hand in at any time.`;
    button = next.closesAt ? `Stop taking ${label}’s work ${dayOf(next.closesAt, now, zone)}` : `Let ${label} hand in any time`;
  } else {
    still = saved.afterLock === "practice" ? `${label} can still practice after the grade locks.` : `${label} still closes when the grade locks.`;
    button = next.afterLock === "practice" ? `Let ${label} keep practicing` : `Close ${label} when the grade locks`;
  }

  const opened = Boolean(saved.opensAt) && Date.parse(saved.opensAt!) <= now;
  const opensNow = !opened && is("opensAt") && Boolean(next.opensAt) && Date.parse(next.opensAt!) <= now;
  const warning = opensNow
    ? `Students can start right away.${oneWay ? " After that, its dates can only move later." : ""}`
    : oneWay && opened && (is("dueAt") || is("locksAt"))
      ? "It’s open, so you can’t set an earlier date once you do this."
      : null;
  return { still, button, warning };
}
