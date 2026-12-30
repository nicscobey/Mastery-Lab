import { atMostTwoDecimals } from "@/lib/two-decimals";

// Extra credit for stars (docs/game-mode-design.md, GS3): types and words.
// The database works out each student's points from their stars when read;
// it's its own item and never changes a practice's own grade. Safe in client
// components.

export type ExtraCreditItem = {
  id: string;
  /** For one unit, or for one practice (its review). */
  unitId: string | null;
  reviewId: string | null;
  categoryId: string;
  points: number;
  starTarget: number;
  countAfterDue: boolean;
  showBeforeDue: boolean;
  showTarget: boolean;
  enabled: boolean;
};

export type ExtraCreditSettings = Partial<Omit<ExtraCreditItem, "id">>;

export const POINTS_MAX = 100;
export const TARGET_MAX = 10000;

/** The database's names for the settings. */
export function extraCreditPayload(s: ExtraCreditSettings) {
  const keys: [keyof ExtraCreditSettings, string][] = [
    ["unitId", "unit_id"],
    ["reviewId", "review_id"],
    ["categoryId", "category_id"],
    ["points", "points"],
    ["starTarget", "star_target"],
    ["countAfterDue", "count_after_due"],
    ["showBeforeDue", "show_before_due"],
    ["showTarget", "show_target"],
    ["enabled", "enabled"],
  ];
  const out: Record<string, string | number | boolean> = {};
  for (const [k, db] of keys) {
    const v = s[k];
    if (v !== undefined && v !== null) out[db] = v;
  }
  return out;
}

/** A row of star_extra_credit. */
export function toExtraCreditItem(r: Record<string, unknown>): ExtraCreditItem {
  return {
    id: String(r.id),
    unitId: (r.unit_id as string | null) ?? null,
    reviewId: (r.review_id as string | null) ?? null,
    categoryId: String(r.category_id),
    points: Number(r.points),
    starTarget: Number(r.star_target),
    countAfterDue: r.count_after_due === true,
    showBeforeDue: r.show_before_due === true,
    showTarget: r.show_target === true,
    enabled: r.enabled === true,
  };
}

const num2 = (n: number) => String(Math.round(n * 100) / 100);

/** "1.5 / 2". */
export const extraCreditText = (earned: number, possible: number) => `${num2(earned)} / ${num2(possible)}`;

/** Whole numbers or up to two decimals, more than 0 and at most 100. */
export function validPoints(n: number) {
  return n > 0 && n <= POINTS_MAX && atMostTwoDecimals(n);
}
export const validTarget = (n: number) => Number.isInteger(n) && n >= 1 && n <= TARGET_MAX;
