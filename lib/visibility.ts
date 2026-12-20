// Show / hide on the Units list (docs/units-page-design.md §1, U1): what an
// item's or a unit's eye says, worked out from what's stored. Graded work is
// shown to a period by its live per-period row; a resource by its flag.

/** An item's state for its eye button and the words at the start of its detail line. */
export type ItemVisibility = {
  hidden: boolean;
  /** Shown to only these periods ("P2 · P3"); null: every period. */
  only: string | null;
  /** Every period it's shown to opens later: the soonest. */
  showsAt: string | null;
};

export const HIDDEN: ItemVisibility = { hidden: true, only: null, showsAt: null };
export const SHOWN: ItemVisibility = { hidden: false, only: null, showsAt: null };

/**
 * From an item's per-period rows: hidden when no live period has it; "only"
 * when some live periods don't; "shows on" when every row opens later.
 * Rows for archived periods don't count.
 */
export function itemVisibility(
  rows: { periodId: string; opensAt: string | null; archived: boolean }[],
  periods: { id: string; label: string }[],
  now: Date,
  periodsLabel: (labels: string[]) => string,
): ItemVisibility {
  const livePeriods = new Set(periods.map((p) => p.id));
  const live = rows.filter((r) => !r.archived && livePeriods.has(r.periodId));
  if (live.length === 0) return HIDDEN;
  const shownTo = new Set(live.map((r) => r.periodId));
  const only =
    shownTo.size < livePeriods.size ? periodsLabel(periods.filter((p) => shownTo.has(p.id)).map((p) => p.label)) : null;
  const opens = live.map((r) => (r.opensAt ? Date.parse(r.opensAt) : 0));
  const later = opens.every((t) => t > now.getTime());
  return { hidden: false, only, showsAt: later ? new Date(Math.min(...opens)).toISOString() : null };
}

export type UnitVisibility = "shown" | "hidden" | "scheduled";

export function unitVisibility(unit: { hidden?: boolean; showsAt?: string | null }, now: Date): UnitVisibility {
  if (unit.hidden) return "hidden";
  if (unit.showsAt && Date.parse(unit.showsAt) > now.getTime()) return "scheduled";
  return "shown";
}

/** The words a screen reader hears and a tooltip shows: the state, then what a click does. */
export function eyeLabel(v: ItemVisibility, when: (iso: string) => string): string {
  if (v.hidden) return "Hidden from students. Click to show.";
  const to = v.only ? `Shown to only ${v.only}` : "Shown to students";
  if (v.showsAt) return `${v.only ? `${to}, from` : "Shows"} ${when(v.showsAt)}. Click to hide.`;
  return `${to}. Click to hide.`;
}

/** "Show to 3 periods", "Show to 1 period". */
export const showButtonLabel = (count: number) => `Show to ${count} ${count === 1 ? "period" : "periods"}`;
