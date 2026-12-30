"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { useOverPage, whenItScrolls } from "@/app/ui/over-page";
import { clampWidth, parseWidths, widthLimits, widthsCss, type Widths } from "@/lib/column-widths";

const keyFor = (courseId: string) => `grades.column-widths.${courseId}`;

function readWidths(courseId: string): Widths {
  try {
    return parseWidths(window.localStorage.getItem(keyFor(courseId)));
  } catch {
    return {};
  }
}

const Resizing = createContext<{
  ready: boolean;
  widths: Widths;
  /** How wide the column is on screen now. */
  shown: (column: string) => number;
  resize: (column: string, width: number) => void;
}>({ ready: false, widths: {}, shown: () => 0, resize: () => {} });

/**
 * The gradebook's own scrolling box: the headings stay at its top, names at
 * its left, and each period's bar sits right under the headings. How tall the
 * headings are depends on the longest title, so it's measured (--grades-head).
 * It also keeps the widths the teacher drags its columns to.
 */
export function GradesScroll({ courseId, columns, children }: { courseId: string; columns: string[]; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const ready = useInBrowser();
  const [chosen, setChosen] = useState<Widths | null>(null);
  const widths = chosen ?? (ready ? readWidths(courseId) : {});
  const custom = columns.some((c) => widths[c] !== undefined);

  const heading = useRef<Element | null>(null);
  const rows = useRef<Element | null>(null);
  useEffect(() => {
    const el = box.current;
    const head = el?.querySelector("thead");
    if (!el || !head) return;
    heading.current = head.querySelector("th");
    rows.current = el.querySelector("tbody");
    const measure = () => el.style.setProperty("--grades-head", `${Math.floor(head.getBoundingClientRect().height)}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(head);
    return () => watch.disconnect();
  }, []);
  useOverPage(heading, { under: rows, mark: box });
  // A period's bar stays under the headings, so the rows go under it instead.
  useEffect(
    () =>
      whenItScrolls(() => {
        for (const bar of box.current?.querySelectorAll("tbody > .grades-bar") ?? []) {
          const next = bar.nextElementSibling;
          const shown = bar.firstElementChild;
          bar.toggleAttribute("data-over-page", next !== null && shown !== null && shown.getBoundingClientRect().bottom - next.getBoundingClientRect().top > 1);
        }
      }),
    [],
  );

  const keep = (next: Widths) => {
    setChosen(next);
    try {
      window.localStorage.setItem(keyFor(courseId), JSON.stringify(next));
    } catch {
      // Private browsing: it lasts until the page closes.
    }
  };
  const shown = (column: string) =>
    [...(box.current?.querySelectorAll<HTMLElement>("th[data-column]") ?? [])].find((th) => th.dataset.column === column)?.getBoundingClientRect().width ?? 0;
  const resize = (column: string, width: number) => {
    // The others keep the width they have on screen, so only this one moves.
    const others = columns.filter((c) => widths[c] === undefined).map((c) => [c, clampWidth(c, shown(c))]);
    keep({ ...widths, ...Object.fromEntries(others), [column]: clampWidth(column, width) });
  };
  const reset = () => {
    keep(Object.fromEntries(Object.entries(widths).filter(([c]) => !columns.includes(c))));
    box.current?.focus();
  };

  return (
    <Resizing.Provider value={{ ready, widths, shown, resize }}>
      <div>
        <style>{widthsCss(columns, widths)}</style>
        <div ref={box} tabIndex={-1} className="panel grades-scroll">
          {children}
        </div>
        {custom && (
          <p className="grades-reset mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
            <button type="button" onClick={reset} className={smallSecondaryButtonClass}>
              Reset column widths
            </button>
            Your column widths are kept on this computer.
          </p>
        )}
      </div>
    </Resizing.Provider>
  );
}

const STEP = 16;

/** The right edge of a heading: drag it, or use the left and right arrow keys. */
export function ColumnEdge({ column, title }: { column: string; title: string }) {
  const { ready, widths, shown, resize } = useContext(Resizing);
  const [measured, setMeasured] = useState<number | null>(null);
  const from = useRef<{ x: number; width: number } | null>(null);
  const [min, max] = widthLimits(column);
  const now = widths[column] ?? measured ?? min;
  const end = () => {
    from.current = null;
  };
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Width of ${title}`}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={now}
      aria-valuetext={`${now} pixels`}
      aria-disabled={!ready}
      tabIndex={0}
      title="Drag to change the width"
      className="grades-edge"
      onFocus={() => setMeasured(clampWidth(column, shown(column)))}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        resize(column, shown(column) + (e.key === "ArrowRight" ? STEP : -STEP));
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // no text gets selected on the way
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, width: shown(column) };
      }}
      onPointerMove={(e) => {
        if (!from.current || e.clientX === from.current.x) return;
        resize(column, from.current.width + e.clientX - from.current.x);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    />
  );
}
