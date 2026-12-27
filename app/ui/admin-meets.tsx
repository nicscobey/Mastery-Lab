"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { ChoiceList } from "@/app/ui/choice-list";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PopUp } from "@/app/ui/pop-up";
import type { ClassMeets } from "@/lib/school-years-data";
import { readClassMeets, saveMeets } from "@/lib/school-years-actions";
import { QUARTERS, daysText, meetsText, meetsValue, outside, termDays, type Meets, type Quarter } from "@/lib/school-years";
import { termName } from "@/lib/semesters";

// Admin › Classes: when a class meets, and changing it (docs/school-years-design.md §4).

/** `settled`: the list it's in isn't about to change. */
export function MeetsCell({ courseId, name, meets, closed, settled }: { courseId: string; name: string; meets: Meets; closed: boolean; settled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      {meetsText(meets)}
      {!closed && (
        <button type="button" className="font-semibold text-navy underline disabled:opacity-60" disabled={!settled} aria-label={`Change when ${name} meets`} onClick={() => setOpen(true)}>
          Change
        </button>
      )}
      {open && <MeetsPopUp courseId={courseId} name={name} meets={meets} onClose={() => setOpen(false)} />}
    </span>
  );
}

type Pick = "year" | "s1" | "s2" | "some";

function MeetsPopUp({ courseId, name, meets, onClose }: { courseId: string; name: string; meets: Meets; onClose: () => void }) {
  const [info, setInfo] = useState<ClassMeets | null | "failed">(null);
  const [pick, setPick] = useState<Pick>(meets.quarters ? "some" : meets.runs);
  const [quarters, setQuarters] = useState<Quarter[]>(meets.quarters ?? []);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    void readClassMeets(courseId).then((r) => on && setInfo(r ?? "failed"));
    return () => {
      on = false;
    };
  }, [courseId]);
  const known = info && info !== "failed" ? info : null;
  const dates = known?.dates ?? null;
  const days = (t: 1 | 2 | Quarter) => {
    const d = dates && termDays(dates, t);
    return d ? daysText(d) : null;
  };
  const now: Meets = pick === "some" ? { runs: "year", quarters } : { runs: pick, quarters: null };
  const changed = meetsValue(now) !== meetsValue(meets);
  const out = known && changed && !(pick === "some" && quarters.length === 0) ? outside(known.due, now) : 0;
  const some = known?.quarters || meets.quarters !== null;
  return (
    <PopUp
      title={`When does ${name} meet?`}
      onClose={onClose}
      testId="meets"
      size="question"
      strip={
        <>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy || !changed || (pick === "some" && quarters.length === 0)}
            onClick={() =>
              start(async () => {
                const r = await saveMeets(courseId, meetsValue(now));
                if (r.error) setError(r.error);
                else onClose();
              })
            }
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <ChoiceList<Pick>
          label={`When does ${name} meet?`}
          hideLabel
          value={pick}
          onChange={setPick}
          choices={[
            { value: "year", label: "All year", says: dates ? `${daysText({ from: dates.startsOn, to: dates.endsOn })} · A grade for each ${known?.quarters ? "quarter and semester" : "semester"}` : undefined },
            { value: "s1", label: "Semester 1 only", says: days(1) ?? undefined },
            { value: "s2", label: "Semester 2 only", says: days(2) ?? undefined },
            ...(some
              ? [
                  {
                    value: "some" as const,
                    label: "Only some quarters",
                    says: "For a class that’s shorter than a semester.",
                    children: (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {QUARTERS.map((q) => (
                          <label key={q} className="flex items-start gap-2">
                            <input type="checkbox" className="mt-0.5 size-4.5 accent-navy" checked={quarters.includes(q)} onChange={(e) => setQuarters((all) => QUARTERS.filter((x) => (x === q ? e.target.checked : all.includes(x))))} />
                            <span>
                              <b className="block">{termName(q)}</b>
                              {days(q)}
                            </span>
                          </label>
                        ))}
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
        {out > 0 && (
          <Message kind="warn" role="status">
            <p>
              <b>{out === 1 ? "1 thing is due outside that time." : `${out} things are due outside that time.`}</b> {out === 1 ? "It stays" : "They stay"} in the class and still {out === 1 ? "counts" : "count"} in its grade. Its teacher can change the {out === 1 ? "date" : "dates"}.
            </p>
          </Message>
        )}
        {info === "failed" && <p>We couldn’t load this class’s dates just now. You can still change when it meets.</p>}
        <p>Grades from semesters already closed don’t change.</p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </PopUp>
  );
}

/** Which school year a page shows, in its address. */
export function YearMenu({ years, year, path }: { years: [string, string][]; year: string; path: string }) {
  const id = useId();
  const router = useRouter();
  const ready = useInBrowser();
  return (
    <>
      <label htmlFor={id} className="sr-only">
        School year
      </label>
      <select id={id} className={`${inputClass.replace("mt-1 ", "")} w-auto!`} disabled={!ready} value={year} onChange={(e) => router.push(`${path}?year=${e.target.value}`)}>
        {years.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
    </>
  );
}
