import { g3, gasOf, SUB } from "@/lib/labs/investigation/chem";
import type { Jar, SubId } from "@/lib/labs/investigation/constants";

// Small pieces the notebook and the report share.

export function Panel({ title, aside, children, testId }: { title: string; aside?: React.ReactNode; children: React.ReactNode; testId?: string }) {
  return (
    <section className="panel overflow-hidden" data-testid={testId}>
      <header className="bar flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <h2 className="text-lg font-bold outline-none" tabIndex={-1}>
          {title}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
export const PanelBody = ({ children }: { children: React.ReactNode }) => <div className="space-y-4 px-4 py-4">{children}</div>;

const SAY = {
  wrong: { box: "border-red-700 bg-red-50 text-slate-900", mark: "M4 4l8 8M12 4l-8 8", ink: "text-red-700", name: "Look again" },
  right: { box: "border-accent-700 bg-green-50 text-slate-900", mark: "M3 8.5 6.5 12 13 4.5", ink: "text-accent-700", name: "Right" },
  note: { box: "border-amber-700 bg-amber-50 text-slate-900", mark: "M8 3v6M8 12.5v.2", ink: "text-amber-800", name: "Note" },
  how: { box: "border-sky-700 bg-sky-50 text-slate-900", mark: "M8 3v6M8 12.5v.2", ink: "text-sky-800", name: "Here’s how" },
} as const;
export function Mark({ kind, className = "" }: { kind: keyof typeof SAY; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`size-4 shrink-0 ${SAY[kind].ink} ${className}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={SAY[kind].name}>
      <path d={SAY[kind].mark} />
    </svg>
  );
}
/** Something said about what the student just did. `alert`: read out, and brought into view, when it appears. */
export function Say({ kind, alert = false, testId, children }: { kind: keyof typeof SAY; alert?: boolean; testId?: string; children: React.ReactNode }) {
  return (
    <div className={`flex gap-2.5 rounded-lg border px-3 py-2.5 text-base ${SAY[kind].box}`} role={alert ? "alert" : undefined} data-say={alert ? "" : undefined} data-testid={testId}>
      <Mark kind={kind} className="mt-1" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export const LinkButton = ({ onClick, testId, children }: { onClick: () => void; testId?: string; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="min-h-9 text-left text-base font-semibold text-brand-700 underline underline-offset-2 max-sm:min-h-11" data-testid={testId}>
    {children}
  </button>
);

/** Two or more choices in a row; one can be picked. */
export function Choices<T extends string>({ name, options, value, onPick, locked = false, testId }: { name: string; options: readonly { id: T; label: string }[]; value: T | null; onPick: (v: T) => void; locked?: boolean; testId?: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label
          key={o.id}
          className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border-[1.5px] bg-white px-3.5 py-1.5 text-base font-medium has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-navy ${value === o.id ? "border-navy ring-1 ring-navy ring-inset" : "border-box"} ${locked ? "cursor-default" : "hover:border-navy"}`}
        >
          <input type="radio" name={name} value={o.id} checked={value === o.id} disabled={locked} onChange={() => onPick(o.id)} className="accent-brand-600" data-testid={testId && `${testId}-${o.id}`} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export const SubName = ({ id, struck = false }: { id: SubId; struck?: boolean }) => (
  <span>
    <span className={`block text-base font-semibold text-slate-900 ${struck ? "line-through" : ""}`}>{SUB[id].formula}</span>
    <span className="block text-sm text-slate-600">{SUB[id].name}</span>
  </span>
);

/** The jar, with its label: a question mark, or what it turned out to be. */
export function JarPicture({ label }: { label: string }) {
  const short = label.length < 3;
  return (
    <svg viewBox="0 0 100 124" className="h-32 w-26 shrink-0 max-sm:h-24 max-sm:w-20" aria-hidden>
      <path d="M20 66c10-8 18-3 30-7s20-3 30 2v44a10 10 0 0 1-10 10H30a10 10 0 0 1-10-10z" fill="#f4f6f8" stroke="#aab4bf" strokeWidth="1.5" />
      <path d="M26 8h48v14H26zM28 22v6c0 6-12 8-12 20v58a12 12 0 0 0 12 12h44a12 12 0 0 0 12-12V48c0-12-12-14-12-20v-6" stroke="#003260" strokeWidth="2.2" fill="none" strokeLinejoin="round" />
      <rect x={short ? 26 : 18} y="64" width={short ? 48 : 64} height="32" rx="3" fill="#fff" stroke="#003260" strokeWidth="2" />
      <text x="50" y={short ? 88 : 84} textAnchor="middle" fontSize={short ? 24 : 11} fontWeight="700" fill="#003260">
        {label}
      </text>
    </svg>
  );
}

const AMOUNT = { a: "bg-amber-100 text-amber-950", b: "bg-green-100 text-green-950", c: "bg-sky-100 text-sky-950" } as const;
/** An amount in a worked calculation: the same color wherever the same amount comes back. */
export const Amount = ({ as, children }: { as: keyof typeof AMOUNT; children: React.ReactNode }) => <b className={`rounded px-1 whitespace-nowrap ${AMOUNT[as]}`}>{children}</b>;

const Down = () => (
  <svg viewBox="0 0 20 26" className="mx-auto h-6 w-5" aria-hidden>
    <path d="M10 2v20M4 16l6 7 6-7" stroke="var(--color-navy)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const stepClass = "rounded-lg border border-slate-300 bg-white px-3 py-2";

/** Grams of the powder to grams of CO₂, one step at a time. */
export function WorkedGrams({ sub, jar }: { sub: SubId; jar: Jar }) {
  const { formula, molarMass = 1 } = SUB[sub];
  const moles = (jar.powderG / molarMass).toPrecision(4);
  return (
    <div className="text-base" data-testid={`worked-${sub}`}>
      <div className={stepClass}>
        <strong>1. Grams of {formula} to moles.</strong> Divide by its molar mass.
        <br />
        <Amount as="a">{jar.powderG.toFixed(2)} g</Amount> ÷ {molarMass} g/mol = <Amount as="b">{moles} mol</Amount> {formula}
      </div>
      <Down />
      <div className={stepClass}>
        <strong>2. Moles of {formula} to moles of CO₂.</strong> In the equation, the coefficients of {formula} and CO₂ are both 1, so the moles are equal.
        <br />
        <Amount as="b">{moles} mol</Amount> {formula} = <Amount as="b">{moles} mol</Amount> CO₂
      </div>
      <Down />
      <div className={stepClass}>
        <strong>3. Moles of CO₂ to grams.</strong> Multiply by its molar mass.
        <br />
        <Amount as="b">{moles} mol</Amount> × 44.01 g/mol = <Amount as="c">{g3(gasOf(sub, jar.powderG))} g</Amount> CO₂
      </div>
    </div>
  );
}
