"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { SHEETS, type SheetId } from "@/lib/reference-sheets/registry";
import { SHEET_VIEWS } from "./sheets";

// The Reference button and its panel (docs/assessments-design.md §4.4).
// The panel is position: fixed. By default it's rendered right here in the
// page, not in a portal to <body>: on the practice page the whole document is
// the full-screen element, Safari hides anything outside the full-screen
// element, and a new node at the top of <body> would look like an extension
// to the page-modified check. A page whose button sits inside something that
// traps fixed children (a transform, filter or backdrop-filter, like the
// test sitting's blurred header, which squashed the panel to the header's
// height) passes `container`: the panel is portaled there instead (the test
// sitting passes its test area, which is also its full-screen element).
// Opening a sheet doesn't leave the page (no tab change, no window blur, no
// full-screen exit), so it never voids a card.
//
// Zoom: the − and + buttons, the + and − keys (with or without Ctrl/⌘), a
// trackpad pinch (Ctrl+wheel in Chrome, Edge and Firefox; gesture events in
// Safari) and two-finger pinch on touch screens. All of these are caught in
// the panel so they zoom the sheet, not the page. Pan: drag, scroll or the
// arrow keys. 0 fits the sheet.

type View = { scale: number; x: number; y: number };

const ZOOM_STEP = 1.25;
const MAX_ZOOM = 8; // times the fitted size
const PAN_STEP = 80;

// Safari's trackpad pinch events (not in the DOM typings).
type GestureEvent = Event & { scale: number; clientX: number; clientY: number };

export function ReferenceSheets({
  sheetIds,
  onOpenChange,
  container,
}: {
  sheetIds: SheetId[];
  onOpenChange?: (open: boolean) => void;
  /** Where to render the panel, when the button sits inside something that traps fixed children. */
  container?: React.RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  if (sheetIds.length === 0) return null;
  const current = sheet && sheetIds.includes(sheet) ? sheet : sheetIds[0];

  const toggle = (next: boolean) => {
    if (next) setTarget(container?.current ?? null);
    setOpen(next);
    onOpenChange?.(next);
    if (!next) buttonRef.current?.focus();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => toggle(!open)}
        aria-expanded={open}
        className={secondaryButtonClass}
        data-testid="reference-button"
      >
        Reference
      </button>
      {open &&
        (() => {
          const panel = <ReferencePanel sheetIds={sheetIds} current={current} onSheet={setSheet} onClose={() => toggle(false)} />;
          return target ? createPortal(panel, target) : panel;
        })()}
    </>
  );
}

function ReferencePanel({
  sheetIds,
  current,
  onSheet,
  onClose,
}: {
  sheetIds: SheetId[];
  current: SheetId;
  onSheet: (id: SheetId) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // Each sheet keeps its own zoom and position while the panel is open.
  const [views, setViews] = useState<Partial<Record<SheetId, View>>>({});
  const { width: sheetW, height: sheetH, Sheet } = SHEET_VIEWS[current];

  // `size` is only ever set to a real size (both sides above 0), so these never divide by zero.
  const fitScale = size ? Math.min(size.w / sheetW, size.h / sheetH) : 1;
  const fitted = useCallback(
    (s: { w: number; h: number }): View => {
      const scale = Math.min(s.w / sheetW, s.h / sheetH);
      return { scale, x: (s.w - sheetW * scale) / 2, y: (s.h - sheetH * scale) / 2 };
    },
    [sheetW, sheetH],
  );
  const view = views[current] ?? (size ? fitted(size) : null);

  // Pointers down on the sheet (drag with one, pinch with two).
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number } | null>(null);

  // Live values for the native listeners below.
  const live = useRef({ view, size, fitScale, current });
  useLayoutEffect(() => {
    live.current = { view, size, fitScale, current };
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
      const { view: v, current: id } = live.current;
      if (!v) return;
      const next = clamp(fn(v));
      live.current.view = next;
      setViews((all) => ({ ...all, [id]: next }));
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

  const fit = useCallback(() => {
    const { size: s, current: id } = live.current;
    if (!s) return;
    setViews((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
  }, []);

  // The viewport's size, and the panel's focus when it opens.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    // A viewport with no size yet (not laid out, or squashed) isn't a size: the
    // sheet waits, the zoom reads 100%, and the observer measures again once it has one.
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize(w > 0 && h > 0 ? { w, h } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    panelRef.current?.focus();
    return () => observer.disconnect();
  }, []);

  // Wheel, trackpad pinch and keys: native listeners, so preventDefault works
  // (React's wheel listener is passive) and the page itself never zooms.
  useEffect(() => {
    const panel = panelRef.current;
    const viewport = viewportRef.current;
    if (!panel || !viewport) return;
    const local = (clientX: number, clientY: number) => {
      const r = viewport.getBoundingClientRect();
      return { x: clientX - r.left, y: clientY - r.top };
    };
    let gesture: { last: number } | null = null;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        if (gesture) return; // Safari: handled by the gesture events
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
        zoomBy(Math.exp(-e.deltaY * unit * 0.01), local(e.clientX, e.clientY));
      } else {
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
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
      // Ctrl/⌘ +, − and 0 work anywhere (so the page never zooms); plain keys
      // only with focus in the panel, so arrows still move between answers.
      if (!mod && !panel.contains(document.activeElement)) return;
      if (e.key === "+" || e.key === "=") zoomBy(ZOOM_STEP);
      else if (e.key === "-" || e.key === "_") zoomBy(1 / ZOOM_STEP);
      else if (e.key === "0") fit();
      else if (mod) return;
      else if (e.key === "ArrowLeft") update((v) => ({ ...v, x: v.x + PAN_STEP }));
      else if (e.key === "ArrowRight") update((v) => ({ ...v, x: v.x - PAN_STEP }));
      else if (e.key === "ArrowUp") update((v) => ({ ...v, y: v.y + PAN_STEP }));
      else if (e.key === "ArrowDown") update((v) => ({ ...v, y: v.y - PAN_STEP }));
      // In full screen, Esc makes the browser leave full screen; the panel stays
      // open so the practice page's 5-second grace applies (practice §4.5).
      else if (e.key === "Escape" && !document.fullscreenElement) onClose();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };

    panel.addEventListener("wheel", onWheel, { passive: false });
    panel.addEventListener("gesturestart", onGestureStart, { passive: false });
    panel.addEventListener("gesturechange", onGestureChange, { passive: false });
    panel.addEventListener("gestureend", onGestureEnd, { passive: false });
    // On the window, capturing, so Ctrl/⌘ +/− zoom the sheet wherever focus is.
    window.addEventListener("keydown", onKey, true);
    return () => {
      panel.removeEventListener("wheel", onWheel);
      panel.removeEventListener("gesturestart", onGestureStart);
      panel.removeEventListener("gesturechange", onGestureChange);
      panel.removeEventListener("gestureend", onGestureEnd);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [zoomBy, update, fit, onClose]);

  // Drag to pan; two fingers to pinch.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
  };

  const info = SHEETS.find((s) => s.id === current)!;
  const ratio = view ? view.scale / fitScale : 1;
  const pct = Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 100) : 100;
  const iconButton =
    "flex size-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-lg font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      // Fixed, not portaled: stays inside the full-screen element.
      className="fixed inset-y-0 right-0 z-[100] flex w-full flex-col border-l border-slate-200 bg-white shadow-2xl outline-none lg:w-[min(72rem,70vw)]"
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      data-testid="reference-panel"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
        <h2 id={titleId} className="sr-only">
          Reference: {info.title}
        </h2>
        {sheetIds.length > 1 ? (
          <div role="tablist" aria-label="Reference sheets" className="flex flex-wrap gap-1">
            {sheetIds.map((id) => {
              const s = SHEETS.find((x) => x.id === id)!;
              const selected = id === current;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onSheet(id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                    selected ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {s.title}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm font-semibold text-slate-900">{info.title}</p>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} className={iconButton} aria-label="Zoom out" title="Zoom out (−)">
            −
          </button>
          <button
            type="button"
            onClick={fit}
            data-testid="reference-zoom"
            className="h-9 min-w-16 rounded-lg px-2 text-sm text-slate-600 tabular-nums hover:bg-slate-100"
            aria-label={`Zoom ${pct}%. Fit the sheet`}
            title="Fit the sheet (0)"
          >
            {pct}%
          </button>
          <button type="button" onClick={() => zoomBy(ZOOM_STEP)} className={iconButton} aria-label="Zoom in" title="Zoom in (+)">
            +
          </button>
          <button type="button" onClick={onClose} className={`${secondaryButtonClass} ml-2`} data-testid="reference-close">
            Close
          </button>
        </div>
      </div>
      <div
        ref={viewportRef}
        className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden bg-slate-100 outline-none select-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        aria-label={`${info.title}. Drag or use the arrow keys to move; + and − to zoom.`}
        role="region"
        tabIndex={0}
      >
        {view && (
          <div
            className="absolute top-0 left-0 origin-top-left shadow-sm"
            data-testid="reference-sheet"
            style={{ width: sheetW, height: sheetH, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          >
            <Sheet />
          </div>
        )}
      </div>
      <p className="border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
        Drag to move, pinch or use + and − to zoom. Use Close to get back to your question: Esc leaves full screen.
      </p>
    </div>
  );
}
