"use client";

import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import type { AnswerValue } from "@/lib/labs/titration/attempt";
import type { FreePlayReport } from "@/lib/labs/titration/report";
import { ANSWER_IDS, ACCURATE_TRIALS, MAX_CHECKS, trialName, type CalculationId, type CheckState, type Question, type Score } from "@/lib/labs/titration/scoring";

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
  /** Each calculation's checks so far (from the attempt's log). */
  checks: Record<CalculationId, CheckState>;
  /** "Check my answers": checks each calculation that's filled in, changed since its last check, and not locked. */
  onCheck: () => void;
  onHandIn: () => void;
  /** Null until handed in. */
  score: Score | null;
  /** Handing in: the server is saving and scoring it. */
  scoring?: boolean;
  /** Why the last hand-in didn't go through. */
  error?: string | null;
  /** The true unknown, shown once handed in. */
  unknownM: number;
  onClose: () => void;
  onLeave: () => void;
};

const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function LabReport(props: LabReportProps) {
  const { titres, questions, draft, onDraft, checks, onCheck, onHandIn, score, scoring = false, error = null, unknownM, onClose, onLeave } = props;
  const blank = (v: AnswerValue | undefined) => v === null || v === undefined || String(v).trim() === "";
  const missing = CALCULATIONS.some((c) => blank(draft[ANSWER_IDS[c.id]])) || questions.some((q) => typeof draft[q.id] !== "number");
  const checkable = CALCULATIONS.some((c) => {
    const text = String(draft[ANSWER_IDS[c.id]] ?? "").trim();
    return text !== "" && !checks[c.id].locked && text !== checks[c.id].lastText;
  });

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
              if (!missing && !scoring) onHandIn();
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
                const check = checks[c.id];
                const text = String(draft[id] ?? "");
                return (
                  <div key={id}>
                    <label className="block text-sm font-medium text-slate-800">
                      {c.label}
                      <span className="block text-xs font-normal text-slate-500">{c.hint}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        spellCheck={false}
                        autoFocus={i === 0}
                        value={text}
                        readOnly={check.locked}
                        onChange={(e) => onDraft(id, e.target.value)}
                        placeholder={c.placeholder}
                        className={`${inputClass} ${check.right ? "border-[#007a37] bg-green-50" : check.locked ? "bg-slate-100 text-slate-600" : ""}`}
                        aria-describedby={check.tries ? `${id}-check` : undefined}
                        data-testid={`answer-${id}`}
                      />
                    </label>
                    {check.tries > 0 && <CheckNote id={`${id}-check`} check={check} average={c.id === "average"} changed={text.trim() !== check.lastText} />}
                  </div>
                );
              })}
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={onCheck} disabled={!checkable || scoring} className={secondaryButtonClass} data-testid="check-answers">
                Check my answers
              </button>
              <p className="text-xs text-slate-500">
                Up to {MAX_CHECKS} checks for each calculation. Right by the last one gets full points; the right values show once you hand in.
              </p>
            </div>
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
              {error ? (
                <p className="text-sm text-red-700" role="alert" data-testid="hand-in-error">
                  {error}
                </p>
              ) : (
                missing && <p className="text-sm text-slate-500">Answer everything to hand it in.</p>
              )}
              <button type="submit" disabled={missing || scoring} className={primaryButtonClass} data-testid="hand-in">
                {scoring ? "Scoring your lab…" : "Hand in"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

const OFF: Record<NonNullable<CheckState["off"]>, string> = {
  number: "the number is off.",
  unit: "the number's right; check the units.",
  sigfigs: "the number's right; check the significant figures.",
};

/** Under a checked calculation: right, or what's off and how many checks are left. */
function CheckNote({ id, check, average, changed }: { id: string; check: CheckState; average: boolean; changed: boolean }) {
  if (check.right) {
    return (
      <p id={id} className="mt-1 text-xs font-semibold text-[#007a37]" data-testid={`${id}-result`}>
        ✓ Right
      </p>
    );
  }
  const left = MAX_CHECKS - check.tries;
  const off = check.off === "sigfigs" && average ? "the number's right; check the decimal places." : check.off ? OFF[check.off] : "";
  return (
    <p id={id} className="mt-1 text-xs text-amber-800" data-testid={`${id}-result`}>
      <span className="font-semibold">Not quite</span>
      {changed && !check.locked ? " (before your change)" : ""}: {off}{" "}
      {check.locked ? "No checks left: this answer is marked as it is." : `${left} ${left === 1 ? "check" : "checks"} left.`}
    </p>
  );
}

/** The score by area, with what lost points. In the lab's dialog, and on the report page (no Leave button there). */
export function Report({ score, unknownM, onLeave }: { score: Score; unknownM: number; onLeave?: () => void }) {
  const earlier = score.scoringVersion !== undefined && Number(score.scoringVersion.split(".")[0]) < 2;
  return (
    <div className="mt-3">
      {earlier && (
        <p className="mb-3 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700" data-testid="report-earlier-rubric">
          Scored with the earlier rubric (before December 2026), so its areas and points differ from newer reports.
        </p>
      )}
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
            {a.notes?.length ? (
              <ul className="mt-2 space-y-0.5 text-xs text-slate-500" data-testid={`report-${a.id}-notes`}>
                {a.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">The first time Salty corrects a kind of mistake doesn&apos;t cost points; doing it again does.</p>
      {onLeave && (
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="report-leave">
            Leave lab
          </button>
        </div>
      )}
    </div>
  );
}

const mL = (n: number | null) => (n === null ? "—" : `${n.toFixed(2)} mL`);

/** Free play's report (docs/lab-attempts-design.md §6) in the lab: a dialog over the bench. */
export function FreePlayReportView({ report, onClose, onLeave }: { report: FreePlayReport; onClose: () => void; onLeave: () => void }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-report-title"
        className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl"
        data-testid="free-play-report"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="free-report-title" className="text-xl font-semibold text-slate-900">
            Your free play results
          </h2>
          <button type="button" onClick={onClose} className={secondaryButtonClass} data-testid="free-report-close">
            Back to the lab
          </button>
        </div>
        <FreePlayResults report={report} />
        <div className="mt-5 flex justify-end">
          <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="free-report-leave">
            Leave lab
          </button>
        </div>
      </div>
    </div>
  );
}

/** Free play's readings and results, no points (the dialog and the report page). */
export function FreePlayResults({ report }: { report: FreePlayReport }) {
  const { trials, spreadML, concordant, meanML, equivalenceML, unknownM } = report;
  return (
    <>
      <p className="mt-2 text-sm text-slate-600">
        The unknown acid was <span className="font-semibold text-slate-900">{unknownM.toFixed(3)} M HCl</span>, so the endpoint was at{" "}
        {equivalenceML.toFixed(2)} mL of NaOH. Free play isn&apos;t scored.
      </p>
      {trials.length === 0 ? (
        <p className="mt-4 text-sm text-slate-700">You didn&apos;t record any readings.</p>
      ) : (
        <table className="mt-4 w-full text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="py-1 font-medium">Trial</th>
              <th className="py-1 font-medium">Initial</th>
              <th className="py-1 font-medium">Final</th>
              <th className="py-1 font-medium">Titre</th>
              <th className="py-1 font-medium">Past the endpoint</th>
            </tr>
          </thead>
          <tbody className="text-slate-800">
            {trials.map((t) => (
              <tr key={t.trial} className="border-t border-slate-100" data-testid={`free-report-trial-${t.trial}`}>
                <td className="py-1.5 capitalize">{t.name.replace(/^the /, "")}</td>
                <td className="py-1.5">{mL(t.initialML)}</td>
                <td className="py-1.5">{mL(t.finalML)}</td>
                <td className="py-1.5 font-semibold">{mL(t.titreML)}</td>
                <td className="py-1.5">
                  {t.overshootML === null ? "—" : t.overshootML < 0 ? `stopped ${(-t.overshootML).toFixed(2)} mL short` : mL(t.overshootML)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ul className="mt-4 space-y-1 text-sm text-slate-700">
        <li data-testid="free-report-spread">
          {spreadML === null ? "Finish at least two trials after the rough one to compare titres." : `Your titres (not the rough trial) are within ${spreadML.toFixed(2)} mL of each other.`}
        </li>
        {spreadML !== null && (
          <li data-testid="free-report-mean">
            {meanML === null
              ? "None of them agree within 0.10 mL, so there's no concordant mean."
              : `Concordant titres (within 0.10 mL): ${concordant.map((c) => c.toFixed(2)).join(", ")} mL. Their mean is ${meanML.toFixed(2)} mL.`}
          </li>
        )}
      </ul>
    </>
  );
}
