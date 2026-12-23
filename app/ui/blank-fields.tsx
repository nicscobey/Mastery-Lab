"use client";

import { useRef, useState } from "react";
import { BlanksText } from "@/app/ui/blanks-text";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import {
  bankProblem,
  blankProblem,
  blanksPayload,
  blankText,
  blankWindow,
  capitalsMatter,
  checkBlanks,
  isNumberBlank,
  layoutOf,
  MAX_BLANK_ANSWERS,
  MAX_BLANK_OPTIONS,
  newBlank,
  RULE_LABEL,
  shownAnswer,
  TYPO_MIN_LENGTH,
  type BlankClose,
  type BlankRule,
  type BlankSpec,
} from "@/lib/blanks-answer";
import { NO_FORM } from "@/lib/choices-answer";
import { lookAlikes } from "@/lib/look-alike-words";

// The rows under a Fill in the blanks question (K3, design step 2, "Teacher:
// writing one"): one per blank in the text, in order. A typed blank has its
// right answer, "+ Also accept", the checking rule and "Capitals must match"
// (turned on by itself when the answer has a capital after its first letter,
// until the teacher changes it), and, unless spelling must be exact, the
// answers it never accepts (look-alikes such as sulfite for sulfate are
// suggested). One whose answers are all plain numbers says "Checked as a
// number" and has "How close" instead. A dropdown has 2 to 20 options, one marked right.
// "Try it" shows the question as a student sees it and runs the same check.
//
// The form gets one field, "blanks": what the database takes, in order.

const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋" };
const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻" };

const CLOSE_LABEL: Record<BlankClose, string> = { exact: "Exactly", percent: "Within a %", absolute: "Within ± an amount" };

/** The words STEMwise suggests a blank never accepts. */
const suggestedNever = (b: BlankSpec) => (b.rule === "typo" && !isNumberBlank(b) ? lookAlikes(b.answers) : []);
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function BlankFields({
  keys,
  specs,
  onSpec,
  promptHtml,
  promptText,
}: {
  /** The blanks' keys, in the order they are in the question. */
  keys: string[];
  specs: Record<string, BlankSpec>;
  onSpec: (key: string, spec: BlankSpec) => void;
  promptHtml: string;
  promptText: string;
}) {
  const list = keys.map((k) => specs[k] ?? newBlank());
  // Which blanks' "Capitals must match" the teacher has set by hand.
  const touchedCase = useRef(new Set<string>());
  const [mode, setMode] = useState<"sub" | "sup" | null>(null);

  return (
    <fieldset className="space-y-4" data-testid="blank-fields">
      <legend className="text-sm font-medium text-slate-700">Blanks</legend>
      <input type="hidden" name="blanks" value={JSON.stringify(blanksPayload(list))} />
      {keys.length === 0 ? (
        <p className="text-sm text-slate-600" data-testid="no-blanks">
          Put the cursor where the student fills something in, then choose <span className="font-medium">Make a blank</span> (or type two underscores).
        </p>
      ) : (
        <ol className="space-y-3">
          {keys.map((key, i) => {
            const b = list[i];
            const n = i + 1;
            const set = (patch: Partial<BlankSpec>) => {
              const next = { ...b, ...patch };
              // The suggestions follow the answers until the teacher changes the list.
              if (!patch.never && sameList(b.never, suggestedNever(b))) next.never = suggestedNever(next);
              onSpec(key, next);
            };
            const window = isNumberBlank(b) && b.close !== "exact" ? blankWindow(b) : null;
            const answerLength = [...blankText(b.answers[0])].length;
            const problem = blankProblem(b, n);
            return (
              <li key={key} className="rounded-lg border border-slate-200 p-3" data-testid={`blank-row-${n}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm font-semibold text-slate-900">Blank {n}</span>
                  <select
                    form={NO_FORM}
                    aria-label={`Blank ${n}: kind`}
                    value={b.kind}
                    onChange={(e) => set({ kind: e.target.value as BlankSpec["kind"] })}
                    className={`${inputClass} mt-0 w-auto`}
                    data-testid={`blank-kind-${n}`}
                  >
                    <option value="typed">Typed</option>
                    <option value="dropdown">Dropdown</option>
                    <option value="bank">Word bank</option>
                  </select>
                  {b.kind === "typed" && isNumberBlank(b) && (
                    <span className="text-xs font-medium text-slate-600" data-testid={`blank-number-${n}`}>
                      Checked as a number (4, 4.0 and 4. are all right)
                    </span>
                  )}
                </div>
                {b.kind === "bank" ? (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <label className="w-28 shrink-0 text-sm text-slate-700" htmlFor={`${key}-bank`}>
                        Right answer
                      </label>
                      <input
                        id={`${key}-bank`}
                        form={NO_FORM}
                        value={b.answers[0] ?? ""}
                        maxLength={200}
                        onChange={(e) => set({ answers: [e.target.value, ...b.answers.slice(1)] })}
                        className={`${inputClass} mt-0`}
                        data-testid={`blank-bank-${n}`}
                      />
                    </div>
                    <WordsField
                      id={`${key}-extra`}
                      label="Extra words"
                      help="Wrong words to add to the word bank. Put a comma and a space between them. Every word bank blank in the question shares one list."
                      words={b.extra}
                      onChange={(extra) => set({ extra })}
                      testId={`blank-extra-${n}`}
                    />
                  </div>
                ) : b.kind === "typed" ? (
                  <div className="mt-3 space-y-2">
                    {b.answers.map((a, j) => (
                      <div key={j} className="flex items-center gap-2">
                        <label className="w-28 shrink-0 text-sm text-slate-700" htmlFor={`${key}-a${j}`}>
                          {j === 0 ? "Right answer" : "Also accept"}
                        </label>
                        <input
                          id={`${key}-a${j}`}
                          form={NO_FORM}
                          value={a}
                          maxLength={200}
                          onChange={(e) => {
                            const answers = b.answers.map((x, k) => (k === j ? e.target.value : x));
                            const patch: Partial<BlankSpec> = { answers };
                            if (j === 0 && !touchedCase.current.has(key)) patch.matchCase = capitalsMatter(e.target.value);
                            set(patch);
                          }}
                          className={`${inputClass} mt-0`}
                          data-testid={`blank-answer-${n}-${j + 1}`}
                        />
                        {j > 0 && (
                          <button
                            type="button"
                            className="shrink-0 rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
                            aria-label={`Remove answer ${j + 1} of blank ${n}`}
                            onClick={() => set({ answers: b.answers.filter((_, k) => k !== j) })}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                    {b.answers.length < MAX_BLANK_ANSWERS && (
                      <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => set({ answers: [...b.answers, ""] })}>
                        + Also accept
                      </button>
                    )}
                    {!isNumberBlank(b) && (
                      <div className="flex flex-wrap items-center gap-4 pt-1">
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                          Checking
                          <select
                            form={NO_FORM}
                            value={b.rule}
                            onChange={(e) => set({ rule: e.target.value as BlankRule })}
                            className={`${inputClass} mt-0 w-auto`}
                            data-testid={`blank-rule-${n}`}
                          >
                            {(Object.keys(RULE_LABEL) as BlankRule[]).map((r) => (
                              <option key={r} value={r}>
                                {RULE_LABEL[r]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            form={NO_FORM}
                            checked={b.matchCase}
                            onChange={(e) => {
                              touchedCase.current.add(key);
                              set({ matchCase: e.target.checked });
                            }}
                            className="size-4 accent-brand-600"
                            data-testid={`blank-case-${n}`}
                          />
                          Capitals must match
                        </label>
                      </div>
                    )}
                    {!isNumberBlank(b) && b.rule === "typo" && answerLength > 0 && answerLength < TYPO_MIN_LENGTH && (
                      <p className="text-sm text-slate-600" data-testid={`blank-short-${n}`}>
                        Answers of 4 letters or fewer must be spelled exactly.
                      </p>
                    )}
                    {!isNumberBlank(b) && (b.rule !== "exact" || b.never.length > 0) && (
                      <WordsField
                        id={`${key}-never`}
                        label="Never accept"
                        help={
                          suggestedNever(b).length > 0 && sameList(b.never, suggestedNever(b))
                            ? "STEMwise suggested these: they look like the answer but mean something else. Put a comma and a space between words."
                            : "Put a comma and a space between words."
                        }
                        words={b.never}
                        onChange={(never) => set({ never })}
                        testId={`blank-never-${n}`}
                      />
                    )}
                    {isNumberBlank(b) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                          How close
                          <select
                            form={NO_FORM}
                            value={b.close}
                            onChange={(e) => {
                              const close = e.target.value as BlankClose;
                              set({ close, tolerance: close === "percent" && !b.tolerance ? "1" : b.tolerance });
                            }}
                            className={`${inputClass} mt-0 w-auto`}
                            data-testid={`blank-close-${n}`}
                          >
                            {(Object.keys(CLOSE_LABEL) as BlankClose[]).map((c) => (
                              <option key={c} value={c}>
                                {CLOSE_LABEL[c]}
                              </option>
                            ))}
                          </select>
                        </label>
                        {b.close !== "exact" && (
                          <label className="flex items-center gap-2 text-sm text-slate-700">
                            {b.close === "percent" ? "Percent" : "± amount"}
                            <input
                              form={NO_FORM}
                              value={b.tolerance}
                              maxLength={30}
                              onChange={(e) => set({ tolerance: e.target.value })}
                              className={`${inputClass} mt-0 w-24`}
                              data-testid={`blank-tolerance-${n}`}
                            />
                          </label>
                        )}
                        {window && (
                          <span className="text-sm text-slate-600" data-testid={`blank-window-${n}`}>
                            {window.charAt(0).toUpperCase() + window.slice(1)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <span>Type small numbers:</span>
                      {(["sub", "sup"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={mode === m}
                          onClick={() => setMode((x) => (x === m ? null : m))}
                          className={`rounded border px-1.5 py-0.5 ${mode === m ? "border-navy bg-navy text-white" : "border-slate-300"}`}
                        >
                          {m === "sub" ? "x₂" : "x²"}
                        </button>
                      ))}
                    </div>
                    {b.options.map((o, j) => (
                      <div key={j} className="flex items-center gap-2">
                        <input
                          type="radio"
                          form={NO_FORM}
                          name={`${key}-right`}
                          checked={b.correct === j}
                          onChange={() => set({ correct: j })}
                          aria-label={`Option ${j + 1} of blank ${n} is right`}
                          className="size-4 shrink-0"
                          data-testid={`blank-right-${n}-${j + 1}`}
                        />
                        <input
                          form={NO_FORM}
                          value={o}
                          maxLength={200}
                          aria-label={`Blank ${n}: option ${j + 1}`}
                          onKeyDown={(e) => {
                            const map = mode === "sub" ? SUB : mode === "sup" ? SUP : null;
                            const to = map?.[e.key];
                            if (!to || e.ctrlKey || e.metaKey || e.altKey) return;
                            e.preventDefault();
                            const el = e.currentTarget;
                            const start = el.selectionStart ?? el.value.length;
                            const end = el.selectionEnd ?? start;
                            const next = el.value.slice(0, start) + to + el.value.slice(end);
                            set({ options: b.options.map((x, k) => (k === j ? next : x)) });
                            requestAnimationFrame(() => el.setSelectionRange(start + to.length, start + to.length));
                          }}
                          onChange={(e) => set({ options: b.options.map((x, k) => (k === j ? e.target.value : x)) })}
                          className={`${inputClass} mt-0`}
                          data-testid={`blank-option-${n}-${j + 1}`}
                        />
                        <button
                          type="button"
                          disabled={b.options.length <= 2}
                          className="shrink-0 rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 disabled:invisible"
                          aria-label={`Remove option ${j + 1} of blank ${n}`}
                          onClick={() =>
                            set({
                              options: b.options.filter((_, k) => k !== j),
                              correct: b.correct === null || b.correct === j ? null : b.correct > j ? b.correct - 1 : b.correct,
                            })
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    {b.options.length < MAX_BLANK_OPTIONS && (
                      <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-800" onClick={() => set({ options: [...b.options, ""] })}>
                        + Add option
                      </button>
                    )}
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                      <input type="checkbox" form={NO_FORM} checked={b.shuffle} onChange={(e) => set({ shuffle: e.target.checked })} className="size-4 accent-brand-600" />
                      Shuffle the options for students
                    </label>
                  </div>
                )}
                {problem && (
                  <p className="mt-2 text-xs text-amber-800" data-testid={`blank-problem-${n}`}>
                    {problem}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {bankProblem(list) && list.every((b, i) => !blankProblem(b, i + 1)) && (
        <p className="text-sm text-amber-800" data-testid="bank-problem">
          {bankProblem(list)}
        </p>
      )}
      {keys.length > 0 && <TryIt specs={list} html={promptHtml} text={promptText} />}
    </fieldset>
  );
}

/** "sulfite, sulfide" as a list. A comma inside an answer (1,2-dichloroethane) has no space after it and stays. */
const splitWords = (text: string) =>
  text
    .split(/,(?:\s+|$)/)
    .map(blankText)
    .filter(Boolean);

/** A list of words, typed with commas between. */
function WordsField({
  id,
  label,
  help,
  words,
  onChange,
  testId,
}: {
  id: string;
  label: string;
  help: string;
  words: string[];
  onChange: (words: string[]) => void;
  testId: string;
}) {
  const [text, setText] = useState(words.join(", "));
  // What's typed, until the list changes some other way (a new suggestion).
  const shown = sameList(splitWords(text), words) ? text : words.join(", ");
  return (
    <div>
      <div className="flex items-center gap-2">
        <label className="w-28 shrink-0 text-sm text-slate-700" htmlFor={id}>
          {label}
        </label>
        <input
          id={id}
          form={NO_FORM}
          value={shown}
          onChange={(e) => {
            setText(e.target.value);
            onChange(splitWords(e.target.value));
          }}
          aria-describedby={`${id}-help`}
          className={`${inputClass} mt-0`}
          data-testid={testId}
        />
      </div>
      <p id={`${id}-help`} className="mt-1 text-sm text-slate-500">
        {help}
      </p>
    </div>
  );
}

/** The question as a student sees it, checked the way the database checks it. */
function TryIt({ specs, html, text }: { specs: BlankSpec[]; html: string; text: string }) {
  const [values, setValues] = useState<string[]>([]);
  const [checked, setChecked] = useState<ReturnType<typeof checkBlanks> | null>(null);
  const layout = layoutOf(specs);
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3" data-testid="blanks-try">
      <p className="text-sm font-medium text-slate-700">Try it</p>
      <div className="mt-2">
        <BlanksText
          html={html}
          text={text}
          layout={layout}
          values={values}
          onChange={(i, v) => {
            setChecked(null);
            setValues((all) => {
              const next = [...all];
              next[i] = v;
              return next;
            });
          }}
          results={checked?.results ?? null}
          shown={specs.map(shownAnswer)}
          testId="blanks-try-text"
        />
      </div>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" className={`${secondaryButtonClass} mt-0`} onClick={() => setChecked(checkBlanks(specs, values))} data-testid="blanks-try-check">
          Check
        </button>
        {checked && (
          <span className={`text-sm font-medium ${checked.isCorrect ? "text-accent-700" : "text-red-700"}`} data-testid="blanks-try-result">
            {checked.isCorrect ? "✓ Right" : `${checked.right} of ${checked.total} right`}
          </span>
        )}
      </div>
    </div>
  );
}
