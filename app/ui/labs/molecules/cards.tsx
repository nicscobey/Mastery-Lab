"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { ELEMENTS, bondType, deltaEN, domainsOf, isPolar, moleculeOf, shapeOf, shapeOfMolecule, strongestForce } from "@/lib/labs/molecules/chem";
import type { Answer } from "@/lib/labs/molecules/model";
import type { Stage } from "@/lib/labs/molecules/stage";
import { forceReason, polarityReason, type Card, type Field, type LabStep } from "@/lib/labs/molecules/steps";
import { BondData, Chain, EnList, Lewis, Temps, WorkedDelta } from "./figures";

// The card beside the viewer: a Lewis structure to read, ΔEN worked out, the
// numbers for the arrows, or something to record. One card at a time, always
// in the same place. A wrong answer says, under its own box, what went wrong.

export function CardFrame({ title, children, testId, tall = false }: { title: string; children: React.ReactNode; testId: string; /** Needs the whole height: the controls under the viewer are hidden. */ tall?: boolean }) {
  return (
    <section
      aria-label={title}
      className={`pointer-events-auto absolute top-16 right-12 z-30 ${tall ? "max-h-[calc(100%-5rem)] max-sm:max-h-[56%]" : "max-h-[calc(100%-13rem)] max-sm:max-h-[38%] xl:max-h-[calc(100%-6rem)]"} w-[21.5rem] overflow-y-auto rounded-xl bg-white/95 p-4 shadow-xl ring-1 ring-slate-200 max-sm:inset-x-3 max-sm:top-30 max-sm:right-3 max-sm:w-auto max-sm:p-3`}
      data-lab-overlay
      data-lab-panel
      data-testid={testId}
    >
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

/** The card's picture. */
export function Figure({ card }: { card: Card }) {
  if (!card) return null;
  switch (card.show) {
    case "lewis":
      return (
        <div className="mt-2 max-sm:mx-auto max-sm:max-w-56">
          <Lewis m={moleculeOf(card.of)} />
          <p className="mt-1 text-center text-xs text-slate-600">A line is a shared pair. Two dots are a lone pair.</p>
        </div>
      );
    case "worked":
      return <WorkedDelta bond={card.bond} />;
    case "bond":
      return <BondData bond={card.bond} />;
    case "en": {
      const m = moleculeOf(card.of);
      return <EnList els={[m.center, ...m.bonds.map((b) => b.to)]} />;
    }
    case "temps":
      return <Temps />;
    case "chain":
      return <Chain m={moleculeOf(card.of)} />;
    case "forces":
      return (
        <ol className="mt-2 space-y-1 text-sm text-slate-800" data-testid="force-rules">
          {[
            ["Every molecule", "London dispersion"],
            ["Polar?", "dipole–dipole too"],
            ["H bonded to F, O or N?", "hydrogen bonding too"],
          ].map(([a, b], i) => (
            <li key={a} className="flex justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1 ring-1 ring-slate-200">
              <span>
                {i + 1}. {a}
              </span>
              <span className="font-semibold">{b}</span>
            </li>
          ))}
          <li className="px-1 text-xs text-slate-600">The strongest is the last one that fits.</li>
        </ol>
      );
  }
}

/** Something to build or draw, that's then checked. */
export function CheckCard({ step, help, done }: { step: LabStep; help: string | null; done: boolean }) {
  const check = step.check!;
  const title = check.what === "arrows" ? "Bond dipoles" : check.of ? `Build ${moleculeOf(check.of).formula}` : "Build this";
  return (
    <CardFrame title={title} testId="check-card">
      {check.what === "domains" && !check.of && (
        <p className="py-2 text-center" data-testid="build-name">
          <span className="block text-2xl font-semibold text-slate-900">{shapeOf(check.domains)!.shape}</span>
          <span className="block text-sm text-slate-600">{check.domains.atoms + check.domains.pairs} electron domains in all</span>
        </p>
      )}
      <Figure card={step.card ?? null} />
      {help ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert" data-testid="check-help">
          <span className="font-semibold">Not yet.</span> {help}
        </p>
      ) : (
        <p className={`mt-2 text-sm ${done ? "font-semibold text-[#007a37]" : "text-slate-600"}`}>{done ? "✓ Right" : check.what === "arrows" ? "An arrow points toward the δ− atom. A nonpolar bond (ΔEN 0.4 or less) gets none." : "Check it when it matches."}</p>
      )}
    </CardFrame>
  );
}

/** While Salty explains it. */
export function ShownCard({ title, card }: { title: string; card: Card }) {
  return (
    <CardFrame title={title} testId="shown-card" tall={card?.show === "worked"}>
      <Figure card={card} />
    </CardFrame>
  );
}

/** Something to record: choices, or numbers to type. `review`: a mystery that's been checked, with its answers explained. */
export function AnswerCard({
  step,
  answers,
  problem,
  onCheck,
  onHow,
  review,
  onNext,
}: {
  step: LabStep;
  answers: Record<string, Answer>;
  /** Why the card couldn't be checked (a blank box). */
  problem: string | null;
  onCheck: (given: Record<string, string>) => void;
  /** Practice: "Show me how". */
  onHow: (() => void) | null;
  review: boolean;
  onNext: () => void;
}) {
  const fields = step.fields!;
  const [given, setGiven] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  // A new card takes the keyboard, as the other labs' reading box does.
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (review) next.current?.focus({ preventScroll: true });
  }, [review]);
  // A wrong answer's note can be below the fold of a long card.
  const missed = fields.map((f) => `${answers[f.id]?.misses ?? 0}`).join();
  useEffect(() => {
    if (!review) form.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "nearest" });
  }, [missed, review]);
  const score = fields.filter((f) => answers[f.id]?.right).length;
  return (
    <CardFrame title={step.ask ?? step.task} testId="answer-card" tall>
      <Figure card={step.card ?? null} />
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
          <FieldRow key={f.id} id={`${step.id}-${f.id}`} field={f} value={given[f.id] ?? ""} answer={answers[f.id]} onChange={(v) => setGiven((g) => ({ ...g, [f.id]: v }))} review={review} />
        ))}
        {problem && !review && (
          <p className="text-sm font-medium text-red-700" role="alert" data-testid="card-problem">
            {problem}
          </p>
        )}
        <div className="flex items-center justify-end gap-3">
          {onHow && !fields.every((f) => answers[f.id]?.shown || answers[f.id]?.right) && (
            <button type="button" onClick={onHow} className="mr-auto min-h-9 px-1 text-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900" data-testid="card-how">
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

function FieldRow({ id, field, value, answer, onChange, review }: { id: string; field: Field; value: string; answer: Answer | undefined; onChange: (v: string) => void; review: boolean }) {
  const right = answer?.right ?? false;
  const locked = right || review;
  // A choice changed since it was checked: the note is about the old answer, so it goes.
  const note = answer && !right && (review || answer.shown || value.trim() === "" || answer.given === value || field.kind !== "choice") ? answer.help : null;
  const shown = locked && answer ? answer.given : value;
  return (
    <div data-testid={`field-${field.id}`}>
      {field.kind === "choice" ? (
        <fieldset disabled={locked} aria-describedby={note ? `${id}-note` : undefined}>
          <legend className="text-sm font-medium text-slate-800">
            {field.label} {right && <Tick />}
          </legend>
          <div className={`mt-1 flex gap-1.5 ${field.choices.some((c) => c.length > 20) ? "flex-col" : "flex-wrap"}`}>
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
                  data-testid={`choice-${field.id}`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-800" htmlFor={id}>
          <span>
            {field.label} {right && <Tick />}
          </span>
          <input
            id={id}
            value={shown}
            readOnly={locked}
            onChange={(e) => onChange(e.target.value)}
            inputMode={field.kind === "number" ? "numeric" : "decimal"}
            autoComplete="off"
            maxLength={6}
            aria-invalid={note !== null && !answer?.shown}
            aria-describedby={note ? `${id}-note` : undefined}
            className={`w-20 rounded-md border bg-white px-2 py-1.5 text-center text-base font-semibold outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 ${right ? "border-[#007a37] bg-green-50 text-[#006b30]" : note && !answer?.shown ? "border-amber-500" : "border-slate-400"}`}
            data-testid={`input-${field.id}`}
          />
        </label>
      )}
      {note && (
        <p id={`${id}-note`} className={`mt-1.5 rounded-lg px-3 py-2 text-sm ${answer?.shown ? "bg-sky-50 text-sky-950 ring-1 ring-sky-200" : "bg-amber-50 text-amber-900"}`} role="alert" data-testid={`help-${field.id}`}>
          <span className="font-semibold">{answer?.shown ? "Here's how." : "Not quite."}</span> {note}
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

/** Free play: what's in the viewer, in words. */
export function FreeCard({ stage }: { stage: Stage }) {
  const facts = ((): { title: string; lines: string[] } => {
    if (stage.kind === "shape") {
      const { atoms, pairs } = stage.domains;
      const s = shapeOf(stage.domains);
      return { title: "This shape", lines: [`${atoms + pairs} electron domain${atoms + pairs === 1 ? "" : "s"}: ${atoms} atom${atoms === 1 ? "" : "s"} and ${pairs} lone pair${pairs === 1 ? "" : "s"}.`, s ? `The shape is ${s.shape}, and the bond angle is ${s.angle}.` : "Join two atoms to make a shape."] };
    }
    if (stage.kind === "bond") {
      const d = deltaEN(stage.left, stage.right);
      const kind = bondType(stage.left, stage.right);
      return { title: `The ${stage.left}–${stage.right} bond`, lines: [`ΔEN is ${d.toFixed(2)}, so it's ${kind}.${d > 1.7 && kind !== "ionic" ? " It's above 1.7, but both atoms are nonmetals, so they share." : ""}`] };
    }
    const m = moleculeOf(stage.id);
    if (stage.kind === "pair") return { title: `Two ${m.formula} molecules`, lines: [`Strongest force: ${strongestForce(m)}.`, forceReason(m), ...(m.boils === undefined ? [] : ["You can warm this pair up."])] };
    const { shape, angle } = shapeOfMolecule(m);
    const { atoms, pairs } = domainsOf(m);
    return { title: `${m.formula}, ${m.name}`, lines: [atoms === 1 ? "Two atoms, so it's linear." : `${ELEMENTS[m.center].name[0].toUpperCase()}${ELEMENTS[m.center].name.slice(1)} has ${atoms + pairs} electron domains. The shape is ${shape}, ${angle}.`, isPolar(m) ? "Polar molecule." : "Nonpolar molecule.", ...(atoms === 1 ? [] : [polarityReason(m)])] };
  })();
  return (
    <CardFrame title={facts.title} testId="free-card">
      {(stage.kind === "molecule" || stage.kind === "pair") && <Figure card={{ show: "lewis", of: stage.id }} />}
      <div className="mt-2 space-y-1 text-sm text-slate-700" data-testid="free-facts">
        {facts.lines.map((l) => (
          <p key={l}>{l}</p>
        ))}
      </div>
    </CardFrame>
  );
}
