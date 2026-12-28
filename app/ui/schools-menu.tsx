"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { SchoolMark, StemwiseMark } from "@/app/ui/school-mark";
import { chooseSchool, schoolsWaiting } from "@/lib/school-actions";
import { count, roleThere, type MySchool } from "@/lib/schools";

const STAFF_PAGE = "/staff";

const chevron = (className: string) => (
  <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m5 7.5 5 5 5-5" />
  </svg>
);

/**
 * "Schools", for someone who works at two or more, or for STEMwise: which one
 * they're in, and a list to change it. `slim`: at the top of the narrow menu;
 * otherwise in the bar on phones.
 */
export function SchoolsMenu({ schools, staff, here, slim }: { schools: MySchool[]; staff: boolean; /** The school being used, or "staff". */ here: string | null; slim: boolean }) {
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  const [going, setGoing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const current = schools.find((s) => s.id === here);
  const name = here === "staff" ? "STEMwise staff" : (current?.name || "Your school");
  const go = (id: string) => {
    setGoing(id);
    setError(null);
    start(async () => {
      const r = id === "staff" ? {} : await chooseSchool(id);
      if (r.error) return setError(r.error);
      // A full page load: nothing from the other school stays behind.
      window.location.assign(id === "staff" ? STAFF_PAGE : "/");
    });
  };
  const row = (id: string, mark: React.ReactNode, label: string, says: string) => (
    <li key={id}>
      <button type="button" className="menu-item w-full text-left" aria-current={id === here ? "true" : undefined} disabled={pending} aria-busy={pending && going === id} onClick={(e) => (id === here ? e.currentTarget.closest("details")?.removeAttribute("open") : go(id))}>
        {mark}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold wrap-anywhere">{label}</span>
          <span className="block text-sm text-slate-600">{pending && going === id ? "Opening…" : says}</span>
          {id !== here && waiting[id] > 0 && <span className="block text-sm font-semibold text-red-800">{count(waiting[id], "hand-in")} to grade</span>}
        </span>
        {id === here && (
          <svg viewBox="0 0 20 20" className="size-5 shrink-0 text-navy" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m4 10.5 4 4 8-9" />
          </svg>
        )}
      </button>
    </li>
  );
  const mark = (size: number) => (here === "staff" || !current ? <StemwiseMark size={size} /> : <SchoolMark look={current} size={size} />);
  return (
    <details
      className={slim ? "relative w-full" : "min-w-0"}
      data-testid="schools-menu"
      onToggle={(e) => {
        if (e.currentTarget.open) schoolsWaiting().then(setWaiting, () => {});
      }}
    >
      <summary
        aria-label={`${name}. Change school`}
        className={`flex cursor-pointer list-none rounded-lg text-white hover:bg-white/14 [&::-webkit-details-marker]:hidden ${slim ? "w-full flex-col items-center gap-1 py-1.5" : "min-h-11 min-w-0 items-center gap-2 px-1"}`}
      >
        {mark(slim ? 40 : 32)}
        {slim ? (
          <span className="flex items-center text-[13px] leading-tight font-medium">Schools{chevron("size-3.5")}</span>
        ) : (
          <>
            <span className="min-w-0 truncate text-base font-bold">{here === "staff" ? name : (current?.short || name)}</span>
            {chevron("size-4 shrink-0")}
          </>
        )}
      </summary>
      <div className={`menu paper absolute z-40 text-left ${slim ? "top-0 left-[calc(100%+0.75rem)] w-80" : "inset-x-3 top-[3.25rem]"}`}>
        <p className="px-3 pt-1 pb-1.5 text-sm font-bold text-navy">Your schools</p>
        <ul>
          {schools.map((s) => row(s.id, <SchoolMark look={s} />, s.name || "Your school", roleThere(s)))}
          {staff && row("staff", <StemwiseMark />, "STEMwise staff", "Add and manage schools")}
        </ul>
        {error && (
          <p role="alert" className="px-3 py-1.5 text-sm font-semibold text-red-800">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
