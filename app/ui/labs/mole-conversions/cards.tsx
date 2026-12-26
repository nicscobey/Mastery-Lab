"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { FACTORS, factorText, type Factor } from "@/lib/labs/mole-conversions/chain";
import { shown, type Answer, type Bench } from "@/lib/labs/mole-conversions/model";
import type { Card, Field, LabStep, Weigh } from "@/lib/labs/mole-conversions/steps";
import { SUBSTANCES, formulaOf, molesOf, particlesOf, sci, three, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { AtomicMasses, ChainView, Fraction, MolarView, MolarWorked, KindsView, PathView, builtTo, type Filled } from "./chain-view";

// The card beside the bench: a worked example, a sample to weigh out, or
// something to work out. One card at a time, always in the same place. A
// wrong answer says, under its own box, what went wrong.

function CardFrame({ title, children, testId, tall = false }: { title: string; children: React.ReactNode; testId: string; /** A long card: it may run down past the controls. */ tall?: boolean }) {
  return (
    <section
      aria-label={title}
      className={`pointer-events-auto absolute top-16 right-12 z-30 ${tall ? "max-h-[calc(100%-5rem)] max-sm:max-h-[58%]" : "max-h-[calc(100%-15rem)] max-sm:max-h-[34%] xl:max-h-[calc(100%-11rem)]"} w-[24.5rem] overflow-y-auto rounded-xl bg-white/95 p-4 shadow-xl ring-1 ring-slate-200 max-sm:inset-x-3 max-sm:top-30 max-sm:right-3 max-sm:w-auto max-sm:p-3`}
      data-lab-overlay
      data-lab-panel
      data-testid={testId}
    >
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

/** A card that's only to look at. `built`: how much of a worked example is written in so far (left out: all of it). */
export function ShowCard({ card, bench, free, built }: { card: Card; bench: Bench; free?: SubstanceId; built?: number }) {
  if (!card || card.show === "given") return null;
  if (card.show === "chain")
    return (
      <CardFrame title={`Example: ${card.title?.[0].toLowerCase()}${card.title?.slice(1)}`} testId="worked-card" tall>
        <ChainView rows={card.rows} filled={built === undefined ? null : builtTo(card.rows, built)} />
      </CardFrame>
    );
  if (card.show === "kinds")
    return (
      <CardFrame title="Which particle does it have?" testId="worked-card" tall>
        <KindsView />
        <p className="mt-2 text-xs text-slate-700">The orange outline is one particle. The seven paired elements: H₂, N₂, O₂, F₂, Cl₂, Br₂, I₂.</p>
      </CardFrame>
    );
  if (card.show === "molar")
    return (
      <CardFrame title={`The molar mass of ${card.of.name}`} testId="worked-card">
        <MolarWorked of={card.of} />
      </CardFrame>
    );
  const boat = bench.boat ?? (free ? { of: free, grams: 0 } : null);
  if (!boat) return null;
  const s = SUBSTANCES[boat.of];
  return (
    <CardFrame title={`Your sample of ${s.name}`} testId="live-card">
      <PathView of={s} grams={boat.grams.toFixed(2)} moles={three(molesOf(s, boat.grams))} count={sci(particlesOf(s, boat.grams))} how={free !== undefined || bench.done.includes("molar-water")} />
    </CardFrame>
  );
}

/** A sample to weigh out. */
export function WeighCard({ weigh, card, final, help, done }: { weigh: Weigh; card: Card; final: boolean; help: string | null; done: boolean }) {
  const s = SUBSTANCES[weigh.of];
  return (
    <CardFrame title={done ? "You weighed this" : "Weigh this out"} testId="weigh-card">
      <p className="py-2 text-center">
        <span className="block text-2xl font-semibold text-slate-900">{weigh.amount}</span>
        <span className="block text-sm text-slate-700">
          of {s.name}, {formulaOf(s)}
        </span>
        {!weigh.hideGrams && weigh.amount !== `${three(weigh.grams)} g` && <span className="mt-1 block text-base font-semibold text-brand-700">That’s {three(weigh.grams)} g</span>}
      </p>
      {card?.show === "molar" && card.how === "data" && <AtomicMasses of={card.of} />}
      {card?.show === "given" && <Given lines={card.lines} />}
      {help ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert" data-testid="weigh-help">
          <span className="font-semibold">Not yet.</span> {help}
        </p>
      ) : (
        <p className={`mt-1.5 text-sm ${done ? "font-semibold text-[#007a37]" : "text-slate-700"}`}>{done ? "✓ Weighed" : final ? "Within 0.1 g is close enough. You get one check." : "Within 0.1 g is close enough. Then press Check my sample."}</p>
      )}
    </CardFrame>
  );
}

const Given = ({ lines }: { lines: readonly string[] }) => (
  <ul className="mt-2 space-y-0.5 rounded-lg bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 tabular-nums ring-1 ring-slate-200">
    {lines.map((l) => (
      <li key={l}>{l}</li>
    ))}
  </ul>
);

/** What's been filled in so far, row by row, for the conversion drawn over the boxes. */
function filledOf(card: Card, fields: readonly Field[], given: Record<string, string>, answers: Record<string, Answer>): Filled | null {
  if (card?.show !== "chain" || card.how !== "fill") return null;
  const right = (id: string) => (answers[id]?.right ? answers[id].given : "");
  const written = (id: string) => {
    const f = fields.find((x) => x.id === id);
    const g = right(id);
    return f && g ? shown(f, g).replace(` ${"unit" in f ? f.unit : ""}`, "") : "";
  };
  let at = 0;
  return card.rows.map((c, r) => ({
    factors: c.factors.map(() => {
      at += 1;
      return ((right(`f${at}`) || given[`f${at}`]) as Factor) || null;
    }),
    result: written(`a${r + 1}`),
  }));
}

/** Something to work out: factors to choose, boxes to type in. `review`: a challenge that's been checked, with its answers explained. */
export function AnswerCard({
  step,
  bench,
  problem,
  onCheck,
  review,
  onNext,
  onShow,
}: {
  step: LabStep;
  bench: Bench;
  /** Why the card couldn't be checked (a blank box). */
  problem: string | null;
  onCheck: (given: Record<string, string>) => void;
  review: boolean;
  onNext: () => void;
  /** Practice: show how this one works (null: it can't be shown). */
  onShow: (() => void) | null;
}) {
  const showing = bench.shown?.includes(step.id) ?? false;
  const fields = step.fields!(bench);
  const card = step.card?.(bench) ?? null;
  const answers = bench.answers[step.id] ?? {};
  const [given, setGiven] = useState<Record<string, string>>({});
  const [example, setExample] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  // A new card takes the keyboard, as the other labs' reading box does.
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (review) next.current?.focus({ preventScroll: true });
  }, [review]);
  const set = (id: string, v: string) => setGiven((g) => ({ ...g, [id]: v }));
  const done = (id: string) => (answers[id]?.right ? answers[id].given : "");
  const score = fields.filter((f) => answers[f.id]?.right).length;
  const filled = filledOf(card, fields, given, answers);
  return (
    <CardFrame title={step.ask ?? step.task} testId="answer-card" tall>
      {step.worked && (
        <>
          <button type="button" onClick={() => setExample((e) => !e)} aria-expanded={example} className="mt-1 min-h-6 text-sm font-medium text-brand-700 underline" data-testid="example-toggle">
            {example ? "Hide the example" : "See the example again"}
          </button>
          {example && step.worked.show === "chain" && <ChainView rows={step.worked.rows} filled={null} />}
          {example && step.worked.show === "kinds" && <KindsView />}
        </>
      )}
      {card?.show === "given" && <Given lines={card.lines} />}
      {card?.show === "molar" && card.how === "data" && <AtomicMasses of={card.of} />}
      {showing && <p className="mt-2 text-sm font-semibold text-slate-900" role="status">Here’s how this one works. Follow it, then fill it in below.</p>}
      {showing && !card && (
        <ul className="mt-1.5 space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800 ring-1 ring-slate-200">
          {fields.map((f) => (
            <li key={f.id}>{f.help("")}</li>
          ))}
        </ul>
      )}
      {showing && card?.show === "molar" && <MolarWorked of={card.of} />}
      {showing && card?.show === "chain" && <ChainView rows={card.rows} filled={null} />}
      {!showing && card?.show === "molar" && card.how === "fill" && <MolarView of={card.of} totals={card.of.parts.map(([e]) => done(`part-${e}`))} sum={done("molar")} />}
      {!showing && card?.show === "chain" && filled && <ChainView rows={card.rows} filled={filled} />}
      <form
        ref={form}
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (review) onNext();
          else onCheck(given);
        }}
      >
        {fields.map((f, i) => {
          const before = fields.slice(0, i).find((x) => x.kind === "factor");
          return (
            <FieldRow
              key={f.id}
              id={`${step.id}-${f.id}`}
              field={f}
              value={given[f.id] ?? ""}
              answer={answers[f.id]}
              onChange={(v) => set(f.id, v)}
              review={review}
              folds={fields.filter((x) => x.kind === "factor").length > 1}
              waits={f.kind === "factor" && before !== undefined && !given[before.id] && !answers[before.id]}
            />
          );
        })}
        {problem && !review && (
          <p className="text-sm font-medium text-red-700" role="alert" data-testid="card-problem">
            {problem}
          </p>
        )}
        {!review && fields.some((f) => f.kind === "sci" || (f.kind === "number" && f.id !== "molar" && !f.id.startsWith("part-"))) && <p className="text-xs text-slate-700">Round to three significant figures.</p>}
        <div className="flex items-center justify-end gap-3">
          {onShow && !showing && !review && (
            <button type="button" onClick={onShow} className="mr-auto min-h-9 text-sm font-medium text-brand-700 underline" data-testid="show-me">
              Show me how
            </button>
          )}
          {review && (
            <p className="mr-auto text-sm font-semibold text-slate-900" role="status">
              {score} of {fields.length} right
            </p>
          )}
          <button ref={next} type="submit" className={primaryButtonClass} data-testid={review ? "card-next" : "card-check"}>
            {review ? "Next" : "Check"}
          </button>
        </div>
      </form>
    </CardFrame>
  );
}

/** A challenge sample that's been checked: right, or what it should have been. */
export function WeighReview({ weigh, help, onNext }: { weigh: Weigh; help: string | null; onNext: () => void }) {
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus({ preventScroll: true }), []);
  return (
    <CardFrame title={`${weigh.amount} of ${SUBSTANCES[weigh.of].name}`} testId="weigh-review">
      <p className={`mt-2 rounded-lg px-3 py-2 text-sm ${help ? "bg-amber-50 text-amber-900" : "bg-green-50 text-[#006b30]"}`} role="status">
        <span className="font-semibold">{help ? "Not quite." : "✓ Right."}</span> {help ?? weigh.how}
      </p>
      <div className="mt-3 flex justify-end">
        <button ref={next} type="button" onClick={onNext} className={primaryButtonClass} data-testid="card-next">
          Next
        </button>
      </div>
    </CardFrame>
  );
}

const inputClass = (right: boolean, wrong: boolean) =>
  `rounded-md border bg-white px-2 py-1.5 text-center text-base font-semibold outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 ${right ? "border-[#007a37] bg-green-50 text-[#006b30]" : wrong ? "border-amber-500" : "border-slate-400"}`;
const choiceClass = (on: boolean, right: boolean) =>
  `rounded-lg text-sm ring-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${on ? (right ? "bg-green-50 text-[#006b30] ring-2 ring-[#007a37]" : "ring-2 ring-brand-600") : "bg-white text-slate-800 ring-slate-300 enabled:hover:bg-slate-50 disabled:text-slate-500"}`;

function FieldRow({
  id,
  field,
  value,
  answer,
  onChange,
  review,
  folds,
  waits,
}: {
  id: string;
  field: Field;
  value: string;
  answer: Answer | undefined;
  onChange: (v: string) => void;
  review: boolean;
  /** Two steps on one card: a factor's tiles fold away once one is chosen, so the card fits. */
  folds: boolean;
  /** Step 1's factor comes first. */
  waits: boolean;
}) {
  const [reopened, setReopened] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const right = answer?.right ?? false;
  const locked = right || review;
  const pick = field.kind === "choice" || field.kind === "factor";
  // A different choice since it was checked: the note is about the old one, so it goes.
  const note = answer && !right && (review || !(pick || answer.later) || answer.given === value) ? answer.help : null;
  const now = locked && answer ? answer.given : value;
  const describedBy = note ? `${id}-note` : undefined;
  const label = (
    <>
      {field.label} {right && <Tick />}
    </>
  );
  const folded = folds && value !== "" && !reopened && !note;
  const choose = (f: string) => {
    onChange(f);
    setReopened(false);
    // The tile that was pressed is about to go: the keyboard stays on this row.
    if (folds) window.setTimeout(() => change.current?.focus({ preventScroll: true }));
  };
  const common = { readOnly: locked, autoComplete: "off", autoCapitalize: "off", spellCheck: false, "aria-invalid": note !== null, "aria-describedby": describedBy };
  const [c = "", e = ""] = now.split("e");
  return (
    <div data-testid={`field-${field.id}`}>
      {field.kind === "choice" && (
        <fieldset disabled={locked} aria-describedby={describedBy}>
          <legend className="text-sm font-medium text-slate-800">{label}</legend>
          <div className={`mt-1 flex gap-1.5 ${field.choices.some((x) => x.length > 24) ? "flex-col" : "flex-wrap"}`}>
            {field.choices.map((x) => (
              <button key={x} type="button" aria-pressed={now === x} onClick={() => onChange(x)} className={`min-h-9 px-3 py-1 text-left font-medium ${choiceClass(now === x, right)} ${now === x && !right ? "bg-brand-600 text-white" : ""}`} data-testid={`choice-${field.id}`}>
                {x}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {field.kind === "factor" && (
        <fieldset disabled={locked} aria-describedby={describedBy}>
          <legend className="text-sm font-medium text-slate-800">
            {label}
            {!locked && folded && (
              <button ref={change} type="button" onClick={() => setReopened(true)} aria-label={`Change ${field.label}`} className="ml-2 min-h-6 text-brand-700 underline" data-testid={`change-${field.id}`}>
                Change
              </button>
            )}
          </legend>
          {!locked && waits && <p className="text-sm text-slate-600">Choose step 1’s factor first.</p>}
          {!locked && !folded && !waits && (
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              {FACTORS.map((f) => (
                <button key={f} type="button" aria-pressed={now === f} aria-label={factorText(f, field.of).replace(" / ", " over ")} onClick={() => choose(f)} className={`flex min-h-12 items-center justify-center px-1 py-1 text-[13px] ${choiceClass(now === f, false)} ${now === f ? "bg-brand-50" : ""}`} data-testid={`factor-${field.id}-${f.replace("/", "-per-")}`}>
                  <Fraction f={f} of={field.of} />
                </button>
              ))}
            </div>
          )}
        </fieldset>
      )}
      {field.kind === "number" && (
        <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-800" htmlFor={id}>
          <span>{label}</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <input id={id} value={now} onChange={(x) => onChange(x.target.value)} inputMode="decimal" maxLength={12} {...common} className={`w-24 ${inputClass(right, note !== null)}`} data-testid={`input-${field.id}`} />
            <span className="w-10 text-slate-700">{field.unit}</span>
          </span>
        </label>
      )}
      {field.kind === "sci" && (
        <div role="group" aria-label={field.label} className="text-sm font-medium text-slate-800">
          <p>{label}</p>
          <p className="mt-1 flex items-center gap-1.5 whitespace-nowrap">
            <input id={id} value={c} onChange={(x) => onChange(`${x.target.value.replace(/e/gi, "")}e${e}`)} inputMode="decimal" maxLength={8} aria-label="First number" {...common} className={`w-20 ${inputClass(right, note !== null)}`} data-testid={`input-${field.id}`} />
            <span className="text-base font-semibold">× 10</span>
            <input value={e} onChange={(x) => onChange(`${c}e${x.target.value.replace(/e/gi, "")}`)} inputMode="numeric" maxLength={4} aria-label="Exponent" {...common} className={`-mt-4 w-14 ${inputClass(right, note !== null)} py-1 text-sm`} data-testid={`exponent-${field.id}`} />
            <span className="text-slate-700">{field.unit}</span>
          </p>
        </div>
      )}
      {note && (
        <p id={describedBy} className={`mt-1.5 rounded-lg px-3 py-2 text-sm ${answer?.later ? "bg-slate-50 text-slate-800 ring-1 ring-slate-200" : "bg-amber-50 text-amber-900"}`} role="alert" data-testid={`help-${field.id}`}>
          {!answer?.later && <span className="font-semibold">Not quite. </span>}
          {note}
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

