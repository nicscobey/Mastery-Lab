"use client";

import { useEffect, useId, useRef, useState } from "react";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import {
  CANT_READ,
  canConvert,
  checkNumber,
  hintFor,
  readNumber,
  showNumber,
  sigFigs,
  windowText,
  type NumberAnswer,
  type NumberSpec,
  type ToleranceKind,
} from "@/lib/number-answer";

// The question editor's Number answer (docs/number-and-picture-questions-design.md,
// "Teacher: writing one"): the right answer, how close counts (with the
// real window it makes), other right answers, sig figs, units, and "Try
// it", which runs the same check students get. The key goes to the server
// as JSON in the hidden "number" field; until it's complete, the problem
// shows here and "number" is empty.

const KINDS: { value: ToleranceKind; label: string }[] = [
  { value: "percent", label: "Within a %" },
  { value: "absolute", label: "Within ± an amount" },
  { value: "exact", label: "Exactly" },
  { value: "range", label: "Between two numbers" },
];
const MAX_ANSWERS = 10;

type Row = { key: number; kind: ToleranceKind; written: string; tolerance: string; low: string; high: string };

/** The editor's rows for a saved key (or a new question's defaults: within 1%). */
function rowsFor(spec: NumberSpec | null): Row[] {
  if (!spec || spec.answers.length === 0) return [{ key: 0, kind: "percent", written: "", tolerance: "1", low: "", high: "" }];
  return spec.answers.map((a, key) =>
    a.kind === "range"
      ? { key, kind: "range", written: "", tolerance: "", low: a.low, high: a.high }
      : { key, kind: a.kind, written: showNumber(a.written), tolerance: a.kind === "exact" ? "" : a.tolerance, low: "", high: "" },
  );
}

/** A typed number with no unit, as the plain form (null: can't be read). */
function plainOf(text: string): string | null {
  const r = readNumber(text);
  return r && !r.unit ? r.plain : null;
}

/** One row as an accepted answer, or the problem with it. */
function answerOf(r: Row, n: number): { answer: NumberAnswer } | { problem: string } {
  const which = n === 0 ? "the right answer" : `other answer ${n}`;
  if (r.kind === "range") {
    const low = plainOf(r.low);
    const high = plainOf(r.high);
    if (!low || !high) return { problem: `Type both ends of ${which}'s range as numbers.` };
    const a: NumberAnswer = { kind: "range", low, high };
    return windowText(a) ? { answer: a } : { problem: `In ${which}'s range, put the smaller number first.` };
  }
  const written = plainOf(r.written);
  if (!written) return { problem: `Type ${which} as a number, like 0.25 or 6.02 × 10^23 (units go below).` };
  if (r.kind === "exact") return { answer: { kind: "exact", written } };
  const tolerance = plainOf(r.tolerance);
  if (!tolerance || tolerance.startsWith("-")) return { problem: `Type how close counts for ${which} as a number of 0 or more.` };
  if (r.kind === "percent" && Number(tolerance) > 100) return { problem: "A percent window can be at most 100%." };
  return { answer: { kind: r.kind, written, tolerance } };
}

export function NumberAnswerFields({
  initial,
  onChange,
}: {
  initial: NumberSpec | null;
  /** Editors that keep their own state (a video's questions) hear each change: the key, or null until it's complete. */
  onChange?: (spec: NumberSpec | null) => void;
}) {
  const id = useId();
  const nextKey = useRef(MAX_ANSWERS);
  const [rows, setRows] = useState<Row[]>(() => rowsFor(initial));
  const [sigOn, setSigOn] = useState(initial?.sig_figs != null);
  const [sig, setSig] = useState(initial?.sig_figs != null ? String(initial.sig_figs) : "");
  const [unitOn, setUnitOn] = useState(initial?.unit != null);
  const [unit, setUnit] = useState(initial?.unit ?? "");
  const [aliases, setAliases] = useState((initial?.unit_aliases ?? []).join(", "));
  const [convert, setConvert] = useState(initial?.convert_units ?? false);
  const [share, setShare] = useState(initial?.part_percent ? String(initial.part_percent) : "0");
  const [ownShare, setOwnShare] = useState(![0, 50].includes(initial?.part_percent ?? 0));
  const [tryText, setTryText] = useState("");

  const results = rows.map((r, i) => answerOf(r, i));
  const problems = results.flatMap((r) => ("problem" in r ? [r.problem] : []));
  const sigN = Number(sig);
  if (sigOn && !(Number.isInteger(sigN) && sigN >= 1 && sigN <= 15)) problems.push("Significant figures must be a whole number from 1 to 15.");
  if (unitOn && !unit.trim()) problems.push("Type the unit students should use, or choose “Not asked”.");
  if (unitOn && unit.trim().length > 30) problems.push("Keep the unit to 30 characters or fewer.");
  const aliasList = unitOn
    ? aliases
        .split(",")
        .map((a) => a.trim())
        .filter((a) => a && a !== unit.trim())
    : [];
  if (aliasList.length > 10 || aliasList.some((a) => a.length > 30)) problems.push("Up to 10 other spellings, each 30 characters or fewer.");

  const partial = sigOn || unitOn;
  const shareN = share.trim() ? Number(share) : NaN;
  if (partial && !(shareN >= 0 && shareN <= 100)) problems.push("What the right number earns must be 0 to 100%.");

  const spec: NumberSpec | null =
    problems.length === 0
      ? {
          answers: results.map((r) => (r as { answer: NumberAnswer }).answer),
          sig_figs: sigOn ? sigN : null,
          unit: unitOn ? unit.trim() : null,
          unit_aliases: [...new Set(aliasList)],
          convert_units: unitOn && convert && canConvert(unit),
          part_percent: partial ? shareN : 0,
        }
      : null;

  const specJson = spec ? JSON.stringify(spec) : "";
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!onChange || told.current === specJson) return;
    // The first report is the key it opened with: nothing changed yet.
    const first = told.current === null;
    told.current = specJson;
    if (!first) onChange(specJson ? (JSON.parse(specJson) as NumberSpec) : null);
  }, [specJson, onChange]);

  const set = (i: number, patch: Partial<Row>) => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const firstPlain = rows[0] && rows[0].kind !== "range" ? plainOf(rows[0].written) : null;

  const trying = tryText.trim() ? readNumber(tryText) : null;
  let tryResult: { ok: boolean; text: string } | null = null;
  if (tryText.trim()) {
    if (!trying) tryResult = { ok: false, text: CANT_READ };
    else if (!spec) tryResult = { ok: false, text: "Finish the answer above first." };
    else {
      const r = checkNumber(spec, trying.plain, unitOn ? trying.unit : null);
      tryResult = r.isCorrect ? { ok: true, text: "✓ Right" } : { ok: false, text: `✗ ${hintFor(r.offPart)}` };
    }
  }

  return (
    <fieldset className="space-y-4" data-testid="number-fields">
      <legend className="text-sm font-medium text-slate-700">Number answer</legend>
      <input type="hidden" name="number" value={specJson} />

      <ol className="space-y-3">
        {rows.map((r, i) => {
          const result = results[i];
          const plain = r.kind !== "range" ? plainOf(r.written) : null;
          const win = "answer" in result ? windowText(result.answer) : null;
          return (
            <li key={r.key} className="space-y-1 rounded-lg border border-slate-200 p-3" data-testid="number-answer-row">
              <div className="flex flex-wrap items-end gap-3">
                {r.kind !== "range" ? (
                  <label className="block min-w-40 flex-1">
                    <span className="block text-sm text-slate-700">{i === 0 ? "Right answer" : "Also accept"}</span>
                    <input
                      type="text"
                      autoComplete="off"
                      value={r.written}
                      onChange={(e) => set(i, { written: e.target.value })}
                      className={`${inputClass} mt-1`}
                      data-testid="number-right"
                    />
                  </label>
                ) : (
                  <div className="flex min-w-40 flex-1 items-end gap-2">
                    <label className="block flex-1">
                      <span className="block text-sm text-slate-700">{i === 0 ? "From" : "Also accept, from"}</span>
                      <input type="text" value={r.low} onChange={(e) => set(i, { low: e.target.value })} className={`${inputClass} mt-1`} data-testid="number-low" />
                    </label>
                    <label className="block flex-1">
                      <span className="block text-sm text-slate-700">to</span>
                      <input type="text" value={r.high} onChange={(e) => set(i, { high: e.target.value })} className={`${inputClass} mt-1`} data-testid="number-high" />
                    </label>
                  </div>
                )}
                <label className="block">
                  <span className="block text-sm text-slate-700">How close</span>
                  <select value={r.kind} onChange={(e) => set(i, { kind: e.target.value as ToleranceKind })} className={`${inputClass} mt-1`} data-testid="number-kind">
                    {KINDS.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </label>
                {(r.kind === "percent" || r.kind === "absolute") && (
                  <label className="block w-28">
                    <span className="block text-sm text-slate-700">{r.kind === "percent" ? "Percent" : "± amount"}</span>
                    <input
                      type="text"
                      value={r.tolerance}
                      onChange={(e) => set(i, { tolerance: e.target.value })}
                      className={`${inputClass} mt-1`}
                      data-testid="number-tolerance"
                    />
                  </label>
                )}
                {i > 0 && (
                  <button
                    type="button"
                    className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
                    onClick={() => setRows((all) => all.filter((_, j) => j !== i))}
                    aria-label={`Remove other answer ${i}`}
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-sm text-slate-600" data-testid="number-window">
                {r.kind !== "range" && r.written.trim()
                  ? plain
                    ? `✓ reads as ${showNumber(plain)} (${sigFigs(plain)} significant ${sigFigs(plain) === 1 ? "figure" : "figures"})${win ? ` · ${win}` : ""}`
                    : "Can't read that as a number. Try 0.25 or 6.02 × 10^23 (units go below)."
                  : win ?? "\u00a0"}
              </p>
            </li>
          );
        })}
      </ol>
      {rows.length < MAX_ANSWERS && (
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => setRows((all) => [...all, { key: nextKey.current++, kind: "percent", written: "", tolerance: "1", low: "", high: "" }])}
          data-testid="number-add-answer"
        >
          + Also accept another answer
        </button>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-sm text-slate-700">Significant figures</span>
          <select
            value={sigOn ? "on" : "off"}
            onChange={(e) => {
              const on = e.target.value === "on";
              setSigOn(on);
              if (on && !sig && firstPlain) setSig(String(sigFigs(firstPlain)));
            }}
            className={`${inputClass} mt-1`}
            data-testid="number-sig-on"
          >
            <option value="off">Don&rsquo;t check</option>
            <option value="on">Must have…</option>
          </select>
        </label>
        {sigOn && (
          <label className="block w-24">
            <span className="block text-sm text-slate-700">How many</span>
            <input type="number" min={1} max={15} value={sig} onChange={(e) => setSig(e.target.value)} className={`${inputClass} mt-1`} data-testid="number-sig" />
          </label>
        )}
      </div>
      {sigOn && <p className="text-sm text-slate-500">Zeros at the end of a whole number don&rsquo;t count: students write 1200. or 1.200 × 10^3 for 4.</p>}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-sm text-slate-700">Units</span>
          <select value={unitOn ? "on" : "off"} onChange={(e) => setUnitOn(e.target.value === "on")} className={`${inputClass} mt-1`} data-testid="number-unit-on">
            <option value="off">Not asked</option>
            <option value="on">Students type units</option>
          </select>
        </label>
        {unitOn && (
          <>
            <label className="block w-28">
              <span className="block text-sm text-slate-700">Unit</span>
              <input type="text" value={unit} onChange={(e) => setUnit(e.target.value)} className={`${inputClass} mt-1`} data-testid="number-unit" />
            </label>
            <label className="block min-w-48 flex-1">
              <span className="block text-sm text-slate-700">Also accept (commas between)</span>
              <input type="text" value={aliases} onChange={(e) => setAliases(e.target.value)} className={`${inputClass} mt-1`} data-testid="number-unit-aliases" />
            </label>
          </>
        )}
      </div>
      {unitOn && canConvert(unit) && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={convert} onChange={(e) => setConvert(e.target.checked)} className="size-4 accent-brand-600" data-testid="number-convert" />
          Accept the same amount in other units
        </label>
      )}
      {unitOn && (
        <p className="text-sm text-slate-500">
          Usual spellings count, like L, liter and liters. Capital letters matter (mL isn&rsquo;t ML), except in spelled-out words.
        </p>
      )}

      {partial && !onChange && (
        <div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="block text-sm text-slate-700">
                Right number, wrong {sigOn && unitOn ? "significant figures or units" : unitOn ? "units" : "significant figures"}: on tests, earns
              </span>
              <select
                value={ownShare ? "own" : share}
                onChange={(e) => {
                  setOwnShare(e.target.value === "own");
                  setShare(e.target.value === "own" ? "25" : e.target.value);
                }}
                className={`${inputClass} mt-1`}
                data-testid="number-share"
              >
                <option value="0">No points</option>
                <option value="50">Half the points</option>
                <option value="own">Another share…</option>
              </select>
            </label>
            {ownShare && (
              <label className="block w-28">
                <span className="block text-sm text-slate-700">Percent</span>
                <input type="text" value={share} onChange={(e) => setShare(e.target.value)} className={`${inputClass} mt-1`} data-testid="number-share-percent" />
              </label>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">Students are told which part to fix. In practice, it must all be right.</p>
        </div>
      )}

      <div className="rounded-lg bg-slate-50 p-3">
        <label htmlFor={`${id}-try`} className="block text-sm font-medium text-slate-700">
          Try it <span className="font-normal text-slate-500">(type an answer as a student would; nothing is saved)</span>
        </label>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <input
            id={`${id}-try`}
            type="text"
            autoComplete="off"
            value={tryText}
            onChange={(e) => setTryText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            className={`${inputClass} mt-0 w-56`}
            data-testid="number-try"
          />
          {tryResult && (
            <span className={`text-sm font-medium ${tryResult.ok ? "text-accent-700" : "text-red-700"}`} aria-live="polite" data-testid="number-try-result">
              {tryResult.text}
            </span>
          )}
        </div>
      </div>

      {problems.length > 0 && rows.some((r) => r.written.trim() || r.low.trim() || r.high.trim()) && (
        <p className="text-sm text-red-700" data-testid="number-problem">
          {problems[0]}
        </p>
      )}
    </fieldset>
  );
}
