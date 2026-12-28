"use client";

import { reach } from "@/app/ui/reach";
import Link from "next/link";
import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { ChoiceList } from "@/app/ui/choice-list";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { formatSchoolYear } from "@/lib/school-year";
import { setUpYear } from "@/lib/school-years-actions";
import { GRADE_TERMS, classCount, type GradeTerms } from "@/lib/school-years";
import type { TermDates } from "@/lib/semesters";

// Admin › School years › Set up next year (docs/school-years-design.md §3).

export type NextYearStart = { dates: TermDates; q1EndsOn: string; q3EndsOn: string; from: "saved" | "calendar" | "estimate" | "last" | "none" };
const FROM: Record<NextYearStart["from"], string> = {
  saved: "The dates you saved.",
  calendar: "Filled in from your school calendar.",
  estimate: "Estimated from your school calendar. Check them.",
  last: "Filled in from this year’s dates, one year later. Check them.",
  none: "Type your school’s dates.",
};

export function NextYearForm({ year, terms: startTerms, start, thisYear, classes }: { year: string; terms: GradeTerms; start: NextYearStart; thisYear: string; classes: number }) {
  const id = useId();
  const ready = useInBrowser();
  const [terms, setTerms] = useState<GradeTerms>(startTerms);
  const [dates, setDates] = useState(start.dates);
  const [q1, setQ1] = useState(start.q1EndsOn);
  const [q3, setQ3] = useState(start.q3EndsOn);
  const [from, setFrom] = useState<"copy" | "empty">(classes > 0 ? "copy" : "empty");
  const [error, setError] = useState<string | null>(null);
  const [busy, go] = useTransition();
  const input = (label: string, value: string, onChange: (v: string) => void) => (
    <div>
      <label htmlFor={`${id}-${label}`} className="block text-sm text-slate-700">
        {label.replace(/^.*: /, "")}
        <span className="sr-only">, {label.replace(/: .*$/, "")}</span>
      </label>
      <input id={`${id}-${label}`} type="date" className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
  const row = (name: string, fields: React.ReactNode) => (
    <div className="grid items-end gap-3 sm:grid-cols-[7rem_1fr]">
      <h3 className="pb-2 font-bold text-navy max-sm:pb-0">{name}</h3>
      <div className="flex flex-wrap gap-3">{fields}</div>
    </div>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="next-year-form">
      <div className="panel divide-y divide-slate-300 text-sm">
        <section className="space-y-2 px-4 py-4">
          <h2 className="text-base font-bold text-navy" id={`${id}-1`}>
            1. When are grades given?
          </h2>
          <div className="segments" role="group" aria-labelledby={`${id}-1`}>
            {GRADE_TERMS.map(([v, label]) => (
              <button key={v} type="button" className="segment" aria-pressed={terms === v} onClick={() => setTerms(v)}>
                {label}
              </button>
            ))}
          </div>
          <p>{GRADE_TERMS.find(([v]) => v === terms)![2]}</p>
        </section>
        <section className="space-y-3 px-4 py-4">
          <div>
            <h2 className="text-base font-bold text-navy">2. Check the dates</h2>
            <p>{FROM[start.from]}</p>
          </div>
          {row("Semester 1", <>{input("Semester 1: Starts", dates.startsOn, (startsOn) => setDates((d) => ({ ...d, startsOn })))}{terms === "quarters" && input("Quarter 1: Quarter 1 ends", q1, setQ1)}{input("Semester 1: Ends", dates.s1EndsOn, (s1EndsOn) => setDates((d) => ({ ...d, s1EndsOn })))}</>)}
          {row("Semester 2", <>{input("Semester 2: Starts", dates.s2StartsOn, (s2StartsOn) => setDates((d) => ({ ...d, s2StartsOn })))}{terms === "quarters" && input("Quarter 3: Quarter 3 ends", q3, setQ3)}{input("Semester 2: Ends", dates.endsOn, (endsOn) => setDates((d) => ({ ...d, endsOn })))}</>)}
          {terms === "year" && <p>With one grade for the year, the semesters are for classes that meet for only one of them.</p>}
        </section>
        <section className="space-y-3 px-4 py-4">
          <h2 className="text-base font-bold text-navy">3. Make the classes</h2>
          <ChoiceList
            label="Make the classes"
            hideLabel
            value={from}
            onChange={setFrom}
            choices={[
              ...(classes > 0
                ? [{ value: "copy" as const, label: `Start with this year’s ${classCount(classes)}`, says: "Same names, teachers, periods and semesters, with no students and no work. You check the list next, before teachers see it." }]
                : []),
              { value: "empty" as const, label: "Start with no classes", says: "Add them yourself, or paste them from a spreadsheet." },
            ]}
          />
        </section>
      </div>
      <p className="text-sm">
        {formatSchoolYear(thisYear)} keeps going as it is. Teachers see their new classes once you’ve checked the list, and students see theirs once they join.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Link href="/admin/years" className={secondaryButtonClass}>
          Cancel
        </Link>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={!ready || busy}
          onClick={() =>
            go(async () => {
              const r = await reach(setUpYear(year, { terms, dates, q1EndsOn: q1, q3EndsOn: q3, start: from }));
              setError(r?.error ?? null);
            })
          }
        >
          {busy ? "Saving…" : from === "copy" ? `Next: check the ${classCount(classes)}` : "Next: add classes"}
        </button>
      </div>
    </div>
  );
}
