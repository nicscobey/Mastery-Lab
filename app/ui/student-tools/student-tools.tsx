"use client";

import { Caret } from "@/app/ui/caret";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { SHEETS, type SheetId } from "@/lib/reference-sheets/registry";
import type { ValueCell } from "@/lib/reference-sheets/values";
import {
  clampRect,
  CALC_SIZE,
  defaultMode,
  defaultRect,
  dockWidth,
  layoutKey,
  moveBy,
  parseLayout,
  SHEET_MIN,
  type Rect,
  type ToolsLayout,
  type ToolsMode,
} from "@/lib/student-tools";
import { Calculator, type CalculatorHandle } from "./calculator";
import { SheetViewer } from "./sheet-viewer";

// The student's tools in practice, assessments and their previews
// (docs/one-page-builder-design.md §10): a Calculator button and a Reference
// button in the page's header, and a window for the calculator and for each
// open reference sheet.
//
// - Under 1280 px wide the windows open side by side, docked to the right of
//   the question (the question moves over to make room); at 1280 px and wider
//   they float above the page. The student can switch with "Side by side" /
//   "Floating", shown while a window is open.
// - Floating windows: drag by the title bar, Alt+arrow keys to move, sheets
//   resize from the corner. Every window minimizes and closes.
// - Positions, sizes and the side-by-side choice are kept for the rest of the
//   sitting (reloads included) in sessionStorage, per item; Reset layout puts
//   everything back.
// - The windows are position: fixed. They're rendered right here, or in
//   `container` when the buttons sit inside something that traps fixed
//   children (the test sitting's blurred header): never in a portal to
//   <body>, because on the practice page the whole area is the full-screen
//   element, Safari hides anything outside it, and a new node at the top of
//   <body> would look like an extension to the page-modified check. Opening a
//   window doesn't leave the page (no tab change, no window blur, no
//   full-screen exit), so it never voids a card.

type WindowId = "calculator" | SheetId;
type Viewport = { w: number; h: number };

const PHONE = 640;

function viewportNow(): Viewport {
  return { w: window.innerWidth, h: window.innerHeight };
}

function readLayout(item: string): ToolsLayout {
  try {
    return parseLayout(sessionStorage.getItem(layoutKey(item)));
  } catch {
    return { windows: {} };
  }
}

function writeLayout(item: string, layout: ToolsLayout) {
  try {
    sessionStorage.setItem(layoutKey(item), JSON.stringify(layout));
  } catch {
    // Private mode or full storage: the layout lasts until the page closes.
  }
}

export function StudentTools({
  item,
  sheetIds,
  calculator,
  container,
  onOpenChange,
}: {
  /** What the layout is remembered for, e.g. "practice:<assignment id>". */
  item: string;
  sheetIds: SheetId[];
  calculator: "off" | "basic" | "scientific";
  /** Where to render the windows, when the buttons sit inside something that traps fixed children. */
  container?: React.RefObject<HTMLElement | null>;
  /** Called when the first window opens (true) and when the last one closes (false). */
  onOpenChange?: (open: boolean) => void;
}) {
  // Open windows in the order they opened (their order in the page never
  // changes while open: moving a node during a click drops the click), and
  // the same windows bottom to top, for stacking.
  const [open, setOpen] = useState<WindowId[]>([]);
  const [stack, setStack] = useState<WindowId[]>([]);
  const [minimized, setMinimized] = useState<WindowId[]>([]);
  const [layout, setLayout] = useState<ToolsLayout | null>(null);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  // The bottom of the tool buttons when a window opened: new windows open below it.
  const [toolbarBottom, setToolbarBottom] = useState(96);
  // The sheet menu's place (open) or null (closed).
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);
  // Values clicked on a sheet go into the calculator: through its handle when
  // it's open, or as the line it opens with.
  const calcHandle = useRef<CalculatorHandle>(null);
  const [calcStart, setCalcStart] = useState("");
  const calcButton = useRef<HTMLButtonElement>(null);
  const refButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  // Keep the viewport's size while a window is open.
  const anyOpen = open.length > 0;
  useEffect(() => {
    if (!anyOpen) return;
    const onResize = () => setViewport(viewportNow());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [anyOpen]);

  // The header can wrap once the layout buttons show (or the screen resizes):
  // windows that haven't been moved keep opening below the tool buttons.
  useLayoutEffect(() => {
    if (!anyOpen) return;
    const measure = () => {
      const bottoms = [calcButton.current, refButton.current].flatMap((b) => (b ? [b.getBoundingClientRect().bottom] : []));
      if (bottoms.length) setToolbarBottom(Math.round(Math.max(...bottoms)) + 12);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [anyOpen, viewport]);

  const phone = viewport !== null && viewport.w < PHONE;
  const mode: ToolsMode = phone ? "side" : (layout?.mode ?? (viewport ? defaultMode(viewport.w) : "float"));
  const dock = viewport ? dockWidth(viewport.w) : 0;

  // Side by side: make room for the dock by padding the question's area by
  // however much of it the dock covers (none on phones: the dock covers the page).
  const docked = anyOpen && mode === "side" && !phone;
  useLayoutEffect(() => {
    const area = container?.current;
    if (!area || !docked || !viewport) return;
    const before = area.style.getPropertyValue("padding-right");
    area.style.removeProperty("padding-right");
    const overlap = area.getBoundingClientRect().right - (viewport.w - dock);
    if (overlap > 0) area.style.setProperty("padding-right", `${Math.ceil(overlap) + 16}px`);
    return () => {
      if (before) area.style.setProperty("padding-right", before);
      else area.style.removeProperty("padding-right");
    };
  }, [container, docked, viewport, dock]);

  if (sheetIds.length === 0 && calculator === "off") return null;

  const save = (next: ToolsLayout) => {
    setLayout(next);
    writeLayout(item, next);
  };

  const rectOf = (id: WindowId, l: ToolsLayout, v: Viewport): Rect => {
    const stored = l.windows[id]?.rect;
    if (stored) return clampRect(stored, v);
    if (id === "calculator") return defaultRect("calculator", 0, v, calculator === "basic" ? "basic" : "scientific", toolbarBottom);
    return defaultRect("sheet", sheetIds.indexOf(id), v, "scientific", toolbarBottom);
  };

  const openWindow = (id: WindowId, focus = true) => {
    if (!layout) setLayout(readLayout(item));
    setViewport(viewportNow());
    setTarget(container?.current ?? null);
    setMinimized((m) => m.filter((x) => x !== id));
    setOpen((o) => (o.includes(id) ? o : [...o, id]));
    setStack((o) => [...o.filter((x) => x !== id), id]);
    if (open.length === 0) onOpenChange?.(true);
    // Focus the new window once it's drawn.
    if (focus) requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-tool-window="${id}"]`);
      (el?.querySelector<HTMLElement>("[data-autofocus]") ?? el)?.focus();
    });
  };

  const closeWindow = (id: WindowId) => {
    const next = open.filter((x) => x !== id);
    setOpen(next);
    setStack((o) => o.filter((x) => x !== id));
    setMinimized((m) => m.filter((x) => x !== id));
    if (next.length === 0) onOpenChange?.(false);
    if (id === "calculator") setCalcStart("");
    (id === "calculator" ? calcButton : refButton).current?.focus();
  };

  /** A value clicked (or chosen by keyboard) on a sheet: into the calculator, opening it if needed. */
  const insertValue = (cell: ValueCell, how: "pointer" | "keyboard") => {
    if (open.includes("calculator") && calcHandle.current) {
      setMinimized((m) => m.filter((x) => x !== "calculator"));
      calcHandle.current.insert(cell.insert, how === "pointer");
    } else {
      setCalcStart(cell.insert);
      // By keyboard, focus stays on the sheet's value.
      openWindow("calculator", how === "pointer");
    }
  };
  const onInsert = calculator === "off" ? undefined : insertValue;

  const toggle = (id: WindowId) => (open.includes(id) && !minimized.includes(id) ? closeWindow(id) : openWindow(id));

  const toFront = (id: WindowId) => {
    if (stack[stack.length - 1] !== id) setStack((o) => [...o.filter((x) => x !== id), id]);
  };

  const setRect = (id: WindowId, rect: Rect, persist: boolean) => {
    const base = layout ?? { windows: {} };
    const next = { ...base, windows: { ...base.windows, [id]: { ...base.windows[id], rect } } };
    if (persist) save(next);
    else setLayout(next);
  };

  const setMode = (m: ToolsMode) => save({ ...(layout ?? { windows: {} }), mode: m });

  const resetLayout = () => {
    save({ windows: {} });
    setMinimized([]);
  };

  const topSheet = [...stack].reverse().find((id) => id !== "calculator");

  const windows =
    anyOpen && layout && viewport ? (
      mode === "side" ? (
        <div
          className="fixed inset-y-0 right-0 z-[100] flex flex-col gap-2 border-l border-slate-200 bg-slate-100 p-2 shadow-2xl"
          style={{ width: dock }}
          data-testid="tools-dock"
        >
          {open.map((id) => (
            <ToolWindow
              key={id}
              id={id}
              mode="side"
              minimized={minimized.includes(id)}
              rect={null}
              viewport={viewport}
              calculator={calculator}
              calcStart={calcStart}
              calcHandle={calcHandle}
              onInsert={onInsert}
              active={id === topSheet}
              onFront={() => toFront(id)}
              onMinimize={(min) => setMinimized((m) => (min ? [...m, id] : m.filter((x) => x !== id)))}
              onClose={() => closeWindow(id)}
              onRect={(r, persist) => setRect(id, r, persist)}
            />
          ))}
        </div>
      ) : (
        open.map((id) => (
          <ToolWindow
            key={id}
            id={id}
            mode="float"
            z={stack.indexOf(id)}
            minimized={minimized.includes(id)}
            rect={rectOf(id, layout, viewport)}
            viewport={viewport}
            calculator={calculator}
            calcStart={calcStart}
            calcHandle={calcHandle}
            onInsert={onInsert}
            active={id === topSheet}
            onFront={() => toFront(id)}
            onMinimize={(min) => setMinimized((m) => (min ? [...m, id] : m.filter((x) => x !== id)))}
            onClose={() => closeWindow(id)}
            onRect={(r, persist) => setRect(id, r, persist)}
          />
        ))
      )
    ) : null;

  const openSheets = sheetIds.filter((id) => open.includes(id));

  return (
    <>
      {calculator !== "off" && (
        <button
          ref={calcButton}
          type="button"
          onClick={() => toggle("calculator")}
          aria-expanded={open.includes("calculator")}
          className={secondaryButtonClass}
          data-testid="calculator-button"
        >
          Calculator
        </button>
      )}
      {sheetIds.length > 0 && (
        <div className="relative">
          <button
            ref={refButton}
            type="button"
            onClick={(e) => {
              if (sheetIds.length === 1) return toggle(sheetIds[0]);
              if (menu) return setMenu(null);
              const r = e.currentTarget.getBoundingClientRect();
              setTarget(container?.current ?? null);
              setMenu({ top: r.bottom + 4, right: window.innerWidth - r.right });
            }}
            aria-expanded={sheetIds.length === 1 ? open.includes(sheetIds[0]) : menu !== null}
            aria-controls={sheetIds.length > 1 && menu ? menuId : undefined}
            aria-haspopup={sheetIds.length > 1 ? "menu" : undefined}
            className={secondaryButtonClass}
            data-testid="reference-button"
          >
            Reference{sheetIds.length > 1 && <Caret open={menu !== null} />}
            {openSheets.length > 0 && sheetIds.length > 1 && (
              <span className="ml-1.5 rounded-full bg-slate-900 px-1.5 text-xs text-white">{openSheets.length}</span>
            )}
          </button>
          {menu &&
            sheetIds.length > 1 &&
            (() => {
              const sheetMenu = (
                <SheetMenu
                  id={menuId}
                  at={menu}
                  sheetIds={sheetIds}
                  openIds={openSheets}
                  onPick={(id) => {
                    setMenu(null);
                    toggle(id);
                  }}
                  onClose={() => {
                    setMenu(null);
                    refButton.current?.focus();
                  }}
                />
              );
              // Above the windows, in the same place they're drawn (the header traps fixed children).
              return target ? createPortal(sheetMenu, target) : sheetMenu;
            })()}
        </div>
      )}
      {anyOpen && !phone && (
        <>
          <button
            type="button"
            onClick={() => setMode(mode === "side" ? "float" : "side")}
            className={secondaryButtonClass}
            data-testid="tools-mode"
            data-mode={mode}
            title={mode === "side" ? "Let the windows float above the page" : "Dock the windows next to the question"}
          >
            {mode === "side" ? "Floating windows" : "Side by side"}
          </button>
          <button type="button" onClick={resetLayout} className={secondaryButtonClass} data-testid="tools-reset">
            Reset layout
          </button>
        </>
      )}
      {windows && (target ? createPortal(windows, target) : windows)}
    </>
  );
}

function SheetMenu({
  id,
  at,
  sheetIds,
  openIds,
  onPick,
  onClose,
}: {
  id: string;
  /** Where it opens: just under the Reference button (fixed). */
  at: { top: number; right: number };
  sheetIds: SheetId[];
  openIds: SheetId[];
  onPick: (id: SheetId) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  // Once, on opening: focus the first sheet, and close on a click elsewhere.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[role=menuitemcheckbox]")?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!ref.current?.contains(t) && !t.closest?.('[data-testid="reference-button"]')) close.current();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  return (
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label="Reference sheets"
      style={{ position: "fixed", top: at.top, right: at.right }}
      className="z-[130] w-60 rounded-xl border border-slate-300 bg-white p-1 shadow-lg"
      data-testid="reference-menu"
      onKeyDown={(e) => {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitemcheckbox]") ?? [])];
        const at = items.indexOf(document.activeElement as HTMLElement);
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowDown") items[(at + 1) % items.length]?.focus();
        else if (e.key === "ArrowUp") items[(at - 1 + items.length) % items.length]?.focus();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {sheetIds.map((sid) => {
        const s = SHEETS.find((x) => x.id === sid)!;
        const isOpen = openIds.includes(sid);
        return (
          <button
            key={sid}
            type="button"
            role="menuitemcheckbox"
            aria-checked={isOpen}
            onClick={() => onPick(sid)}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
          >
            <span className="w-4 text-brand-700" aria-hidden>
              {isOpen ? "✓" : ""}
            </span>
            {s.title}
          </button>
        );
      })}
    </div>
  );
}

function ToolWindow({
  id,
  mode,
  z = 0,
  minimized,
  rect,
  viewport,
  calculator,
  calcStart,
  calcHandle,
  onInsert,
  active,
  onFront,
  onMinimize,
  onClose,
  onRect,
}: {
  id: WindowId;
  mode: ToolsMode;
  z?: number;
  minimized: boolean;
  rect: Rect | null;
  viewport: Viewport;
  calculator: "off" | "basic" | "scientific";
  calcStart: string;
  calcHandle: React.RefObject<CalculatorHandle | null>;
  onInsert?: (cell: ValueCell, how: "pointer" | "keyboard") => void;
  active: boolean;
  onFront: () => void;
  onMinimize: (minimized: boolean) => void;
  onClose: () => void;
  onRect: (rect: Rect, persist: boolean) => void;
}) {
  const titleId = useId();
  const drag = useRef<{ kind: "move" | "resize"; x: number; y: number; start: Rect } | null>(null);
  const isCalc = id === "calculator";
  const title = isCalc ? "Calculator" : SHEETS.find((s) => s.id === id)!.title;
  const floating = mode === "float" && rect !== null;

  const startDrag = (kind: "move" | "resize", e: React.PointerEvent<HTMLElement>) => {
    if (!floating || e.button !== 0) return;
    if (kind === "move" && (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, x: e.clientX, y: e.clientY, start: rect };
  };
  const next = (e: React.PointerEvent<HTMLElement>): Rect | null => {
    const d = drag.current;
    if (!d) return null;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    return d.kind === "move"
      ? clampRect({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }, viewport)
      : clampRect({ ...d.start, w: Math.max(SHEET_MIN.w, d.start.w + dx), h: Math.max(SHEET_MIN.h, d.start.h + dy) }, viewport);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const r = next(e);
    if (r) onRect(r, false);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const r = next(e);
    drag.current = null;
    if (r) onRect(r, true);
  };

  const calcSize = CALC_SIZE[calculator === "basic" ? "basic" : "scientific"];
  const style: React.CSSProperties = floating
    ? {
        position: "fixed",
        left: rect.x,
        top: rect.y,
        width: isCalc ? Math.min(calcSize.w, viewport.w) : rect.w,
        height: minimized ? undefined : isCalc ? Math.min(calcSize.h, viewport.h) : rect.h,
        zIndex: 100 + z,
      }
    : {};

  const iconButton = "flex size-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-200 hover:text-slate-900";

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      style={style}
      className={`flex flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
        floating ? "" : minimized ? "shrink-0" : "min-h-0 flex-1"
      }`}
      data-tool-window={id}
      data-testid={isCalc ? "calculator-window" : "reference-panel"}
      data-sheet={isCalc ? undefined : id}
      onPointerDownCapture={onFront}
      onFocusCapture={onFront}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={(e) => {
        if (e.altKey && floating) {
          const r = moveBy(rect, e.key, viewport);
          if (r) {
            e.preventDefault();
            e.stopPropagation();
            onRect(r, true);
          }
          return;
        }
        // In full screen, Esc makes the browser leave full screen; the window
        // stays open so the practice page's 5-second grace applies (practice §4.5).
        if (e.key === "Escape" && !document.fullscreenElement) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header
        className={`flex shrink-0 items-center gap-1 border-b border-slate-200 bg-slate-50 py-1 pr-1 pl-3 select-none ${floating ? "cursor-move touch-none" : ""}`}
        onPointerDown={(e) => startDrag("move", e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        data-testid="tool-titlebar"
      >
        <h2 id={titleId} className="mr-auto truncate text-sm font-semibold text-slate-900">
          {title}
        </h2>
        <button
          type="button"
          onClick={() => onMinimize(!minimized)}
          className={iconButton}
          aria-label={minimized ? `Restore ${title}` : `Minimize ${title}`}
          title={minimized ? "Restore" : "Minimize"}
          data-testid="tool-minimize"
        >
          {minimized ? "▢" : "–"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className={iconButton}
          aria-label={`Close ${title}`}
          title="Close"
          data-testid={isCalc ? "calculator-close" : "reference-close"}
        >
          ✕
        </button>
      </header>
      {/* Hidden, not removed, while minimized: the calculator keeps its line and history. */}
      <div className={minimized ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
        {isCalc ? (
          <Calculator kind={calculator === "basic" ? "basic" : "scientific"} initialLine={calcStart} handle={calcHandle} />
        ) : (
          <SheetViewer sheet={id} active={active} onInsert={onInsert} />
        )}
      </div>
      {!minimized && floating && !isCalc && (
        <div
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize touch-none"
          onPointerDown={(e) => startDrag("resize", e)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-hidden
          data-testid="tool-resize"
        >
          <svg viewBox="0 0 16 16" className="size-4 text-slate-400">
            <path d="M15 6 6 15M15 11l-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" />
          </svg>
        </div>
      )}
    </section>
  );
}
