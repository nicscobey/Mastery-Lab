"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { toggled, type Answer, type Field } from "@/lib/labs/guided/engine";

// The card beside the viewer: a picture to read, then something to record.
// One card at a time, always in the same place. A wrong answer says, under
// its own box, what went wrong and how to get it right.

export function CardFrame({ title, children, testId, tall = false, low = false }: { title: string; children: React.ReactNode; testId: string; /** Needs the whole height: the controls under the viewer are hidden. */ tall?: boolean; /** Free play: the buttons under the viewer take more room. */ low?: boolean }) {
  return (
    <section
      aria-label={title}
      className={`pointer-events-auto absolute top-16 right-12 z-30 ${low ? "max-h-[calc(100%-18rem)] max-sm:max-h-[38%] xl:max-h-[calc(100%-6rem)]" : tall ? "max-h-[calc(100%-5rem)] max-sm:max-h-[56%]" : "max-h-[calc(100%-13rem)] max-sm:max-h-[38%] xl:max-h-[calc(100%-6rem)]"} w-[21.5rem] overflow-y-auto rounded-xl bg-white/95 p-4 shadow-xl ring-1 ring-slate-200 max-sm:inset-x-3 max-sm:top-30 max-sm:right-3 max-sm:w-auto max-sm:p-3`}
      data-lab-overlay
      data-lab-panel
      data-testid={testId}
    >
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

/** While Salty explains it. `busy`: the student is using the bench, so on a phone it stays out of the window's way (it's in the notebook too). */
export function ShownCard({ title, busy, children }: { title: string; busy: boolean; children: React.ReactNode }) {
  return (
    <div className={busy ? "max-sm:hidden" : undefined}>
      <CardFrame title={title} testId="shown-card" tall>
        {children}
      </CardFrame>
    </div>
  );
}

/** Something to record: choices, or numbers to type. `review`: a mystery that's been checked, with its answers explained. */
export function AnswerCard({
  step,
  figure,
  answers,
  problem,
  onCheck,
  onHow,
  review,
  onNext,
}: {
  step: { id: string; task: string; ask?: string; fields?: Field[] };
  /** The card's picture. */
  figure: React.ReactNode;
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
      {figure}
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
  const note = answer && !right && (review || answer.shown || value.trim() === "" || answer.given === value || field.kind === "number" || field.kind === "equation") ? answer.help : null;
  const shown = locked && answer ? answer.given : value;
  return (
    <div data-testid={`field-${field.id}`}>
      {field.kind === "equation" ? (
        <EquationBoxes id={id} field={field} value={shown} locked={locked} right={right} wrong={note !== null && !answer?.shown} noteId={note ? `${id}-note` : undefined} onChange={onChange} />
      ) : field.kind !== "number" ? (
        <fieldset disabled={locked} aria-describedby={note ? `${id}-note` : undefined}>
          <legend className="text-sm font-medium text-slate-800">
            {field.label} {right && <Tick />}
          </legend>
          <div className={`mt-1 flex gap-1.5 ${field.choices.some((c) => c.length > 20) ? "flex-col" : "flex-wrap"}`}>
            {field.choices.map((c) => {
              const on = field.kind === "many" ? shown.split("|").includes(c) : shown === c;
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(field.kind === "many" ? toggled(field.choices, shown, c) : c)}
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
            inputMode={field.near ? "decimal" : "numeric"}
            autoComplete="off"
            maxLength={field.near ? 12 : 3}
            aria-invalid={note !== null && !answer?.shown}
            aria-describedby={note ? `${id}-note` : undefined}
            className={`${field.kind === "number" && field.near ? "w-24" : "w-20"} rounded-md border bg-white px-2 py-1.5 text-center text-base font-semibold outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 ${right ? "border-[#007a37] bg-green-50 text-[#006b30]" : note && !answer?.shown ? "border-amber-500" : "border-slate-400"}`}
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

/** An equation with a box in front of each formula. */
function EquationBoxes({ id, field, value, locked, right, wrong, noteId, onChange }: { id: string; field: Extract<Field, { kind: "equation" }>; value: string; locked: boolean; right: boolean; wrong: boolean; noteId?: string; onChange: (v: string) => void }) {
  const boxes = field.parts.map((_, i) => value.split(",")[i] ?? "");
  const side = (from: number, to: number) =>
    field.parts.slice(from, to).map((part, k) => {
      const i = from + k;
      return (
        <span key={i} className="inline-flex items-center gap-1 whitespace-nowrap">
          {k > 0 && <span className="px-0.5">+</span>}
          <input
            id={`${id}-${i}`}
            aria-label={`Coefficient of ${part}`}
            aria-invalid={wrong}
            aria-describedby={noteId}
            value={boxes[i]}
            readOnly={locked}
            onChange={(e) => onChange(boxes.map((b, j) => (j === i ? e.target.value : b)).join(","))}
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            className={`h-10 w-10 rounded-md border bg-white text-center text-base font-semibold outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 max-sm:h-11 ${right ? "border-[#007a37] bg-green-50 text-[#006b30]" : wrong ? "border-amber-500" : "border-slate-400"}`}
            data-testid={`box-${field.id}-${i}`}
          />
          {part}
        </span>
      );
    });
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-800">
        {field.label} {right && <Tick />}
      </legend>
      <div className="mt-1.5 space-y-2 text-base font-semibold text-slate-900">
        <div className="flex flex-wrap items-center gap-1">{side(0, field.arrow)}</div>
        <div className="flex flex-wrap items-center gap-1">
          <span className="pr-1">→</span>
          {side(field.arrow, field.parts.length)}
        </div>
      </div>
    </fieldset>
  );
}

const Tick = () => (
  <span className="text-xs font-semibold text-[#007a37]">
    <span aria-hidden>✓ </span>Right
  </span>
);
