"use client";

import { useId, useState } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { QuestionScoring } from "@/app/ui/rubric/on-question";
import { rubricTotal } from "@/lib/rubric";
import { NO_FORM } from "@/lib/choices-answer";
import { FIRST_PAPER, FIRST_WRITTEN, MAX_WORDS, questionRubric, type GradedSpec, type GradedType, type PaperSpec, type WrittenSpec } from "@/lib/graded-answers";
import { FILE_TYPE_LABELS, FILE_TYPE_NOTES, FILE_TYPES, FIRST_FILE_TYPES, type FileType } from "@/lib/hand-in/settings";

// The settings of a question the teacher grades, in the question editor. The
// form gets them as JSON in "spec"; lib/graded-answers.ts checks them.

export function GradedAnswerFields({ type, initial, courseId, onWorth }: { type: GradedType; initial: GradedSpec | null; courseId: string; /** A new question is worth what its rubric is, until the points are typed. */ onWorth: (points: number | null) => void }) {
  return type === "written" ? (
    <WrittenFields onWorth={onWorth} courseId={courseId} initial={initial && "spell" in initial ? initial : FIRST_WRITTEN} />
  ) : (
    <PaperFields onWorth={onWorth} courseId={courseId} initial={initial && "how" in initial ? initial : FIRST_PAPER} />
  );
}

/** What was typed, for the check to say what's wrong with it. */
const typedNumber = (s: string) => (s.trim() === "" ? null : Number(s));

function WrittenFields({ initial, courseId, onWorth }: { initial: WrittenSpec; courseId: string; onWorth: (points: number | null) => void }) {
  const id = useId();
  const [min, setMin] = useState(String(initial.min ?? ""));
  const [max, setMax] = useState(String(initial.max ?? ""));
  const [spell, setSpell] = useState(initial.spell);
  const [looking, setLooking] = useState(initial.looking ?? "");
  const [rubric, setRubric] = useState(() => questionRubric(initial));
  const box = (which: "min" | "max", label: string, value: string, set: (v: string) => void) => (
    <label htmlFor={`${id}-${which}`} className="flex items-center gap-2 text-sm text-slate-700">
      {label}
      <input
        id={`${id}-${which}`}
        form={NO_FORM}
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_WORDS}
        placeholder="Any"
        value={value}
        onChange={(e) => set(e.target.value)}
        className={`${inputClass} mt-0 w-24`}
      />
      words
    </label>
  );
  return (
    <div className="space-y-4" data-testid="written-fields">
      <input type="hidden" name="spec" value={JSON.stringify({ min: typedNumber(min), max: typedNumber(max), spell, looking, rubric })} />
      <fieldset aria-describedby={`${id}-length`}>
        <legend className="text-sm font-medium text-slate-700">Length (optional)</legend>
        <div className="mt-1 flex flex-wrap items-center gap-x-6 gap-y-2">
          {box("min", "At least", min, setMin)}
          {box("max", "At most", max, setMax)}
        </div>
        <p id={`${id}-length`} className="mt-1 text-sm text-slate-500">
          Students see their word count as they type. If an answer is too short, they&rsquo;re told before they submit. They can still
          submit it, and you see the count when you grade.
        </p>
      </fieldset>
      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input type="checkbox" form={NO_FORM} checked={spell} onChange={(e) => setSpell(e.target.checked)} className="size-4 accent-brand-600" />
        Spell-check while they type
      </label>
      <QuestionScoring courseId={courseId} value={rubric} onChange={(v) => (setRubric(v), onWorth(v && rubricTotal(v.rubric)))} />
      <Looking value={looking} onChange={setLooking} />
    </div>
  );
}

function PaperFields({ initial, courseId, onWorth }: { initial: PaperSpec; courseId: string; onWorth: (points: number | null) => void }) {
  const id = useId();
  const [how, setHow] = useState(initial.how);
  const [types, setTypes] = useState<FileType[]>(initial.file_types ?? FIRST_FILE_TYPES);
  const [looking, setLooking] = useState(initial.looking ?? "");
  const [rubric, setRubric] = useState(() => questionRubric(initial));
  const option = (value: PaperSpec["how"], label: string, hint: string) => (
    <label className="flex items-start gap-3 text-sm text-slate-700">
      <input type="radio" name={`${id}-how`} form={NO_FORM} checked={how === value} onChange={() => setHow(value)} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-slate-500">{hint}</span>
      </span>
    </label>
  );
  return (
    <div className="space-y-4" data-testid="paper-fields">
      <input type="hidden" name="spec" value={JSON.stringify({ how, file_types: types, looking, rubric })} />
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium text-slate-700">How students answer</legend>
        {option("paper", "On paper", "Drawings, worked problems. On each quiz or test you pick: students hand you the paper, or upload photos.")}
        {option("file", "A file", "Students add the file during the quiz or test, before they submit.")}
      </fieldset>
      {how === "file" && (
        <fieldset className="space-y-2.5">
          <legend className="mb-2 text-sm font-medium text-slate-700">Files they can use</legend>
          {FILE_TYPES.map((t) => (
            <label key={t} className="flex items-start gap-3 text-sm text-slate-700">
              <input
                type="checkbox"
                form={NO_FORM}
                checked={types.includes(t)}
                onChange={(e) => setTypes(FILE_TYPES.filter((x) => (x === t ? e.target.checked : types.includes(x))))}
                className="mt-0.5 size-4 shrink-0 accent-brand-600"
              />
              <span>
                <span className="font-medium">{FILE_TYPE_LABELS[t]}</span>
                <span className="block text-slate-500">{FILE_TYPE_NOTES[t]}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <QuestionScoring courseId={courseId} value={rubric} onChange={(v) => (setRubric(v), onWorth(v && rubricTotal(v.rubric)))} />
      <Looking value={looking} onChange={setLooking} />
    </div>
  );
}

function Looking({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        What you&rsquo;re looking for (only you see this)
      </label>
      <textarea id={id} form={NO_FORM} rows={3} maxLength={5000} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} />
      <p className="mt-0.5 text-sm text-slate-500">Shown beside each answer when you grade.</p>
    </div>
  );
}
