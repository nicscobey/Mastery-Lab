"use client";

import { secondaryButtonClass } from "@/app/ui/form-styles";
import { METALS } from "@/lib/labs/density/constants";
import type { Row } from "@/lib/labs/density/model";
import { ANSWER_IDS, CALCULATIONS, QUESTIONS, type AnswerValue } from "@/lib/labs/density/scoring";
import { AnswerBox, type AnswerCheck } from "../notebook/answer-box";
import { ChoiceQuestion } from "../notebook/choice-question";
import { DataTable } from "../notebook/data-table";

// Density's lab notebook (docs/labs/unified-lab-ux.md: "Right edge: Notebook
// tab; slides open: Data, Calculations, Questions"). Readings are recorded
// beside the balance and the cylinder; the Data tab shows them. On a phone
// it opens full width.

export type NotebookTab = "data" | "calculations" | "questions";
type RowId = "massG" | "initialML" | "finalML";
export const MAX_CHECKS = 3;
export const NO_CHECK: AnswerCheck = { tries: 0, right: false, locked: false, off: null, lastText: null };
const TABS: [NotebookTab, string][] = [
  ["data", "Data"],
  ["calculations", "Calculations"],
  ["questions", "Questions"],
];

export function DensityNotebook({
  tab,
  onTab,
  rows,
  answers,
  onAnswer,
  checks,
  onCheck,
  onClose,
}: {
  tab: NotebookTab;
  onTab: (t: NotebookTab) => void;
  rows: Row[];
  answers: Record<string, AnswerValue>;
  onAnswer: (id: string, v: AnswerValue) => void;
  checks: Record<string, AnswerCheck>;
  onCheck: () => void;
  onClose: () => void;
}) {
  const text = (id: string) => (typeof answers[id] === "string" ? (answers[id] as string) : "");
  const choice = (id: string) => (typeof answers[id] === "number" ? (answers[id] as number) : null);
  const calc = (c: (typeof CALCULATIONS)[number], placeholder: string) => (
    <AnswerBox key={c.id} id={c.id} label={c.label} hint={c.hint} placeholder={placeholder} value={text(c.id)} onChange={(t) => onAnswer(c.id, t)} check={checks[c.id] ?? NO_CHECK} maxChecks={MAX_CHECKS} />
  );
  return (
    <aside
      className="absolute top-16 right-3 bottom-3 z-40 flex w-[28rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl bg-white shadow-2xl max-sm:inset-x-0 max-sm:top-14 max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
      aria-label="Lab notebook"
      data-lab-panel
      data-testid="notebook"
    >
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 pt-3" role="tablist">
        {TABS.map(([t, name]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`rounded-t-lg px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:text-slate-900"}`}
            onClick={() => onTab(t)}
            data-testid={`notebook-tab-${t}`}
          >
            {name}
          </button>
        ))}
        <span className="flex-1" />
        <button type="button" className="px-2 py-1 text-sm text-slate-600 underline" onClick={onClose} data-testid="notebook-close">
          Close <span className="text-xs opacity-70">N</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === "data" && (
          <>
            <DataTable<RowId>
              corner="Sample"
              columns={["1", "2", "3"]}
              rows={[
                { id: "massG", label: "Mass (g)", computed: true },
                { id: "initialML", label: "Initial volume (mL)", computed: true },
                { id: "finalML", label: "Final volume (mL)", computed: true },
              ]}
              value={(c) => {
                const v = rows[c.column][c.row];
                return v === null ? null : c.row === "massG" ? v.toFixed(2) : v.toFixed(1);
              }}
              selected={null}
              onSelect={() => {}}
              cellLabel={(c) => `Sample ${c.column + 1} ${c.row === "massG" ? "mass" : c.row === "initialML" ? "initial volume" : "final volume"}`}
              testId={(c) => `cell-${c.row}-${c.column + 1}`}
            />
            <p className="text-sm text-slate-600">Readings go in where you take them: click the balance or the cylinder, and a box opens beside it.</p>
          </>
        )}
        {tab === "calculations" && (
          <>
            {CALCULATIONS.filter((c) => c.id !== ANSWER_IDS.percentError).map((c) => calc(c, c.kind === "volume" ? "e.g. 18.4 mL" : "e.g. 4.52 g/cm³"))}
            <ChoiceQuestion
              id={ANSWER_IDS.metal}
              lead="Which metal is it?"
              text={`Compare your average density with the table: ${METALS.map((m) => `${m.name} ${m.density}`).join(", ")} g/cm³.`}
              choices={METALS.map((m) => m.name)}
              value={choice(ANSWER_IDS.metal)}
              onChange={(i) => onAnswer(ANSWER_IDS.metal, i)}
            />
            {CALCULATIONS.filter((c) => c.id === ANSWER_IDS.percentError).map((c) => calc(c, "e.g. 1.4 %"))}
            <button type="button" className={secondaryButtonClass} onClick={onCheck} data-testid="check-answers">
              Check my answers
            </button>
            <p className="text-xs text-slate-500">Each answer can be checked {MAX_CHECKS} times. Checking never costs points.</p>
          </>
        )}
        {tab === "questions" &&
          QUESTIONS.map((q, i) => (
            <ChoiceQuestion key={q.id} id={q.id} lead={`Question ${i + 1} of ${QUESTIONS.length}`} text={q.text} choices={q.choices} value={choice(q.id)} onChange={(c) => onAnswer(q.id, c)} />
          ))}
      </div>
    </aside>
  );
}
