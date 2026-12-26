"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { ELEMENTS, chargeMark, massNumber, type Counts } from "@/lib/labs/atomic-structure/atoms";
import type { Mixture } from "@/lib/labs/atomic-structure/mass";
import { tidy, type Answer } from "@/lib/labs/atomic-structure/model";
import type { Field, LabStep } from "@/lib/labs/atomic-structure/steps";
import { MassArrows, MassData, MassWorked } from "./average";
import { BigNotation, NotationArrows } from "./notation";

// The card beside the builder: the notation with its arrows, a notation to
// build, or something to record. One card at a time, always in the same
// place. A wrong answer says, under its own box, what went wrong.

export function CardFrame({ title, children, testId, tall = false }: { title: string; children: React.ReactNode; testId: string; /** A long card: the particle controls make room for it. */ tall?: boolean }) {
  return (
    <section
      aria-label={title}
      className={`pointer-events-auto absolute top-16 right-12 z-30 ${tall ? "max-h-[calc(100%-5rem)] max-sm:max-h-[58%]" : "max-h-[calc(100%-15rem)] max-sm:max-h-[38%] xl:max-h-[calc(100%-11rem)]"} w-[21.5rem] overflow-y-auto rounded-xl bg-white/95 p-4 shadow-xl ring-1 ring-slate-200 max-sm:inset-x-3 max-sm:top-30 max-sm:right-3 max-sm:w-auto max-sm:p-3`}
      data-lab-overlay
      data-lab-panel
      data-testid={testId}
    >
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

type Back = { of: string; how: string[] };
/** On a second one like it: how the first one worked, to follow again. */
function LookBack({ back }: { back: Back }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 text-sm">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={smallSecondaryButtonClass} data-testid="look-back">
        {open ? "Hide the last one" : "See how the last one worked"}
      </button>
      {open && (
        <div className="mt-2 space-y-1 rounded-lg bg-slate-100 px-3 py-2 text-slate-800" data-testid="last-one">
          <p className="font-semibold">{back.of}</p>
          {back.how.map((h) => (
            <p key={h}>{h}</p>
          ))}
        </div>
      )}
    </div>
  );
}

export function LiveCard({ counts, children }: { counts: Counts; children?: React.ReactNode }) {
  return (
    <CardFrame title="This atom's notation" testId="live-card">
      <div className="mt-2 max-sm:mx-auto max-sm:max-w-72">
        <NotationArrows counts={counts} />
      </div>
      {children}
    </CardFrame>
  );
}

export function TargetCard({ atom, named, help, shown, done, back, onShow }: { atom: Counts; /** Shown by name, not notation. */ named: boolean; help: string | null; /** The help was asked for. */ shown: boolean; done: boolean; back: Back | null; onShow: () => void }) {
  return (
    <CardFrame title={done ? "You built this" : "Build this"} testId="target-card">
      {named ? (
        <p className="py-2 text-center" data-testid="isotope-name">
          <span className="block text-2xl font-semibold text-slate-900">
            {ELEMENTS[atom.p].name}-{massNumber(atom)}
          </span>
          <span className="block text-sm text-slate-600">
            {ELEMENTS[atom.p].symbol}-{massNumber(atom)}, neutral
          </span>
        </p>
      ) : (
        <BigNotation atom={atom} />
      )}
      {help ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert" data-testid="build-help">
          <span className="font-semibold">{shown ? "Here’s how." : "Not yet."}</span> {help}
        </p>
      ) : (
        <p className={`mt-1 text-sm ${done ? "font-semibold text-[#007a37]" : "text-slate-600"}`}>{done ? "✓ Built" : "Press Check my atom when it matches."}</p>
      )}
      {back && !done && <LookBack back={back} />}
      {!back && !done && !shown && (
        <p className="mt-2 text-right">
          <button type="button" onClick={onShow} className={smallSecondaryButtonClass} data-testid="show-me">
            Show me how
          </button>
        </p>
      )}
    </CardFrame>
  );
}

/** An atomic mass worked out, while Salty explains it. */
export function WorkedCard({ of }: { of: Mixture }) {
  return (
    <CardFrame title={`${of.name[0].toUpperCase()}${of.name.slice(1)}'s atomic mass`} testId="worked-card" tall>
      <MassWorked of={of} />
    </CardFrame>
  );
}

/** Something to record: choices, or boxes to type in. `review`: a mystery that's been checked, with its answers explained. */
export function AnswerCard({
  step,
  answers,
  problem,
  onCheck,
  onShow,
  back,
  tall,
  review,
  onNext,
}: {
  step: LabStep;
  answers: Record<string, Answer>;
  /** Why the card couldn't be checked (a blank box). */
  problem: string | null;
  onCheck: (given: Record<string, string>) => void;
  /** Null on a mystery, which counts. */
  onShow: (() => void) | null;
  back: Back | null;
  /** No atom with this one, so the card has the room of its controls too. */
  tall: boolean;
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
  const set = (id: string, v: string) => setGiven((g) => ({ ...g, [id]: v }));
  const done = (id: string) => (answers[id]?.right ? answers[id].given : "");
  const score = fields.filter((f) => answers[f.id]?.right).length;
  return (
    <CardFrame title={step.ask ?? step.task} testId="answer-card" tall={tall}>
      {step.card?.show === "target" && <BigNotation atom={step.card.atom} />}
      {step.card?.show === "average" && step.card.how === "worked" && <MassWorked of={step.card.of} />}
      {step.card?.show === "average" && step.card.how === "data" && <MassData of={step.card.of} />}
      {step.card?.show === "average" && step.card.how === "fill" && <MassArrows of={step.card.of} decimals={false} relative={[done("relative-1"), done("relative-2")]} total={done("average")} />}
      {step.card?.show === "write" && <Draft given={given} symbol={fields.some((f) => f.kind === "symbol") ? null : ELEMENTS[step.load!.p].symbol} answers={answers} />}
      <form
        ref={form}
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (review) onNext();
          else onCheck(given);
        }}
      >
        {back && <LookBack back={back} />}
        {fields.map((f, i) => (
          <FieldRow lead={i === 0 || !!answers[f.id]?.given || fields.slice(0, i).every((x) => answers[x.id]?.right)} key={f.id} id={`${step.id}-${f.id}`} field={f} value={given[f.id] ?? ""} answer={answers[f.id]} onChange={(v) => set(f.id, v)} review={review} />
        ))}
        {fields.some((f) => f.kind === "symbol") && <ElementList />}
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
          {onShow && !fields.some((f) => answers[f.id]?.help) && (
            <button type="button" onClick={onShow} className={`mr-auto ${smallSecondaryButtonClass}`} data-testid="show-me">
              Show me how
            </button>
          )}
          <button ref={next} type="submit" className={primaryButtonClass} data-testid={review ? "card-next" : "card-check"}>
            {review ? "Next" : "Check"}
          </button>
        </div>
      </form>
    </CardFrame>
  );
}

/** The notation as the student is writing it: each box's answer in its place on the symbol. */
function Draft({ given, symbol, answers }: { given: Record<string, string>; symbol: string | null; answers: Record<string, Answer> }) {
  const at = (id: string) => (answers[id]?.right ? answers[id].given : (given[id] ?? "")).trim();
  const slot = (text: string, className = "") =>
    text ? <span className={className}>{text}</span> : <span className={`inline-block h-7 w-7 rounded border-2 border-dashed border-slate-400 ${className}`} />;
  const charge = tidy({ kind: "charge" } as Field, at("charge"));
  const mark = !charge ? "" : charge === "no_sign" ? at("charge") : charge === "0" ? " " : chargeMark(Number(charge.replace("−", "-")));
  return (
    <p className="mt-1 flex items-center justify-center gap-1 text-slate-900" aria-hidden data-testid="draft-notation">
      <span className="flex flex-col items-end gap-1 text-2xl leading-7 font-semibold tabular-nums">
        {slot(at("mass"))}
        {slot(at("atomic"))}
      </span>
      <span className="text-5xl leading-none font-semibold">{symbol ?? (at("symbol") || <span className="inline-block h-12 w-12 rounded border-2 border-dashed border-slate-400 align-middle" />)}</span>
      <span className="min-w-7 self-start text-2xl leading-7 font-semibold">{slot(mark)}</span>
    </p>
  );
}

function FieldRow({ lead, id, field, value, answer, onChange, review }: { /** The first one shown how: the rest follow on without saying so again. */ lead: boolean; id: string; field: Field; value: string; answer: Answer | undefined; onChange: (v: string) => void; review: boolean }) {
  const right = answer?.right ?? false;
  const locked = right || review;
  // Changed since it was checked: the note is about the old answer, so it goes.
  const note = answer && !right && (review || value.trim() === "" || answer.given === value || field.kind !== "choice") ? answer.help : null;
  const shown = locked && answer ? answer.given : value;
  // A sum is worked out as it's typed, so nobody needs a calculator beside the lab.
  const sum = field.kind === "decimal" && !locked && /\d\s*[-+−*×xX·/÷]/.test(value) ? tidy(field, value) : null;
  return (
    <div data-testid={`field-${field.id}`}>
      {field.kind === "choice" ? (
        <fieldset disabled={locked} aria-describedby={note ? `${id}-note` : undefined}>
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
                  data-testid={`choice-${field.id}`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <label className={`flex justify-between text-sm font-medium text-slate-800 ${field.kind === "decimal" ? "flex-col gap-1" : "items-center gap-3"}`} htmlFor={id}>
          <span>
            {field.label} {right && <Tick />}
          </span>
          <input
            id={id}
            value={shown}
            readOnly={locked}
            onChange={(e) => onChange(e.target.value)}
            inputMode={field.kind === "number" ? "numeric" : "text"}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={field.kind === "decimal" ? 60 : 4}
            placeholder={field.kind === "decimal" ? "A number, or a calculation" : undefined}
            aria-invalid={note !== null}
            aria-describedby={note ? `${id}-note` : undefined}
            className={`${field.kind === "decimal" ? "w-full placeholder:text-sm placeholder:font-normal placeholder:text-slate-500" : "w-20 text-center"} rounded-md border bg-white px-2 py-1.5 text-base font-semibold outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 ${right ? "border-[#007a37] bg-green-50 text-[#006b30]" : note ? "border-amber-500" : "border-slate-400"}`}
            data-testid={`input-${field.id}`}
          />
          {sum && sum !== "no_sign" && (
            <span className="text-sm font-semibold text-slate-900 tabular-nums" role="status" data-testid={`sum-${field.id}`}>
              = {sum}
            </span>
          )}
        </label>
      )}
      {note && (
        <p id={`${id}-note`} className="mt-1.5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert" data-testid={`help-${field.id}`}>
          {lead && <span className="font-semibold">{answer?.given ? "Not quite. " : "Here’s how. "}</span>}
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

/** The first 20 elements, by atomic number: a periodic table's worth for this lab. */
function ElementList() {
  return (
    <div className="rounded-lg bg-slate-50 p-2">
      <p className="text-xs font-medium text-slate-600">Elements 1 to 20, by atomic number</p>
      <ol className="mt-1 grid grid-cols-10 gap-0.5 text-center">
        {ELEMENTS.slice(1).map((e, i) => (
          <li key={e.symbol} className="rounded bg-white py-0.5 leading-tight ring-1 ring-slate-200" title={e.name}>
            <span className="block text-[10px] text-slate-600">{i + 1}</span>
            <span className="block text-sm font-semibold text-slate-900">{e.symbol}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
