"use client";

import { useId, useRef, useState } from "react";
import { Card } from "@/app/ui/card";
import { inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { RulesForm } from "@/app/ui/admin-semester-rules";
import { Message } from "@/app/ui/message";
import { useInBrowser } from "@/app/ui/local-time";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import {
  fromTyped, PLAIN, PLUS_MINUS, roundingText, sameScale, scaleProblem, startsAt, type Letters, type OwnLetters, type ScaleRow, type TypedRow,
} from "@/lib/letters";
import { applyGrading, clearCourseGrading, saveGradingDraft, undoGradingDraft } from "@/lib/letters-actions";
import type { AdminGrading, GradingClass } from "@/lib/letters-data";
import type { AdminRules } from "@/lib/semester-data";

// Admin › Grading (docs/letter-grades-semesters-design.md): the school's letter
// scale and rounding, and classes with different ones. A change is saved as
// it's made and used by nobody until Apply, like the late policy.

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function AdminGradingSection({ grading, rules }: { grading: AdminGrading; rules: AdminRules }) {
  const own = grading.classes.filter((c) => c.own);
  const following = grading.classes.filter((c) => !c.own);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = useInBrowser();
  const pickId = useId();
  // Who a change to the school's settings reaches: classes that show letters and have no scale and rounding of their own.
  const reached = grading.classes.filter((c) => c.letters && !(c.settings.scale && c.settings.roundUp !== undefined));
  return (
    <Card title="Grading" description="How every class turns a class grade into a letter. Teachers can see this in Class settings, but not change it.">
      <div className="space-y-6 px-5 py-4" data-testid="admin-grading">
        <SettingsForm
          key={JSON.stringify([grading.settings])}
          courseId={null}
          school={grading.settings}
          applied={grading.settings}
          draft={grading.draft}
          reach={`${plural(reached.reduce((n, c) => n + c.students, 0), "student")} in ${plural(reached.length, "class", "classes")}`}
        />
        <section aria-labelledby={`${pickId}-h`} className="border-t border-slate-200 pt-5">
          <h3 id={`${pickId}-h`} className="text-sm font-semibold text-slate-900">
            Classes with different settings
          </h3>
          {own.length === 0 && <p className="mt-1 text-sm text-slate-600">None. Every class follows the school.</p>}
          <ul className="mt-3 space-y-4">
            {own.map((c) => (
              <OwnClass key={c.id} cls={c} school={grading.settings} rules={rules} />
            ))}
          </ul>
          {following.length > 0 && (
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 basis-56">
                <label htmlFor={pickId} className="text-sm font-medium text-slate-700">
                  Class
                </label>
                <select id={pickId} className={inputClass} value={adding} disabled={!ready} onChange={(e) => setAdding(e.target.value)}>
                  <option value="">Pick a class</option>
                  {following.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.teacher}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={!ready || !adding || busy}
                onClick={async () => {
                  setBusy(true);
                  const r = await saveGradingDraft(adding, {});
                  setBusy(false);
                  setError(r.error ?? null);
                  if (!r.error) setAdding("");
                }}
              >
                {busy ? "Adding…" : "Use different settings"}
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </section>
      </div>
    </Card>
  );
}

function OwnClass({ cls, school, rules }: { cls: GradingClass; school: Letters; rules: AdminRules }) {
  const own = rules.classes[cls.id] ?? { settings: {}, draft: null };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="rounded-lg border border-slate-300 px-4 py-4" data-testid="own-grading">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 text-sm wrap-anywhere">
          <span className="font-semibold text-slate-900">{cls.name}</span>
          <span className="text-slate-600"> · {cls.teacher}</span>
          {!cls.letters && <span className="block text-slate-600">Its teacher has letters turned off.</span>}
        </p>
        <button
          type="button"
          className={smallSecondaryButtonClass}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await clearCourseGrading(cls.id);
            setBusy(false);
            setError(r.error ?? null);
          }}
        >
          {busy ? "Saving…" : "Go back to the school’s settings"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mb-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <SettingsForm
        key={JSON.stringify([cls.settings, school])}
        courseId={cls.id}
        school={school}
        applied={cls.settings}
        draft={cls.draft}
        reach={cls.letters ? plural(cls.students, "student") : "nobody until letters are on"}
      />
      <h4 className="mt-5 mb-3 border-t border-slate-200 pt-4 text-sm font-semibold text-slate-900">How semester grades work</h4>
      <RulesForm
        key={JSON.stringify([own.settings, rules.settings])}
        courseId={cls.id}
        school={rules.settings}
        applied={own.settings}
        draft={own.draft}
        reach={plural(cls.students, "student")}
      />
    </li>
  );
}

type Pick = "school" | "plus" | "plain" | "own";

/** The scale and rounding, for the school or for one class (whose choices start as the school's). */
function SettingsForm({ courseId, school, applied, draft, reach }: { courseId: string | null; school: Letters; applied: OwnLetters; draft: OwnLetters | null; reach: string }) {
  const id = useId();
  const ready = useInBrowser();
  const start = draft ?? applied;
  const nextKey = useRef(100);
  const typed = (scale: ScaleRow[]): TypedRow[] => scale.map((r) => ({ key: nextKey.current++, letter: r.letter, from: String(r.from) }));
  const pickOf = (scale: ScaleRow[] | undefined): Pick => (!scale ? "school" : sameScale(scale, PLUS_MINUS) ? "plus" : sameScale(scale, PLAIN) ? "plain" : "own");
  const [pick, setPick] = useState<Pick>(() => pickOf(start.scale));
  const [rows, setRows] = useState<TypedRow[]>(() => (start.scale ?? school.scale).map((r, i) => ({ key: i, letter: r.letter, from: String(r.from) })));
  const [roundUp, setRoundUp] = useState<boolean | undefined>(start.roundUp);
  const [waiting, setWaiting] = useState(draft !== null);
  const [busy, setBusy] = useState<"apply" | "undo" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = useAutosave(async (value: OwnLetters) => saveGradingDraft(courseId, value));
  const problem = pick === "own" ? scaleProblem(rows) : null;

  const settle = (p: Pick, r: TypedRow[], up: boolean | undefined, now = true) => {
    if (p === "own" && scaleProblem(r)) return;
    const value: OwnLetters = {
      ...(p === "school" ? {} : { scale: p === "plus" ? PLUS_MINUS : p === "plain" ? PLAIN : fromTyped(r) }),
      ...(up === undefined ? {} : { roundUp: up }),
    };
    setWaiting(JSON.stringify([value.scale, value.roundUp]) !== JSON.stringify([applied.scale, applied.roundUp]));
    if (now) save.saveNow(value);
    else save.schedule(value);
  };
  const choose = (p: Pick) => {
    const next = p === "own" ? rows : typed(p === "plus" ? PLUS_MINUS : p === "plain" ? PLAIN : school.scale);
    setPick(p);
    setRows(next);
    settle(p, next, roundUp);
  };
  const edit = (next: TypedRow[]) => {
    setRows(next);
    settle("own", next, roundUp, false);
  };
  const rounding = roundUp ?? school.roundUp;

  const act = async (what: "apply" | "undo") => {
    setBusy(what);
    const r = await (what === "apply" ? applyGrading(courseId) : undoGradingDraft(courseId));
    setBusy(null);
    setError(r.error ?? null);
    if (r.error) return;
    setWaiting(false);
    // After Apply the page comes back with the new settings, and the form starts from them.
    if (what === "apply") return;
    setPick(pickOf(applied.scale));
    setRows(typed(applied.scale ?? school.scale));
    setRoundUp(applied.roundUp);
  };

  return (
    <div className="space-y-5" data-testid="grading-form">
      <fieldset disabled={!ready || busy !== null} className="space-y-2">
        <legend className="text-sm font-semibold text-slate-900">Letter scale</legend>
        {(
          [
            ...(courseId ? [["school", "The school’s"] as const] : []),
            ["plus", "Plus and minus, from A to F"],
            ["plain", "Plain A to F"],
            ["own", "Make your own"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex items-center gap-2 text-sm text-slate-800">
            <input type="radio" name={`${id}-scale`} className="size-4 accent-brand-600" checked={pick === value} onChange={() => choose(value)} />
            {label}
          </label>
        ))}
        <div className="relative overflow-x-auto pt-1">
          <table className="text-left text-sm" data-testid="scale-table">
            <thead className="text-xs text-slate-600">
              <tr>
                <th scope="col" className="w-24 py-1 pr-3 font-medium">Letter</th>
                <th scope="col" className="w-28 py-1 pr-3 font-medium">Starts at</th>
                <th scope="col" className="py-1 pr-3 font-medium">{rounding ? "With rounding, from" : "From"}</th>
                <th scope="col" className="py-1"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key} className="border-t border-slate-100">
                  {pick === "own" ? (
                    <>
                      <td className="py-1.5 pr-3">
                        <input
                          aria-label={`Letter ${i + 1}`}
                          className={`${inputClass} mt-0 w-20`}
                          value={r.letter}
                          maxLength={4}
                          aria-invalid={problem?.key === r.key || undefined}
                          onChange={(e) => edit(rows.map((x) => (x.key === r.key ? { ...x, letter: e.target.value } : x)))}
                        />
                      </td>
                      <td className="py-1.5 pr-3">
                        <input
                          aria-label={`${r.letter || `Letter ${i + 1}`} starts at`}
                          inputMode="numeric"
                          className={`${inputClass} mt-0 w-20 text-right`}
                          value={r.from}
                          maxLength={3}
                          aria-invalid={problem?.key === r.key || undefined}
                          onChange={(e) => edit(rows.map((x) => (x.key === r.key ? { ...x, from: e.target.value } : x)))}
                        />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-1.5 pr-3 font-semibold text-slate-900">{r.letter}</td>
                      <td className="py-1.5 pr-3 tabular-nums text-slate-800">{r.from}</td>
                    </>
                  )}
                  <td className="py-1.5 pr-3 tabular-nums text-slate-700">
                    {problem?.key === r.key ? (
                      <span role="alert" className="font-medium text-red-700">Not saved. {problem.text}</span>
                    ) : /^\d{1,3}$/.test(r.from.trim()) ? (
                      `${startsAt(Number(r.from), rounding)}%`
                    ) : null}
                  </td>
                  <td className="py-1.5">
                    {pick === "own" && rows.length > 2 && (
                      <button
                        type="button"
                        aria-label={`Remove ${r.letter || `letter ${i + 1}`}`}
                        className={smallSecondaryButtonClass}
                        onClick={() => edit(rows.filter((x) => x.key !== r.key))}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pick === "own" && rows.length < 20 && (
          <button
            type="button"
            className={smallSecondaryButtonClass}
            // Above the lowest letter, which always starts at 0.
            onClick={() => edit([...rows.slice(0, -1), { key: nextKey.current++, letter: "", from: "" }, rows[rows.length - 1]])}
          >
            + Add a letter
          </button>
        )}
      </fieldset>

      <fieldset disabled={!ready || busy !== null} className="space-y-2">
        <legend className="text-sm font-semibold text-slate-900">Rounding</legend>
        {(
          [
            ...(courseId ? [[undefined, "The school’s"] as const] : []),
            [true, "Round up from .45"],
            [false, "Don’t round"],
          ] as const
        ).map(([value, label]) => (
          <label key={label} className="flex items-center gap-2 text-sm text-slate-800">
            <input
              type="radio"
              name={`${id}-round`}
              className="size-4 accent-brand-600"
              checked={roundUp === value}
              onChange={() => {
                setRoundUp(value);
                settle(pick, rows, value);
              }}
            />
            {label}
          </label>
        ))}
        {!problem && <p className="text-sm text-slate-600">{roundingText({ scale: pick === "own" ? fromTyped(rows) : pick === "school" ? school.scale : pick === "plus" ? PLUS_MINUS : PLAIN, roundUp: rounding })}</p>}
      </fieldset>

      <SavedCheck state={save.state} error={save.error} />
      {waiting && (
        <Message kind="warn" role="status" testId="grading-pending">
          <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1 basis-56">
            <strong className="font-semibold">Not applied yet.</strong> Applying uses this for {reach}. Percents don&rsquo;t change; some letters may.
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
