"use client";

import { useEffect, useRef } from "react";

/**
 * The gradebook's own scrolling box: the headings stay at its top, names at
 * its left, and each period's bar sits right under the headings. How tall the
 * headings are depends on the longest title, so it's measured (--grades-head).
 */
export function GradesScroll({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const head = el?.querySelector("thead");
    if (!el || !head) return;
    const measure = () => el.style.setProperty("--grades-head", `${Math.floor(head.getBoundingClientRect().height)}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(head);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} className="panel grades-scroll">
      {children}
    </div>
  );
}
