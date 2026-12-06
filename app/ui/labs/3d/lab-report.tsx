"use client";

import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import type { AnswerValue } from "@/lib/labs/titration/attempt";
import { ANSWER_IDS, ACCURATE_TRIALS, trialName, type Question, type Score } from "@/lib/labs/titration/scoring";

// The end of a guided run (docs/titration-lab.md, "Scoring rubric"). First the
// results sheet: the student's calculations, typed with their units, and
// Salty's questions. Handing it in ends the attempt; then the report: the
// score by area and, in plain language, what lost points. The points come
// from the scoring module (lib/labs/titration/scoring.ts); nothing is worked
// out here.

const CALCULATIONS: { id: keyof typeof ANSWER_IDS; label: string; hint: string; placeholder: string }[] = [
  { id: "average", label: "Average titre", hint: "of your accurate titres that agree within 0.10 mL", placeholder: "e.g. 23.45 mL" },
  { id: "molesNaOH", label: "Moles of NaOH", hint: "0.100 M × your average titre in liters", placeholder: "e.g. 0.00235 mol" },
  { id: "molesHCl", label: "Moles of HCl", hint: "NaOH and HCl react 1 : 1", placeholder: "e.g. 0.00235 mol" },
  { id: "concentration", label: "Concentration of the HCl", hint: "moles of HCl ÷ 0.02500 L", placeholder: "e.g. 0.0940 M" },
];

export type LabReportProps = {
  /** The accurate trials' titres (null if not finished), for reference while calculating. */
  titres: (number | null)[];
  questions: Question[];
  /** The answers so far, by answer id. */
  draft: Record<string, AnswerValue>;
  onDraft: (id: string, value: AnswerValue) => void;
  onHandIn: () => void;
  /** Null until handed in. */
  score: Score | null;
  /** The true unknown, shown once handed in. */
  unknownM: number;
  onClose: () => void;
  onLeave: () => void;
};

const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function LabReport(props: LabReportProps) {
  const { titres, questions, draft, onDraft, onHandIn, score, unknownM, onClose, onLeave } = props;
  const blank = (v: AnswerValue | undefined) => v === null || v === undefined || String(v).trim() === "";
  const missing = CALCULATIONS.some((c) => blank(draft[ANSWER_IDS[c.id]])) || questions.some((q) => typeof draft[q.id] !== "number");

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lab-report-title"
        className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl"
        data-testid={score ? "lab-report" : "results-sheet"}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="lab-report-title" className="text-xl font-semibold text-slate-900">
            {score ? "Your lab report" : "Results sheet"}
          </h2>
          <button type="button" onClick={onClose} className={secondaryButtonClass} data-testid="report-close">
            Back to the lab
          </button>
        </div>

        {score ? (
          <Report score={score} unknownM={unknownM} onLeave={onLeave} />
        ) : (
          <form
            className="mt-3 space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!missing) onHandIn();
            }}
          >
            <p className="text-sm text-slate-600">
              Your accurate titres:{" "}
              <span className="font-semibold text-slate-900">
                {ACCURATE_TRIALS.map((t, i) => `${trialName(t)} ${titres[i] === null ? "not done" : `${titres[i]!.toFixed(2)} mL`}`).join(" · ")}
              </span>
            </p>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-1 text-sm font-semibold text-slate-900">Your calculations (include the units)</legend>
              {CALCULATIONS.map((c, i) => {
                const id = ANSWER_IDS[c.id];
                return (
                  <label key={id} className="block text-sm font-medium text-slate-800">
                    {c.label}
                    <span className="block text-xs font-normal text-slate-500">{c.hint}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      spellCheck={false}
                      autoFocus={i === 0}
                      value={String(draft[id] ?? "")}
                      onChange={(e) => onDraft(id, e.target.value)}
                      placeholder={c.placeholder}
                      className={inputClass}
                      data-testid={`answer-${id}`}
                    />
                  </label>
                );
              })}
            </fieldset>
            {questions.map((q, n) => (
              <fieldset key={q.id} className="space-y-1.5">
                <legend className="text-sm font-semibold text-slate-900">
                  Salty asks ({n + 1} of {questions.length}): <span className="font-normal">{q.text}</span>
                </legend>
                {q.choices.map((choice, i) => (
                  <label key={choice} className="flex items-start gap-2 rounded-lg px-2 py-1 text-sm text-slate-800 hover:bg-slate-50">
                    <input
                      type="radio"
                      name={q.id}
                      checked={draft[q.id] === i}
                      onChange={() => onDraft(q.id, i)}
                      className="mt-0.5 accent-brand-600"
                      data-testid={`answer-${q.id}-${i}`}
                    />
                    {choice}
                  </label>
                ))}
              </fieldset>
            ))}
            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              {missing && <p className="text-sm text-slate-500">Answer everything to hand it in.</p>}
              <button type="submit" disabled={missing} className={primaryButtonClass} data-testid="hand-in">
                Hand in
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function Report({ score, unknownM, onLeave }: { score: Score; unknownM: number; onLeave: () => void }) {
  return (
    <div className="mt-3">
      <p className="text-4xl font-bold text-brand-700" data-testid="report-total">
        {points(score.total)}
        <span className="text-xl font-semibold text-slate-500"> / {score.outOf}</span>
      </p>
      <p className="mt-1 text-sm text-slate-600">The unknown acid was {unknownM.toFixed(3)} M HCl.</p>
      <ul className="mt-4 space-y-3">
        {score.areas.map((a) => (
          <li key={a.id} className="rounded-xl bg-slate-50 px-4 py-3" data-testid={`report-${a.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-slate-900">{a.name}</span>
              <span className="font-semibold text-slate-900">
                {points(a.points)} / {a.outOf}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${(a.points / a.outOf) * 100}%` }} />
            </div>
            {a.lost.length ? (
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                {a.lost.map((l) => (
                  <li key={l.why} className="flex justify-between gap-3">
                    <span>{l.why}</span>
                    <span className="shrink-0 font-semibold text-red-700">−{points(l.points)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[#007a37]">Full marks.</p>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">The first time Salty corrects a kind of mistake doesn&apos;t cost points; doing it again does.</p>
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="report-leave">
          Leave lab
        </button>
      </div>
    </div>
  );
}
