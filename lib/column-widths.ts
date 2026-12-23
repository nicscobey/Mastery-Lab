// How wide the gradebook's columns are (docs/review/gradebook-column-widths.md).
// The teacher drags a heading's edge, or uses the arrow keys on it. Kept on
// this computer for each class, since the right width depends on the screen.

export type Widths = Record<string, number>;

/** Pixels: the narrowest that still fits a status word, and the widest. The names and the class grade stay in view, so they stop sooner. */
const LIMITS: Record<string, readonly [number, number]> = { name: [112, 480], total: [104, 320] };
const ITEM_LIMITS = [104, 960] as const;

export const widthLimits = (column: string) => LIMITS[column] ?? ITEM_LIMITS;

export function clampWidth(column: string, width: number) {
  const [min, max] = widthLimits(column);
  return Math.round(Math.min(max, Math.max(min, width)));
}

/** What was kept, or nothing where it can't be read. */
export function parseWidths(text: string | null): Widths {
  try {
    const kept: unknown = JSON.parse(text ?? "{}");
    if (!kept || typeof kept !== "object" || Array.isArray(kept)) return {};
    return Object.fromEntries(
      Object.entries(kept)
        .filter(([, w]) => typeof w === "number" && Number.isFinite(w))
        .map(([column, w]) => [column, clampWidth(column, w)]),
    );
  } catch {
    return {};
  }
}

// On a narrower window, the two columns that stay in view leave room for scores.
const SHARE: Record<string, string> = { name: "36vw", total: "22vw" };
const cssWidth = (column: string, width: number) => (SHARE[column] ? `min(${width}px, ${SHARE[column]})` : `${width}px`);

/**
 * The style rules for these columns. Every column has a width: the table is
 * exactly that wide. Only some do (a new item, another unit): the others share
 * the room that's left, as they do with none set. Phones keep their own widths.
 */
export function widthsCss(columns: string[], widths: Widths): string {
  const set = columns.filter((c) => widths[c] !== undefined);
  if (set.length === 0) return "";
  const rules = set.map((c) => {
    const w = cssWidth(c, widths[c]);
    return `.grades-table thead th[data-column=${JSON.stringify(c)}]{width:${w};min-width:${w};max-width:${w}}`;
  });
  const pinned = (["name", "total"] as const).filter((c) => widths[c] !== undefined).map((c) => `--grades-${c}:${cssWidth(c, widths[c])};`);
  if (pinned.length > 0) rules.push(`.grades-scroll{${pinned.join("")}}`);
  if (set.length === columns.length) {
    rules.push(`.grades-table{table-layout:fixed;min-width:0;width:calc(${set.map((c) => cssWidth(c, widths[c])).join(" + ")})}`);
  }
  return `@media screen and (min-width:640px) and (min-height:501px),screen and (min-width:1024px){${rules.join("")}}`;
}
