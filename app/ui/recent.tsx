"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RecentIcon } from "@/app/ui/icons";
import { SideList, rowClass } from "@/app/ui/slim-menu";
import { useRecent } from "@/app/ui/way";
import { pathOf, recentLine } from "@/lib/way";

// Recent (docs/wayfinding-design.md §4): the last pages someone opened, to go
// straight back to one. Beside the slim menu like My Classes; on a phone it's
// in the menu itself, folded up.

/** `line`: how the small words under each name are colored, on white or on navy. */
function Rows({ row, line }: { row: string; line: string }) {
  const path = usePathname();
  // Not the page they're on.
  const pages = useRecent().filter((p) => pathOf(p.href) !== path);
  if (pages.length === 0) return <p className={`px-4.5 py-3 text-sm ${line}`}>The pages you open show here, to go straight back to one.</p>;
  return (
    <ul aria-label="Recent pages" className="py-1.5">
      {pages.map((p) => (
        <li key={p.href}>
          <Link href={p.href} className={row} data-testid="recent-page">
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 font-semibold wrap-anywhere">{p.name}</span>
              {recentLine(p) && <span className={`block truncate text-[13px] ${line}`}>{recentLine(p)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function RecentButton({ className }: { className: string }) {
  return (
    <SideList
      from="top"
      testId="recent-list"
      onlyOpen
      button={{
        className,
        "data-tour": "nav-recent",
        children: (
          <>
            <RecentIcon className="size-5 shrink-0" />
            Recent
          </>
        ),
      }}
    >
      <p className="border-b-2 border-greenline px-4.5 py-3 text-base font-bold text-navy">Recent</p>
      <Rows row={`${rowClass} border-transparent text-ink`} line="text-slate-600" />
    </SideList>
  );
}

export function RecentLinks({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDetailsElement>(null);
  // On a phone held sideways its pages would open below the screen.
  useEffect(() => {
    if (open) box.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <details ref={box} className="group/recent" data-testid="recent-phone" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={`${className} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        <RecentIcon className="size-5 shrink-0" />
        <span className="flex-1">Recent</span>
        <svg viewBox="0 0 20 20" className="size-5 transition-transform group-open/recent:rotate-180" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </summary>
      <div className="ml-3">
        {open && <Rows row="flex min-h-11 items-center rounded-lg py-1.5 pr-2 pl-4 text-sm text-white hover:bg-white/14" line="text-white" />}
      </div>
    </details>
  );
}
