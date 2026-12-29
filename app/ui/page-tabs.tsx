"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { movedOn } from "@/app/ui/menu";
import { ToGradeCount } from "@/app/ui/to-grade-count";

export type PageTab = { id: string; label: string; href: string; toGrade?: number };

/**
 * A page's parts as tabs in its top: each outlined, the open one white and joining the page. On phones they
 * scroll sideways, starting at the open one; `shared` (three or four short names) fits them all in the width.
 */
export function PageTabs({
  tabs,
  current,
  label,
  shared = false,
  way = "fresh",
  className = "mt-2 sideways:hidden",
}: {
  tabs: PageTab[];
  current: string;
  label: string;
  shared?: boolean;
  /** What a press does to the way back (app/ui/way.tsx): starts over, or keeps it. */
  way?: "fresh" | "same";
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const open = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && open) nav.scrollLeft = open.offsetLeft - (nav.clientWidth - open.offsetWidth) / 2;
  }, [current]);
  return (
    <nav ref={ref} aria-label={label} data-way={way} className={`page-tabs relative print:hidden ${className} ${shared ? "page-tabs-shared" : ""}`}>
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined} className="page-tab">
          {t.label}
          <ToGradeCount count={t.toGrade} />
        </Link>
      ))}
    </nav>
  );
}

/** The same pages where there's no room for tabs (phones, small tablets): one button with the open page's name, which opens the list. */
export function PagePicker({ tabs, current, label, way = "fresh", className = "" }: { tabs: PageTab[]; current: string; label: string; way?: "fresh" | "same"; className?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const close = () => ref.current?.removeAttribute("open");
  return (
    <details
      ref={ref}
      data-way={way}
      className={`relative shrink-0 ${className}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        close();
        ref.current?.querySelector("summary")?.focus();
      }}
      onBlur={(e) => {
        if (movedOn(e)) close();
      }}
    >
      <summary className="btn btn-main cursor-pointer list-none [&::-webkit-details-marker]:hidden" aria-label={`${label}: ${tabs.find((t) => t.id === current)?.label}`}>
        {tabs.find((t) => t.id === current)?.label}
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </summary>
      <div className="menu paper absolute top-full right-0 z-40 mt-1 max-h-[70dvh] w-52 overflow-y-auto">
        {tabs.map((t) => (
          <Link key={t.id} href={t.href} onClick={close} aria-current={t.id === current ? "page" : undefined} className={`menu-item ${t.id === current ? "font-bold" : ""}`}>
            {t.label}
            <ToGradeCount count={t.toGrade} />
          </Link>
        ))}
      </div>
    </details>
  );
}
