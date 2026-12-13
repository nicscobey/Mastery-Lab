"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SHEETS, type SheetId } from "@/lib/reference-sheets/registry";
import { isGridKey, nextCell, valueCells, type ValueCell } from "@/lib/reference-sheets/values";
import { SHEET_VIEWS, valueBox } from "@/app/ui/reference-sheets/sheets";

// One reference sheet inside its tool window (docs/one-page-builder-design.md
// §10.2; zoom as in docs/assessments-design.md §4.4).
//
// Zoom: the − and + buttons, the + and − keys (with or without Ctrl/⌘), a
// trackpad pinch (Ctrl+wheel in Chrome, Edge and Firefox; gesture events in
// Safari) and two-finger pinch on touch screens. All of these are caught in
// the window so they zoom the sheet, not the page. Ctrl/⌘ + and − also work
// with focus outside the windows: they zoom the sheet used last (`active`),
// so the page itself never zooms. Pan: drag, scroll or the arrow keys
// (without Alt: Alt+arrow moves the window). 0 fits the sheet.
//
// Values (with `onInsert`, when the calculator is allowed): the atomic masses
// and electronegativity values are buttons over the drawing. A click that
// doesn't drag inserts the value; by keyboard, Tab reaches the values once,
// the arrow keys (and Home/End) move around the table, Enter inserts. A short
// "Inserted 22.990" note confirms it. Decisions: docs/review/sheet-insert.md.

type View = { scale: number; x: number; y: number };

const ZOOM_STEP = 1.25;
const MAX_ZOOM = 8; // times the fitted size
const PAN_STEP = 80;

// Safari's trackpad pinch events (not in the DOM typings).
type GestureEvent = Event & { scale: number; clientX: number; clientY: number };

export function SheetViewer({
  sheet,
  active,
  onInsert,
}: {
  sheet: SheetId;
  active: boolean;
  /** Puts a value into the calculator; without it the sheet is plain. */
  onInsert?: (cell: ValueCell, how: "pointer" | "keyboard") => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const { width: sheetW, height: sheetH, Sheet } = SHEET_VIEWS[sheet];

  // `size` is only ever set to a real size (both sides above 0), so these never divide by zero.
  const fitScale = size ? Math.min(size.w / sheetW, size.h / sheetH) : 1;
  const fitted = useCallback(
    (s: { w: number; h: number }): View => {
      const scale = Math.min(s.w / sheetW, s.h / sheetH);
      return { scale, x: (s.w - sheetW * scale) / 2, y: (s.h - sheetH * scale) / 2 };
    },
    [sheetW, sheetH],
  );
  const shown = view ?? (size ? fitted(size) : null);

  // Clickable values, the one Tab reaches (the rest by arrow keys), and the note.
  const cells = useMemo(() => (onInsert ? valueCells(sheet) : []), [sheet, onInsert]);
  const [current, setCurrent] = useState<string | null>(null);
  const tabStop = current ?? cells[0]?.key ?? null;
  const [note, setNote] = useState<string | null>(null);
  const noteTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);
  // A press on a value: inserted on release unless it became a drag.
  const press = useRef<{ x: number; y: number; key: string; moved: boolean } | null>(null);

  const pick = (key: string, how: "pointer" | "keyboard") => {
    const cell = cells.find((c) => c.key === key);
    if (!cell || !onInsert) return;
    onInsert(cell, how);
    setCurrent(key);
    setNote(`Inserted ${cell.insert}`);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(null), 3000);
  };

  // Pointers down on the sheet (drag with one, pinch with two).
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number } | null>(null);

  // Live values for the native listeners below.
  const live = useRef({ view: shown, size, fitScale, active });
  useLayoutEffect(() => {
    live.current = { view: shown, size, fitScale, active };
  });

  /** Keeps at least part of the sheet on screen. */
  const clamp = useCallback(
    (v: View): View => {
      const s = live.current.size;
      if (!s) return v;
      const w = sheetW * v.scale;
      const h = sheetH * v.scale;
      const margin = 60;
      const cx = (lo: number, hi: number, n: number) => Math.min(Math.max(n, lo), hi);
      return {
        scale: v.scale,
        x: w <= s.w ? cx(0, s.w - w, v.x) : cx(s.w - w - margin, margin, v.x),
        y: h <= s.h ? cx(0, s.h - h, v.y) : cx(s.h - h - margin, margin, v.y),
      };
    },
    [sheetW, sheetH],
  );

  const update = useCallback(
    (fn: (v: View) => View) => {
      const v = live.current.view;
      if (!v) return;
      const next = clamp(fn(v));
      live.current.view = next;
      setView(next);
    },
    [clamp],
  );

  /** Zooms by `factor` around a point in the viewport (default: its center). */
  const zoomBy = useCallback(
    (factor: number, at?: { x: number; y: number }) => {
      const { size: s, fitScale: fit } = live.current;
      if (!s) return;
      update((v) => {
        const scale = Math.min(Math.max(v.scale * factor, fit * 0.5), fit * MAX_ZOOM);
        const p = at ?? { x: s.w / 2, y: s.h / 2 };
        const k = scale / v.scale;
        return { scale, x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k };
      });
    },
    [update],
  );

  const fit = useCallback(() => setView(null), []);

  // The viewport's size. A resized window fits the sheet again.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    // A viewport with no size yet (not laid out, or squashed) isn't a size: the
    // sheet waits, the zoom reads 100%, and the observer measures again once it has one.
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize(w > 0 && h > 0 ? { w, h } : null);
      setView(null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Wheel, trackpad pinch and keys: native listeners, so preventDefault works
  // (React's wheel listener is passive) and the page itself never zooms.
  useEffect(() => {
    const root = rootRef.current;
    const viewport = viewportRef.current;
    if (!root || !viewport) return;
    const local = (clientX: number, clientY: number) => {
      const r = viewport.getBoundingClientRect();
      return { x: clientX - r.left, y: clientY - r.top };
    };
    let gesture: { last: number } | null = null;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (e.ctrlKey || e.metaKey) {
        if (gesture) return; // Safari: handled by the gesture events
        zoomBy(Math.exp(-e.deltaY * unit * 0.01), local(e.clientX, e.clientY));
      } else {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        update((v) => ({ ...v, x: v.x - dx * unit, y: v.y - dy * unit }));
      }
    };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gesture = { last: (e as GestureEvent).scale || 1 };
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEvent;
      if (!gesture || touches.current.size > 1) return; // touch pinch: handled by pointers
      const factor = g.scale / gesture.last;
      gesture.last = g.scale;
      zoomBy(factor, local(g.clientX, g.clientY));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gesture = null;
    };
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.altKey) return;
      const inside = root.contains(document.activeElement);
      // Ctrl/⌘ +, − and 0 work anywhere for the sheet used last (so the page
      // never zooms); plain keys only with focus on this sheet, so arrows still
      // move between answers and the calculator's keys still type.
      if (mod ? !(inside || live.current.active) : !inside) return;
      if (!mod && document.activeElement instanceof HTMLButtonElement && e.key.startsWith("Arrow")) return;
      if (e.key === "+" || e.key === "=") zoomBy(ZOOM_STEP);
      else if (e.key === "-" || e.key === "_") zoomBy(1 / ZOOM_STEP);
      else if (e.key === "0") fit();
      else if (mod) return;
      else if (e.key === "ArrowLeft") update((v) => ({ ...v, x: v.x + PAN_STEP }));
      else if (e.key === "ArrowRight") update((v) => ({ ...v, x: v.x - PAN_STEP }));
      else if (e.key === "ArrowUp") update((v) => ({ ...v, y: v.y + PAN_STEP }));
      else if (e.key === "ArrowDown") update((v) => ({ ...v, y: v.y - PAN_STEP }));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };

    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("gesturestart", onGestureStart, { passive: false });
    root.addEventListener("gesturechange", onGestureChange, { passive: false });
    root.addEventListener("gestureend", onGestureEnd, { passive: false });
    // On the window, capturing, so Ctrl/⌘ +/− zoom the sheet wherever focus is.
    window.addEventListener("keydown", onKey, true);
    return () => {
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("gesturestart", onGestureStart);
      root.removeEventListener("gesturechange", onGestureChange);
      root.removeEventListener("gestureend", onGestureEnd);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [zoomBy, update, fit]);

  // Drag to pan; two fingers to pinch.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const value = (e.target as Element).closest?.("[data-value]")?.getAttribute("data-value");
    press.current = touches.current.size === 1 && value ? { x: e.clientX, y: e.clientY, key: value, moved: false } : null;
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const previous = touches.current.get(e.pointerId);
    if (!previous) return;
    const point = { x: e.clientX, y: e.clientY };
    touches.current.set(e.pointerId, point);
    if (press.current && Math.hypot(point.x - press.current.x, point.y - press.current.y) > 6) press.current.moved = true;
    if (touches.current.size === 1) {
      update((v) => ({ ...v, x: v.x + point.x - previous.x, y: v.y + point.y - previous.y }));
    } else if (touches.current.size === 2 && pinch.current) {
      const [a, b] = [...touches.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const r = e.currentTarget.getBoundingClientRect();
      if (pinch.current.distance > 0) {
        zoomBy(distance / pinch.current.distance, { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top });
      }
      pinch.current = { distance };
    }
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    // A click on a value (not a drag, not a pinch) inserts it.
    if (e.type === "pointerup" && press.current && !press.current.moved && touches.current.size === 1) pick(press.current.key, "pointer");
    press.current = null;
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
  };

  /** Arrow keys on a value: move to the next one, focus it, and pan it into view. */
  const onValueKey = (e: React.KeyboardEvent<HTMLButtonElement>, key: string) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !isGridKey(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const next = nextCell(cells, key, e.key);
    setCurrent(next);
    rootRef.current?.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus({ preventScroll: true });
    const cell = cells.find((c) => c.key === next);
    const box = cell ? valueBox(sheet, cell) : null;
    const { size: s, view: v } = live.current;
    if (!box || !s || !v) return;
    const left = v.x + box.x * v.scale;
    const top = v.y + box.y * v.scale;
    const right = left + box.w * v.scale;
    const bottom = top + box.h * v.scale;
    if (left >= 0 && top >= 0 && right <= s.w && bottom <= s.h) return;
    update((w) => ({ ...w, x: s.w / 2 - (box.x + box.w / 2) * w.scale, y: s.h / 2 - (box.y + box.h / 2) * w.scale }));
  };

  const title = SHEETS.find((s) => s.id === sheet)!.title;
  const ratio = shown ? shown.scale / fitScale : 1;
  const pct = Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 100) : 100;
  const iconButton =
    "flex size-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-base font-medium text-slate-700 hover:bg-slate-50";

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
      <div
        ref={viewportRef}
        className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden bg-slate-100 outline-none select-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        aria-label={`${title}. Drag or use the arrow keys to move; + and − to zoom.`}
        role="region"
        tabIndex={0}
      >
        {shown && (
          <div
            className="absolute top-0 left-0 origin-top-left shadow-sm"
            data-testid="reference-sheet"
            style={{ width: sheetW, height: sheetH, transform: `translate(${shown.x}px, ${shown.y}px) scale(${shown.scale})` }}
          >
            <Sheet />
            {cells.length > 0 && (
              <div role="group" aria-label={`${title} values: Enter puts one in the calculator; arrow keys move.`} data-testid="sheet-values">
                {cells.map((c) => {
                  const box = valueBox(sheet, c);
                  if (!box) return null;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      data-value={c.key}
                      tabIndex={c.key === tabStop ? 0 : -1}
                      aria-label={`${c.name}, ${c.what} ${c.printed}. Insert into the calculator`}
                      // Keyboard (Enter/Space) only: a pointer click is handled on release, so a drag never inserts.
                      onClick={(e) => e.detail === 0 && pick(c.key, "keyboard")}
                      onKeyDown={(e) => onValueKey(e, c.key)}
                      onFocus={() => setCurrent(c.key)}
                      className="absolute cursor-pointer rounded-[3px] hover:bg-brand-500/15 focus-visible:bg-brand-500/15 focus-visible:outline-[5px] focus-visible:outline-brand-500"
                      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5 border-t border-slate-200 px-3 py-1.5">
        <p className="mr-auto min-w-0 truncate text-xs" role="status" aria-live="polite" data-testid="sheet-note">
          {note ? (
            <span className="font-medium text-accent-800">{note}</span>
          ) : (
            <span className="hidden text-slate-500 sm:inline">
              {cells.length > 0 ? "Click a value to insert it · drag to move · + and − to zoom" : "Drag to move · pinch or + and − to zoom"}
            </span>
          )}
        </p>
        <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} className={iconButton} aria-label="Zoom out" title="Zoom out (−)">
          −
        </button>
        <button
          type="button"
          onClick={fit}
          data-testid="reference-zoom"
          className="h-8 min-w-14 rounded-lg px-2 text-sm text-slate-600 tabular-nums hover:bg-slate-100"
          aria-label={`Zoom ${pct}%. Fit the sheet`}
          title="Fit the sheet (0)"
        >
          {pct}%
        </button>
        <button type="button" onClick={() => zoomBy(ZOOM_STEP)} className={iconButton} aria-label="Zoom in" title="Zoom in (+)">
          +
        </button>
      </div>
    </div>
  );
}
