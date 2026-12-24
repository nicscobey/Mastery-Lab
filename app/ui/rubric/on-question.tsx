"use client";

import { useState } from "react";
import { Segments } from "@/app/ui/rubric/editor";
import { ChangeRubric, PickRubric, RubricCard } from "@/app/ui/rubric/pick";
import { NO_FORM } from "@/lib/choices-answer";
import type { QuestionRubric } from "@/lib/rubric";

/** "Score it with: Points or A rubric", for a typed, paper or file question. Its own copy, saved with the question. */
export function QuestionScoring({ courseId, value, onChange }: { courseId: string; value: QuestionRubric | null; onChange: (v: QuestionRubric | null) => void }) {
  const [open, setOpen] = useState<"pick" | "change" | null>(null);
  // Points for a moment, then back: the rubric is still there.
  const [last, setLast] = useState(value);
  const put = (v: QuestionRubric) => {
    setLast(v);
    onChange(v);
    setOpen(null);
  };
  return (
    <div data-testid="question-scoring">
      <p className="mb-2 text-sm font-medium text-slate-700">Score it with</p>
      <Segments label="Score it with" value={value ? "rubric" : "points"} choices={[["points", "Points"], ["rubric", "A rubric"]]} onChange={(v) => (v === "points" ? onChange(null) : last ? onChange(last) : setOpen("pick"))} />
      {value ? (
        <div className="mt-3 space-y-3">
          <RubricCard rubric={value.rubric} disabled={false} onChange={() => setOpen("change")} onAnother={() => setOpen("pick")} />
          <p className="text-sm text-slate-700">On a quiz or test where this question is worth something else, like 8 points, the rubric’s score is scaled to fit.</p>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" form={NO_FORM} checked={value.before} onChange={(e) => put({ ...value, before: e.target.checked })} className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="block font-medium text-slate-900">Students see the rubric under the question</span>
              <span className="block text-slate-600">They always see it with their score.</span>
            </span>
          </label>
        </div>
      ) : (
        <p className="mt-2 text-sm text-slate-500">You give one score, out of what the question is worth.</p>
      )}
      {open === "pick" && <PickRubric courseId={courseId} current={value?.from ?? null} scoredOnly onClose={() => setOpen(null)} onPick={(p) => put({ rubric: p.rubric, from: p.id, before: value?.before ?? true })} />}
      {open === "change" && value && <ChangeRubric rubric={value.rubric} what="question" scoredOnly onClose={() => setOpen(null)} onSave={(r) => put({ ...value, rubric: r })} />}
    </div>
  );
}
