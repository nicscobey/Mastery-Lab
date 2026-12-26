"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { AMMONIA, WORKED, WORKED_ACTUAL, WORKED_LIMIT, equationText, r3, saltReaction, sig } from "@/lib/labs/stoichiometry/chem";
import { ownActual, ownLimit, ownMass, ownPercent, type Field, type LabStep, type Problem } from "@/lib/labs/stoichiometry/lesson";
import { scoopedG, variantOf, type Bench } from "@/lib/labs/stoichiometry/model";
import type { Answer, Run } from "@/lib/labs/stoichiometry/run";
import { Calculator } from "./calculator";
import { ALL_SHOWN, BigEquation, LimitMap, MassMap, YieldMap, limitStage, massStage } from "./sums";

// The card beside the bench: the worked example while Salty explains it, the
// same picture with the student's own numbers and boxes to fill in, or the
// moles in the dish as the acid goes in. One at a time, always in the same
// place. A wrong answer says, under its own box, what went wrong.

export function CardFrame({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <section
      aria-label={title}
      className="pointer-events-auto absolute top-16 right-12 z-30 max-h-[calc(100%-5rem)] w-[27rem] overflow-y-auto rounded-xl bg-white/97 p-4 shadow-xl ring-1 ring-slate-200 max-lg:w-[24rem] max-sm:inset-x-3 max-sm:top-30 max-sm:max-h-[52%] max-sm:w-auto max-sm:p-3"
      data-lab-overlay
      data-lab-panel
      data-testid={testId}
    >
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

/** Salty's worked example, as far as he's got (`stage`). */
export function WorkedCard({ kind, stage }: { kind: LabStep["worked"]; stage: number }) {
  if (!kind || kind === "live") return null;
  return (
    <CardFrame title="Worked example: making ammonia" testId="worked-card">
      <WorkedMap kind={kind} stage={stage} />
    </CardFrame>
  );
}
function WorkedMap({ kind, stage }: { kind: LabStep["worked"]; stage: number }) {
  return (
    <>
      {kind === "equation" && <BigEquation reaction={AMMONIA} ratio={stage >= 2 ? [0, 2] : null} />}
      {kind === "mass" && <MassMap m={WORKED} shown={massStage(WORKED, stage)} />}
      {kind === "limit" && <LimitMap l={WORKED_LIMIT} shown={limitStage(stage)} />}
      {kind === "yield" && <YieldMap actual={sig(WORKED_ACTUAL)} theoretical={sig(WORKED.toGrams)} percent={stage >= 1 ? sig(r3((WORKED_ACTUAL / WORKED.toGrams) * 100)) : undefined} />}
      {kind === "mass" && stage >= 2 && <p className="mt-1 text-xs text-slate-600">B = Before, C = Change, A = After, all in moles. XS = in excess.</p>}
    </>
  );
}

/** The step's worked example again, with what Salty said, to look back at while working. */
function LookBack({ step, bench }: { step: LabStep; bench: Bench }) {
  const [open, setOpen] = useState(false);
  const example = useRef<HTMLDivElement>(null);
  // It opens under the boxes, often past the end of the card: bring it up.
  useEffect(() => {
    if (open) example.current?.scrollIntoView({ block: "start" });
  }, [open]);
  if (!step.worked || step.worked === "live" || step.say.length === 0) return null;
  return (
    <div className="mt-3 border-t border-slate-200 pt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-9 text-sm font-medium text-brand-700 underline underline-offset-2" data-testid="look-back">
        {open ? "Hide the ammonia example" : "Look at the ammonia example again"}
      </button>
      {open && (
        <div ref={example} className="mt-1 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200" data-testid="look-back-example">
          <WorkedMap kind={step.worked} stage={step.say.at(-1)!.stage ?? 0} />
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-slate-800">
            {step.say.map((s, i) => (
              <li key={i}>{typeof s.text === "function" ? s.text(bench) : s.text}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/** The student's own numbers, with a box for each one still to find. */
function OwnMap({ step, run }: { step: LabStep; run: Run }) {
  const b = run.bench;
  const got = (id: string, field: string): boolean => run.done.includes(id) || !!run.answers[id]?.[field]?.right;
  const box = (id: string, field: string) => (got(id, field) ? true : step.id === id ? null : undefined);
  switch (step.own) {
    case "equation":
      return <BigEquation reaction={saltReaction(b.r.variant)} />;
    case "mass": {
      const m = ownMass(b);
      const salt = box("own-change", "salt");
      const acid = box("own-change", "acid");
      return <MassMap m={m} shown={{ mol: box("own-moles", "moles"), before: got("own-moles", "moles"), change: [step.id !== "own-moles" || undefined, acid, salt, salt || undefined, salt || undefined], after: !!salt && !!acid, grams: box("own-grams", "grams") }} />;
    }
    case "limit": {
      const which = box("own-limit", "limiting");
      return <LimitMap l={ownLimit(b)} shown={{ a: box("own-limit", "from-powder"), b: box("own-limit", "from-acid"), which: which || undefined, left: box("own-left", "left") }} />;
    }
    case "yield":
      return (
        <YieldMap
          actual={got("actual", "actual") ? ownActual(b).toFixed(2) : null}
          theoretical={sig(ownMass(b).toGrams)}
          percent={step.id === "actual" ? undefined : got("percent", "percent") ? sig(ownPercent(b)) : null}
          from={[b.rows.dryG.at(-1)!.toFixed(2), b.rows.dishG!.toFixed(2)]}
        />
      );
    case "live":
      return <LiveTable bench={b} />;
    default:
      return null;
  }
}

/** The moles in the dish right now: before, changed, and what's there. */
export function LiveTable({ bench }: { bench: Bench }) {
  const v = variantOf(bench);
  const reaction = saltReaction(bench.r.variant);
  const start = scoopedG(bench) / v.molarMass;
  const used = Math.max(0, start - bench.carbonateG / v.molarMass);
  const acid = bench.acidMol;
  const f = (n: number) => (n < 0.000005 ? "0" : n.toFixed(5));
  const rows: [string, string[]][] = [
    ["Put in", [f(start), f(acid), "0", "0", "0"]],
    ["Change", [used, used * v.acidPer, used * v.saltPer, used, used].map((n, i) => (n < 0.000005 ? "0" : `${i < 2 ? "−" : "+"}${n.toFixed(5)}`))],
    ["Now", [f(start - used), f(acid - used * v.acidPer), f(used * v.saltPer), f(used), f(used)]],
  ];
  const cell = "border border-slate-300 px-0.5 py-1.5 text-center";
  return (
    <>
      <p className="mt-1 text-sm font-semibold text-slate-800">{equationText(reaction)}</p>
      <table className="mt-2 w-full border-collapse text-xs text-slate-900 tabular-nums max-lg:text-[11px] max-sm:text-[10.5px]" data-testid="live-table">
        <thead>
          <tr>
            <th className={`${cell} bg-slate-100`}>mol</th>
            {reaction.species.map((x) => (
              <th key={x.formula} className={`${cell} bg-slate-100`}>
                {x.formula}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, values]) => (
            <tr key={name} className={name === "Now" ? "font-bold" : ""}>
              <th scope="row" className={`${cell} bg-slate-50 text-left font-semibold`}>
                {name}
              </th>
              {values.map((t, i) => (
                <td key={i} className={`${cell} ${name === "Now" && i < 2 ? (t === "0" ? "bg-rose-50" : "bg-emerald-50") : name === "Now" && i === 2 ? "bg-violet-50" : ""}`}>
                  {t}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-slate-600">The CO₂ made bubbles away into the air.</p>
    </>
  );
}

/** A problem to do alone; worked out in full once it's been checked. */
export function ProblemView({ problem, solved }: { problem: Problem; solved: boolean }) {
  if (problem.kind === "yield")
    return (
      <>
        <p className="mt-1 text-[15px] text-slate-900">{problem.p.story} What is the percent yield?</p>
        {solved && <YieldMap actual={sig(problem.p.actual)} theoretical={sig(problem.p.theoretical)} percent={sig(problem.p.percent)} />}
      </>
    );
  const reaction = problem.kind === "mass" ? problem.p.m.reaction : problem.p.l.reaction;
  return (
    <>
      <p className="mt-1 text-[15px] text-slate-900">
        {problem.p.story}
        {problem.kind === "limit" && ` Which reactant is limiting, how much ${reaction.species[problem.p.l.to].formula} forms, and how much of the other reactant is left over?`}
      </p>
      {!solved && <p className="mt-2 text-center text-lg font-semibold text-slate-900">{equationText(reaction)}</p>}
      {problem.kind === "mass" && !solved && (
        <p className="mt-1 text-center text-sm text-slate-700">
          {[problem.p.m.from, problem.p.m.to].map((i) => `${reaction.species[i].formula}: ${reaction.species[i].molarMass.toFixed(2)} g/mol`).join("   ·   ")}
        </p>
      )}
      {solved && (problem.kind === "mass" ? <MassMap m={problem.p.m} shown={ALL_SHOWN(problem.p.m)} /> : <LimitMap l={problem.p.l} shown={limitStage(4)} />)}
    </>
  );
}

/** The moles in the dish, with nothing to fill in. */
export function LiveCard({ bench }: { bench: Bench }) {
  return (
    <CardFrame title="Moles in the dish" testId="live-card">
      <LiveTable bench={bench} />
    </CardFrame>
  );
}

/** Boxes to fill in. `review`: a problem that's been checked, worked out in full. */
export function AnswerCard({ step, run, problem, onCheck, review, onNext }: { step: LabStep; run: Run; problem: string | null; onCheck: (given: Record<string, string>, show?: boolean) => void; review: boolean; onNext: () => void }) {
  const fields = step.fields!(run.bench);
  const answers = run.answers[step.id] ?? {};
  const [given, setGiven] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  }, []);
  // On a small screen the help can be past the end of the card: bring the first of it up.
  const checked = Object.values(answers).map((a) => `${a.given}${a.misses}${a.shown ?? ""}`).join();
  useEffect(() => {
    if (checked && !review) form.current?.querySelector("[data-help]")?.scrollIntoView({ block: "nearest" });
  }, [checked, review]);
  useEffect(() => {
    if (review) next.current?.focus({ preventScroll: true });
  }, [review]);
  const waiting = fields.some((f) => !answers[f.id]?.right && !given[f.id]?.trim() && !answers[f.id]?.help);
  const score = fields.filter((f) => answers[f.id]?.right).length;
  const v = variantOf(run.bench);
  return (
    <CardFrame title={step.ask ?? step.task} testId="answer-card">
      {step.id === "powder-mass" && (
        <p className="mt-2 text-[15px] font-semibold text-slate-900 tabular-nums">
          Dish and powder: {run.bench.rows.dishCarbonateG!.toFixed(2)} g<br />
          Empty dish: {run.bench.rows.dishG!.toFixed(2)} g
        </p>
      )}
      {step.problem ? <ProblemView problem={step.problem} solved={review} /> : <OwnMap step={step} run={run} />}
      {step.id === "own-moles" && <p className="mt-1 text-xs text-slate-600">{v.formula} is {v.name}.</p>}
      {step.id === "own-change" && <p className="mt-1 text-xs text-slate-600">B = Before, C = Change, A = After, all in moles. XS = in excess.</p>}
      <form
        ref={form}
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (review) onNext();
          else onCheck(given);
        }}
      >
        {fields.map((f) => (
          <FieldRow key={f.id} id={`${step.id}-${f.id}`} field={f} value={given[f.id] ?? ""} answer={answers[f.id]} onChange={(t) => setGiven((g) => ({ ...g, [f.id]: t }))} review={review} />
        ))}
        {problem && !review && (
          <p className="text-sm font-medium text-red-700" role="alert" data-testid="card-problem">
            {problem}
          </p>
        )}
        <div className="flex items-center justify-end gap-3">
          {review && (
            <p className="mr-auto text-sm font-semibold text-slate-900" role="status">
              {score} of {fields.length} right
            </p>
          )}
          {!review && fields.some((f) => f.kind === "number" && f.unit !== "g") && <p className="mr-auto text-xs text-slate-600">Round to 3 significant figures.</p>}
          {!review && waiting && (
            <button type="button" onClick={() => onCheck(given, true)} className="min-h-10 rounded-lg px-2 text-sm font-medium text-brand-700 underline underline-offset-2" data-testid="card-show">
              {step.final ? "I'm stuck" : "Show me how"}
            </button>
          )}
          <button ref={next} type="submit" className={primaryButtonClass} data-testid={review ? "card-next" : "card-check"}>
            {review ? "Next" : "Check"}
          </button>
        </div>
      </form>
      {!review && fields.some((f) => f.kind === "number") && <Calculator />}
      {!review && <LookBack step={step} bench={run.bench} />}
    </CardFrame>
  );
}

function FieldRow({ id, field, value, answer, onChange, review }: { id: string; field: Field; value: string; answer: Answer | undefined; onChange: (v: string) => void; review: boolean }) {
  const right = answer?.right ?? false;
  const locked = right || review;
  // A choice changed since it was checked: the note is about the old one, so it goes.
  const note = answer && !right && (review || value.trim() === "" || answer.given === value || answer.shown || field.kind !== "choice") ? answer.help : null;
  // Asked to be shown, not wrong: it doesn't look like a mistake.
  const asked = answer?.given === "" && !!answer.shown;
  const shown = locked && answer ? answer.given : value;
  const describedBy = note ? `${id}-note` : undefined;
  return (
    <div data-testid={`field-${field.id}`}>
      {field.kind === "choice" ? (
        <fieldset disabled={locked} aria-describedby={describedBy}>
          <legend className="text-sm font-medium text-slate-800">
            {field.label} {right && <Tick />}
          </legend>
          <div className={`mt-1 flex gap-1.5 ${field.choices.some((c) => c.length > 18) ? "flex-col" : "flex-wrap"}`}>
            {field.choices.map((c) => {
              const on = shown === c;
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(c)}
                  className={`min-h-9 rounded-lg px-3 py-1 text-left text-sm font-medium ring-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
                    on ? (right ? "bg-green-50 text-[#006b30] ring-2 ring-[#007a37]" : "bg-brand-600 text-white ring-brand-600") : "bg-white text-slate-800 ring-slate-300 enabled:hover:bg-slate-50 disabled:text-slate-500"
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
          <label htmlFor={id} className="mr-auto">
            {field.label} {right && <Tick />}
          </label>
          <input
            id={id}
            value={shown}
            readOnly={locked}
            onChange={(e) => onChange(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            maxLength={12}
            aria-invalid={note !== null && !asked}
            aria-describedby={describedBy}
            className={`w-24 rounded-md border bg-white px-2 py-1.5 text-center text-base font-semibold outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 ${right ? "border-[#007a37] bg-green-50 text-[#006b30]" : note && !asked ? "border-amber-500" : "border-slate-400"}`}
            data-testid={`input-${field.id}`}
          />
          <span className="w-7 text-slate-700">{field.unit}</span>
        </div>
      )}
      {answer?.note && right && (
        <p className="mt-1.5 rounded-lg bg-green-50 px-3 py-2 text-sm text-[#006b30]" data-testid={`note-${field.id}`}>
          {answer.note}
        </p>
      )}
      {note && (
        <p id={`${id}-note`} className={`mt-1.5 rounded-lg px-3 py-2 text-sm ${asked ? "bg-brand-50 text-slate-900 ring-1 ring-brand-200" : "bg-amber-50 text-amber-900"}`} role={asked ? "status" : "alert"} data-help data-testid={`help-${field.id}`}>
          <span className="font-semibold">{asked ? "Here's how." : "Not quite."}</span> {note}
        </p>
      )}
    </div>
  );
}

const Tick = () => (
  <span className="text-xs font-semibold text-[#007a37]">
    <span aria-hidden>✓ </span>Right
  </span>
);
