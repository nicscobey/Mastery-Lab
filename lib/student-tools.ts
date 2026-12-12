// The student's tool windows: the calculator and the reference sheets
// (docs/one-page-builder-design.md §10.2). Pure layout rules, so they can be
// unit tested; app/ui/student-tools draws them.
//
// - Under 1280 px wide the windows open side by side, docked to the right of
//   the question; at 1280 px and wider they float. The student can switch.
// - Floating windows are dragged by the title bar (or moved with Alt+arrow
//   keys), stay inside the page, and sheet windows resize from the corner.
// - Positions, sizes and the side-by-side choice are kept in
//   sessionStorage for the rest of the sitting (reloads included), per item.

export type ToolsMode = "side" | "float";
export type Rect = { x: number; y: number; w: number; h: number };
export type WindowState = { rect?: Rect };
export type ToolsLayout = { mode?: ToolsMode; windows: Record<string, WindowState> };

export const FLOAT_FROM = 1280;
export const MOVE_STEP = 24;
export const CALC_SIZE = { basic: { w: 288, h: 420 }, scientific: { w: 360, h: 520 } } as const;
export const SHEET_MIN = { w: 320, h: 240 };
/** Part of a window (its title bar) that always stays on screen. */
const KEEP = { w: 120, h: 44 };

export function defaultMode(viewportWidth: number): ToolsMode {
  return viewportWidth < FLOAT_FROM ? "side" : "float";
}

/** The side-by-side dock's width: about 40% of the screen, full width on phones. */
export function dockWidth(viewportWidth: number): number {
  if (viewportWidth < 640) return viewportWidth;
  return Math.round(Math.min(560, Math.max(320, viewportWidth * 0.4)));
}

/**
 * Where a window first opens when floating: just below `top` (the bottom of
 * the page's tool buttons, so the header stays usable). The calculator sits
 * at the right; sheets cascade from the left, each 32 px further in.
 */
export function defaultRect(
  kind: "calculator" | "sheet",
  index: number,
  viewport: { w: number; h: number },
  calculator: "basic" | "scientific" = "scientific",
  top = 96,
): Rect {
  const y = Math.max(0, Math.min(top, viewport.h - 240));
  if (kind === "calculator") {
    const size = CALC_SIZE[calculator];
    return clampRect({ x: viewport.w - size.w - 24, y, ...size }, viewport);
  }
  const w = Math.min(Math.round(viewport.w * 0.55), 900);
  // Each sheet 32 px further in, as far as its whole window still fits on screen.
  const room = viewport.h - y - 16 - SHEET_MIN.h;
  const step = Math.max(0, Math.min(32 * (index % 6), room));
  const h = Math.min(Math.round(viewport.h * 0.7), Math.max(SHEET_MIN.h, viewport.h - y - step - 16), 680);
  return clampRect({ x: 24 + 32 * (index % 6), y: y + step, w, h }, viewport);
}

/** Keeps a window's title bar inside the page and its size sensible. */
export function clampRect(r: Rect, viewport: { w: number; h: number }): Rect {
  const w = Math.max(Math.min(r.w, viewport.w), Math.min(SHEET_MIN.w, viewport.w));
  const h = Math.max(Math.min(r.h, viewport.h), Math.min(SHEET_MIN.h, viewport.h));
  const x = Math.min(Math.max(r.x, KEEP.w - w), viewport.w - KEEP.w);
  const y = Math.min(Math.max(r.y, 0), viewport.h - KEEP.h);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/** Alt+arrow: moves a window one step. */
export function moveBy(r: Rect, key: string, viewport: { w: number; h: number }): Rect | null {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  if (!d) return null;
  return clampRect({ ...r, x: r.x + d[0] * MOVE_STEP, y: r.y + d[1] * MOVE_STEP }, viewport);
}

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Reads a stored layout; anything unexpected is dropped, never thrown. */
export function parseLayout(text: string | null): ToolsLayout {
  const empty: ToolsLayout = { windows: {} };
  if (!text) return empty;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return empty;
  }
  if (!raw || typeof raw !== "object") return empty;
  const r = raw as { mode?: unknown; windows?: unknown };
  const out: ToolsLayout = { windows: {} };
  if (r.mode === "side" || r.mode === "float") out.mode = r.mode;
  if (r.windows && typeof r.windows === "object") {
    for (const [id, value] of Object.entries(r.windows as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const v = value as { rect?: Partial<Rect> };
      const state: WindowState = {};
      const rect = v.rect;
      if (rect && isNum(rect.x) && isNum(rect.y) && isNum(rect.w) && isNum(rect.h) && rect.w > 0 && rect.h > 0) {
        state.rect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
      }
      out.windows[id] = state;
    }
  }
  return out;
}

export const layoutKey = (item: string) => `stemwise:tools:${item}`;
