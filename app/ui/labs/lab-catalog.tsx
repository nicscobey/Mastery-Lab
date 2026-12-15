"use client";

import Link from "next/link";
import { useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { StatusBadge } from "@/app/ui/student-class-list";
import { labPageHref, labRunHref, matchesSearch, unitsOf, type LabInfo } from "@/lib/labs/registry";

// The lab catalog (docs/labs-dashboard-design.md): search, unit chips and a
// card grid, for students ("All labs") and teachers ("Lab library").

/** The card picture: a gradient and an emoji until labs have pictures. */
export function LabPicture({ lab, className = "h-28" }: { lab: LabInfo; className?: string }) {
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br ${lab.picture.from} ${lab.picture.to} ${className}`} aria-hidden>
      <span className="text-5xl drop-shadow">{lab.picture.emoji}</span>
    </div>
  );
}

const modesLine = (lab: LabInfo) =>
  `About ${lab.minutes} min · ${lab.modes.length === 2 ? "Guided + free play" : lab.modes[0] === "guided" ? "Guided" : "Free play"}`;

export function LabCatalog({
  labs,
  audience,
  statuses = {},
}: {
  labs: LabInfo[];
  audience: "student" | "teacher";
  /** The student's own status on each lab, by lab id ("In progress", "Best score 86%"). */
  statuses?: Record<string, string>;
}) {
  const [query, setQuery] = useState("");
  const [unit, setUnit] = useState<string | null>(null);
  const units = unitsOf(labs);
  const shown = labs.filter((lab) => (unit === null || lab.unit === unit) && matchesSearch(lab, query));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={audience === "teacher" ? "Search labs or standards" : "Search labs"}
          aria-label="Search labs"
          className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none"
          data-testid="lab-search"
        />
        {units.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by unit">
            {[null, ...units].map((u) => (
              <button
                key={u ?? "all"}
                type="button"
                aria-pressed={unit === u}
                onClick={() => setUnit(u)}
                className={`rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
                  unit === u ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                }`}
              >
                {u ?? "All"}
              </button>
            ))}
          </div>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600">No labs match that search.</p>
      ) : (
        <ul className="mt-5 grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
          {shown.map((lab) => (
            <li key={lab.id}>
              <LabCard lab={lab} audience={audience} status={statuses[lab.id]} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LabCard({ lab, audience, status }: { lab: LabInfo; audience: "student" | "teacher"; status?: string }) {
  const soon = lab.status === "coming_soon";
  const body = (
    <>
      <LabPicture lab={lab} className={`h-28 ${soon ? "opacity-50 grayscale" : ""}`} />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium tracking-wide text-brand-700 uppercase">{lab.unit}</span>
          {soon && <StatusBadge tone="slate">Coming soon</StatusBadge>}
        </div>
        <h3 className="mt-1 text-base font-semibold text-slate-900">{lab.name}</h3>
        <p className="mt-1 flex-1 text-sm text-slate-600">{audience === "teacher" ? lab.teacherSummary : lab.summary}</p>
        {audience === "teacher" && lab.standards.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-1.5">
            {lab.standards.map((s) => (
              <StatusBadge key={s} tone="slate">
                {s}
              </StatusBadge>
            ))}
          </p>
        )}
        <p className="mt-3 text-xs text-slate-500">{modesLine(lab)}</p>
        {status && <p className="mt-1 text-sm font-medium text-accent-700" data-testid={`lab-status-${lab.id}`}>{status}</p>}
      </div>
    </>
  );
  const frame = `flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs`;
  if (audience === "student") {
    return (
      <Link href={labPageHref(lab.id)} className={`${frame} transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500`} data-testid={`lab-card-${lab.id}`}>
        {body}
      </Link>
    );
  }
  return (
    <div className={frame} data-testid={`lab-card-${lab.id}`}>
      {body}
      {/* Coming soon, but ready to try: a teacher can still preview it. */}
      {(!soon || lab.preview) && (
        <div className="flex gap-2 border-t border-slate-100 p-4 pt-3">
          {/* Preview: the lab as a student sees it, never saved. */}
          <a href={labRunHref(lab.id, "guided", { preview: true })} className={`${secondaryButtonClass} flex-1 text-center`} data-testid={`preview-${lab.id}`}>
            Preview
          </a>
          <Link href={labPageHref(lab.id)} className={`${secondaryButtonClass} flex-1 text-center`}>
            Details
          </Link>
        </div>
      )}
    </div>
  );
}
