"use client";

import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { QuarterDatesForm, RulesForm } from "@/app/ui/admin-semester-rules";
import type { GradingClass } from "@/lib/letters-data";
import { formatSchoolYear } from "@/lib/school-year";
import { clearTermDates, saveTermDates } from "@/lib/semester-actions";
import type { AdminTerms } from "@/lib/semester-data";
import { datesProblem, dayText, type Guess, type TermDates, type Terms } from "@/lib/semesters";

// Admin › Semesters (docs/letter-grades-semesters-design.md, step 4): the
// school's dates, filled in from the school calendar when it names them, and
// classes with dates of their own. Nothing is used until "Use these dates".

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const FIELDS: [keyof TermDates, string][] = [
  ["startsOn", "Semester 1 starts"],
  ["s1EndsOn", "Semester 1 ends"],
  ["s2StartsOn", "Semester 2 starts"],
  ["endsOn", "Semester 2 ends"],
];
const BLANK: TermDates = { startsOn: "", s1EndsOn: "", s2StartsOn: "", endsOn: "" };
const pick = (d: TermDates): TermDates => ({ startsOn: d.startsOn, s1EndsOn: d.s1EndsOn, s2StartsOn: d.s2StartsOn, endsOn: d.endsOn });

export function AdminSemestersSection({ terms, classes }: { terms: AdminTerms; classes: GradingClass[] }) {
  const split = classes.filter((c) => !terms.oneSemester.includes(c.id));
  const following = split.filter((c) => !terms.own[c.id]);
  const own = split.filter((c) => terms.own[c.id]);
  const [adding, setAdding] = useState("");
  const ready = useInBrowser();
  const pickId = useId();
  const { rules } = terms;
  const usesQuarters = (id: string) => (rules.classes[id]?.settings.terms ?? rules.settings.terms) === "quarters";
  const quartersFor = (id: string, inUse: Terms | null, uses: boolean) =>
    uses && inUse && terms.quarters[id] && <QuarterDatesForm key={JSON.stringify([inUse, terms.quarters[id]])} courseId={id || null} dates={inUse} quarters={terms.quarters[id]} schoolYear={terms.schoolYear} />;
  const added = following.find((c) => c.id === adding);
  const reach = `${plural(following.reduce((n, c) => n + c.students, 0), "student")} in ${plural(following.length, "class", "classes")}`;
  return (
    <Card title={`Semesters, ${formatSchoolYear(terms.schoolYear)}`} description="Each semester gets its own class grade. Work counts in the semester it’s due in.">
      <div className="space-y-6 px-5 py-4" data-testid="admin-semesters">
        <DatesForm schoolYear={terms.schoolYear} key={JSON.stringify(terms.dates)} courseId={null} inUse={terms.dates} start={terms.dates ?? terms.guess} guess={terms.dates ? null : terms.guess} reach={reach} />
        {quartersFor("", terms.dates, following.some((c) => usesQuarters(c.id)) || rules.settings.terms === "quarters")}
        <section aria-labelledby={`${pickId}-r`} className="border-t border-slate-200 pt-5">
          <h3 id={`${pickId}-r`} className="mb-3 text-sm font-semibold text-slate-900">
            How semester grades work
          </h3>
          <RulesForm key={JSON.stringify([rules.settings])} courseId={null} school={rules.settings} applied={rules.settings} draft={rules.draft} reach={`${plural(classes.reduce((n, c) => n + c.students, 0), "student")} in ${plural(classes.length, "class", "classes")}`} />
        </section>
        <section aria-labelledby={`${pickId}-h`} className="border-t border-slate-200 pt-5">
          <h3 id={`${pickId}-h`} className="text-sm font-semibold text-slate-900">
            <span id="own-dates" className="scroll-mt-4" />
            Classes with different dates
          </h3>
          {own.length === 0 && <p className="mt-1 text-sm text-slate-600">None. Every all-year class follows the school.</p>}
          <ul className="mt-3 space-y-4">
            {own.map((c) => (
              <li key={c.id} className="rounded-lg border border-slate-300 px-4 py-4" data-testid="own-semesters">
                <ClassName cls={c} />
                <DatesForm schoolYear={terms.schoolYear} key={JSON.stringify(terms.own[c.id])} courseId={c.id} inUse={terms.own[c.id]} start={terms.own[c.id]} guess={null} reach={plural(c.students, "student")} />
                {quartersFor(c.id, terms.own[c.id], usesQuarters(c.id))}
              </li>
            ))}
          </ul>
          {following.length > 0 && (
            <div className="mt-4">
              <label htmlFor={pickId} className="text-sm font-medium text-slate-700">
                Give a class its own dates
              </label>
              <select id={pickId} className={inputClass} value={added ? adding : ""} disabled={!ready} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Pick a class</option>
                {following.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.teacher}
                  </option>
                ))}
              </select>
            </div>
          )}
          {added && (
            <div className="mt-4 rounded-lg border border-slate-300 px-4 py-4" data-testid="new-semesters">
              <ClassName cls={added} />
              <DatesForm schoolYear={terms.schoolYear} key={added.id} courseId={added.id} inUse={null} start={terms.dates ?? terms.guess} guess={null} reach={plural(added.students, "student")} />
            </div>
          )}
        </section>
      </div>
    </Card>
  );
}

function ClassName({ cls }: { cls: GradingClass }) {
  return (
    <p className="mb-3 text-sm wrap-anywhere">
      <span className="font-semibold text-slate-900">{cls.name}</span>
      <span className="text-slate-600"> · {cls.teacher}</span>
    </p>
  );
}

/** What the filled-in dates come from. */
function guessText(guess: Guess): string {
  if (guess.found.length === 4) return "Found in your school calendar. Check them, then press Use these dates.";
  if (guess.found.length > 0) {
    const names = FIELDS.filter(([k]) => guess.found.includes(k)).map(([, label]) => `“${label}”`);
    return `Your school calendar gives ${names.join(" and ")}. The rest are estimated from your school days. Check them, then press Use these dates.`;
  }
  return "Estimated: your school calendar doesn’t say when semesters end, so this splits your school days evenly. Check them, then press Use these dates.";
}

function DatesForm({ schoolYear, courseId, inUse, start, guess, reach }: { schoolYear: string; courseId: string | null; inUse: Terms | null; start: TermDates | null; guess: Guess | null; reach: string }) {
  const id = useId();
  const ready = useInBrowser();
  const [dates, setDates] = useState<TermDates>(start ? pick(start) : BLANK);
  const [busy, setBusy] = useState<"use" | "clear" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const changed = !inUse || FIELDS.some(([k]) => dates[k] !== inUse[k]);
  const act = async (what: "use" | "clear") => {
    const problem = what === "use" ? datesProblem(dates) : null;
    if (problem) return setError(problem);
    setBusy(what);
    const r = await (what === "use" ? saveTermDates(courseId, dates, schoolYear) : clearTermDates(courseId, schoolYear));
    setBusy(null);
    setClearing(false);
    setError(r.error ?? null);
    // The page comes back with the dates in use, and the form starts from them.
  };
  return (
    <div className="space-y-4" data-testid="semester-dates">
      <p className="text-sm text-slate-700" data-testid="semester-status">
        {inUse
          ? `In use. Semester 1 ends ${dayText(inUse.s1EndsOn)}; anything due after that counts in Semester 2.`
          : courseId
            ? "Not in use yet."
            : `Not set up yet, so each class has one grade for the whole year.${guess ? "" : " Type your school’s dates."}`}
      </p>
      {guess && (
        <p className="text-sm text-slate-700" data-testid="semester-guess">
          {guessText(guess)}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`${id}-${key}`} className="block text-sm font-medium text-slate-700">
              {label}
            </label>
            <input
              id={`${id}-${key}`}
              type="date"
              className={inputClass}
              value={dates[key]}
              disabled={!ready || busy !== null}
              onChange={(e) => {
                setDates({ ...dates, [key]: e.target.value });
                setError(null);
              }}
            />
          </div>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {changed && (
          <>
            <button type="button" className={primaryButtonClass} disabled={!ready || busy !== null} onClick={() => act("use")}>
              {busy === "use" ? "Saving…" : "Use these dates"}
            </button>
            {inUse && (
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={busy !== null}
                onClick={() => {
                  setDates(pick(inUse));
                  setError(null);
                }}
              >
                Undo changes
              </button>
            )}
            <span className="text-sm text-slate-600">
              {inUse ? "Not applied yet. " : ""}Changes what counts in each grade for {reach}.
            </span>
          </>
        )}
        {inUse && !changed && !clearing && (
          <button type="button" className={smallSecondaryButtonClass} disabled={!ready} onClick={() => setClearing(true)}>
            {courseId ? "Go back to the school’s dates" : "Go back to one grade for the year"}
          </button>
        )}
      </div>
      {clearing && inUse && !changed && (
        <div className="space-y-3 rounded-lg border border-slate-300 bg-slate-50 px-4 py-3" data-testid="semester-clear">
          <p className="text-sm text-slate-800">
            {courseId
              ? `This class will use the school’s dates. That changes what counts in each grade for ${reach}.`
              : `Class grades will cover the whole year for ${reach}. No scores are lost, and you can set the dates again.`}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={smallSecondaryButtonClass} disabled={busy !== null} onClick={() => act("clear")}>
              {busy === "clear" ? "Saving…" : "Yes, go back"}
            </button>
            <button type="button" className={smallSecondaryButtonClass} disabled={busy !== null} onClick={() => setClearing(false)}>
              Keep these dates
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
