"use client";

import { reach } from "@/app/ui/reach";
import { useId, useState } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { useInBrowser } from "@/app/ui/local-time";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { applySemesterRules, saveQuarterDates, saveSemesterRules, undoSemesterRules } from "@/lib/semester-actions";
import type { QuarterDates } from "@/lib/semester-data";
import { fromRules, quartersProblem, type OwnRules, type SemesterRules, type TermDates } from "@/lib/semesters";

// Admin › How semester grades work (docs/letter-grades-semesters-design.md,
// step 6), for the school or for one class. Like the letter scale: a change is
// saved as it's made, and used by nobody until Apply.

type Way = "together" | "average" | "shares";
const wayOf = (s: SemesterRules["shares"]): Way => (!s ? "together" : s[0] === 50 && s[1] === 50 ? "average" : "shares");
const same = (a: OwnRules, b: OwnRules) => {
  const [x, y] = [fromRules(a), fromRules(b)] as Record<string, unknown>[];
  return ["terms", "carry_on", "shares", "year_grade", "late_work"].every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
};

export function RulesForm({ courseId, school, applied, draft, reach }: { courseId: string | null; school: SemesterRules; applied: OwnRules; draft: OwnRules | null; reach: string }) {
  const id = useId();
  const ready = useInBrowser();
  const [rules, setRules] = useState<OwnRules>(draft ?? applied);
  const [waiting, setWaiting] = useState(draft !== null);
  const now: SemesterRules = { ...school, ...rules };
  const [way, setWay] = useState<Way>(wayOf(now.shares));
  const [typed, setTyped] = useState((now.shares ?? [40, 40, 20]).map(String));
  const [busy, setBusy] = useState<"apply" | "undo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useAutosave(async (value: OwnRules) => saveSemesterRules(courseId, value));

  const numbers = typed.map((t) => (/^\d{1,3}$/.test(t.trim()) ? Number(t) : NaN));
  const total = numbers.reduce((n, x) => n + x, 0);
  const showWay = now.terms === "quarters" && !now.carryOn;
  const problem =
    showWay && way === "shares" && rules.shares !== undefined && (total !== 100 || numbers[0] + numbers[1] === 0) ? "The quarters and the exam have to add up to 100." : null;

  const change = (next: OwnRules, soon = true) => {
    setRules(next);
    setWaiting(!same(next, applied));
    if (soon) save.saveNow(next);
    else save.schedule(next);
  };
  /** Undefined: the school's. */
  const set = <K extends keyof SemesterRules>(key: K, value: SemesterRules[K] | undefined, soon = true) => {
    const next = { ...rules };
    if (value === undefined) delete next[key];
    else next[key] = value;
    change(next, soon);
  };
  const type = (i: number, value: string) => {
    const next = typed.map((t, at) => (at === i ? value : t));
    setTyped(next);
    const n = next.map((t) => (/^\d{1,3}$/.test(t.trim()) ? Number(t) : NaN)) as [number, number, number];
    if (n[0] + n[1] + n[2] === 100 && n[0] + n[1] > 0) set("shares", n, false);
  };
  const pickWay = (w: Way) => {
    setWay(w);
    const s: SemesterRules["shares"] = w === "together" ? null : w === "average" ? [50, 50, 0] : [40, 40, 20];
    if (s) setTyped(s.map(String));
    set("shares", s);
  };
  const act = async (what: "apply" | "undo") => {
    setBusy(what);
    const r = await (what === "apply" ? applySemesterRules(courseId) : undoSemesterRules(courseId));
    setBusy(null);
    setError(r.error ?? null);
    if (r.error) return;
    setWaiting(false);
    // After Apply the page comes back with the new settings, and the form starts from them.
    if (what === "apply") return;
    const shares = { ...school, ...applied }.shares;
    setRules(applied);
    setWay(wayOf(shares));
    setTyped((shares ?? [40, 40, 20]).map(String));
  };

  const choice = <K extends "terms" | "carryOn" | "yearGrade" | "lateWork">(key: K, label: string, options: [SemesterRules[K], string][]) => {
    const at = options.findIndex(([v]) => v === rules[key]);
    return (
      <div>
        <label htmlFor={`${id}-${key}`} className="block text-sm font-medium text-slate-700">
          {label}
        </label>
        <select id={`${id}-${key}`} className={inputClass} disabled={!ready || busy !== null} value={at < 0 ? "school" : String(at)} onChange={(e) => set(key, e.target.value === "school" ? undefined : options[Number(e.target.value)][0])}>
          {courseId && <option value="school">The school’s ({options.find(([v]) => v === school[key])![1].toLowerCase()})</option>}
          {options.map(([, text], i) => (
            <option key={text} value={i}>
              {text}
            </option>
          ))}
        </select>
      </div>
    );
  };
  return (
    <div className="space-y-4" data-testid="semester-rules">
      <div className="grid gap-4 sm:grid-cols-2">
        {choice("terms", "Grades are given for", [["semesters", "Semesters"], ["quarters", "Semesters and quarters"], ["year", "The whole year"]])}
        {now.terms !== "year" && (
          <>
            {choice("carryOn", now.terms === "quarters" ? "When a new quarter starts" : "When a new semester starts", [[false, "Grades start over"], [true, "Grades carry on all year"]])}
            {showWay && (
              <div>
                <label htmlFor={`${id}-way`} className="block text-sm font-medium text-slate-700">
                  Semester grade
                </label>
                <select
                  id={`${id}-way`}
                  className={inputClass}
                  disabled={!ready || busy !== null}
                  value={courseId && rules.shares === undefined ? "school" : way}
                  onChange={(e) => (e.target.value === "school" ? set("shares", undefined) : pickWay(e.target.value as Way))}
                >
                  {courseId && <option value="school">The school’s</option>}
                  <option value="together">All the semester’s work together</option>
                  <option value="average">Average of the quarters</option>
                  <option value="shares">Set shares, with an exam</option>
                </select>
              </div>
            )}
            {!now.carryOn && choice("yearGrade", "Year grade", [[false, "None"], [true, "Average of the semesters"]])}
            {choice("lateWork", "Late work after a semester closes", [[true, "Can be handed in, but the closed grade stays"], [false, "No more hand-ins for that semester"]])}
          </>
        )}
      </div>
      {showWay && way === "shares" && !(courseId && rules.shares === undefined) && (
        <fieldset disabled={!ready || busy !== null}>
          <legend className="text-sm font-medium text-slate-700">Shares of a semester’s grade</legend>
          <div className="mt-1 flex flex-wrap items-end gap-4">
            {["First quarter", "Second quarter", "Exam"].map((label, i) => (
              <label key={label} className="text-sm text-slate-700">
                {label}
                <span className="flex items-center gap-1">
                  <input inputMode="numeric" maxLength={3} className={`${inputClass} w-20 text-right`} value={typed[i]} aria-invalid={problem !== null || undefined} onChange={(e) => type(i, e.target.value)} />%
                </span>
              </label>
            ))}
          </div>
          {problem ? (
            <p role="alert" className="mt-2 text-sm font-medium text-red-700">
              Not saved. {problem}
            </p>
          ) : (
            Number(typed[2]) > 0 && <p className="mt-2 text-sm text-slate-600">Teachers mark which work is the exam, under “Counts in” on its page.</p>
          )}
        </fieldset>
      )}
      <SavedCheck state={save.state} error={save.error} />
      {waiting && (
        <Message kind="warn" role="status" testId="rules-pending">
          <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1 basis-56">
            <strong className="font-semibold">Not applied yet.</strong> Applying can change the class grades of {reach}. Closed semesters keep theirs.
          </span>
          <button type="button" className={secondaryButtonClass} disabled={busy !== null || save.state === "saving"} onClick={() => act("undo")}>
            {busy === "undo" ? "Undoing…" : "Undo changes"}
          </button>
          <button type="button" className={primaryButtonClass} disabled={busy !== null || save.state === "saving" || problem !== null} onClick={() => act("apply")}>
            {busy === "apply" ? "Applying…" : "Apply"}
          </button>
          </div>
        </Message>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** Where each semester splits, for semester dates in use. */
export function QuarterDatesForm({ courseId, dates, quarters, schoolYear }: { schoolYear: string; courseId: string | null; dates: TermDates; quarters: QuarterDates }) {
  const id = useId();
  const ready = useInBrowser();
  const [q1, setQ1] = useState(quarters.q1EndsOn);
  const [q3, setQ3] = useState(quarters.q3EndsOn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inUse = quarters.from === "use";
  const changed = !inUse || q1 !== quarters.q1EndsOn || q3 !== quarters.q3EndsOn;
  return (
    <div className="mt-4 space-y-3 rounded-lg border border-slate-300 bg-slate-50 px-4 py-4" data-testid="quarter-dates">
      <p className="text-sm text-slate-700">
        {inUse ? "Quarters are in use." : quarters.from === "calendar" ? "Quarters: found in your school calendar. Check them, then press Use these quarters." : "Quarters: estimated, halfway through each semester. Check them, then press Use these quarters."}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {([["Quarter 1 ends", q1, setQ1], ["Quarter 3 ends", q3, setQ3]] as const).map(([label, value, change]) => (
          <div key={label}>
            <label htmlFor={`${id}-${label}`} className="block text-sm font-medium text-slate-700">
              {label}
            </label>
            <input
              id={`${id}-${label}`}
              type="date"
              className={inputClass}
              value={value}
              disabled={!ready || busy}
              onChange={(e) => {
                change(e.target.value);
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
      {changed && (
        <button
          type="button"
          className={smallSecondaryButtonClass}
          disabled={!ready || busy}
          onClick={async () => {
            const problem = quartersProblem(dates, q1, q3);
            if (problem) return setError(problem);
            setBusy(true);
            const r = await reach(saveQuarterDates(courseId, dates, q1, q3, schoolYear));
            setBusy(false);
            setError(r.error ?? null);
          }}
        >
          {busy ? "Saving…" : "Use these quarters"}
        </button>
      )}
    </div>
  );
}
