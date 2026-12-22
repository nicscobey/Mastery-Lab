"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Row } from "@/app/ui/assessment-settings";
import { inputClass } from "@/app/ui/form-styles";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { saveItemCategory, saveItemPoints } from "@/lib/class-grade-actions";

// An item's place in the class grade (docs/class-grade-design.md): its
// gradebook category and, for practice and labs, how many points it's worth.
// Each saves as it's changed and is the same for every period.

export type CategoryChoice = { id: string; name: string };
export const PICK_CATEGORY = "Pick a grade category first";

/**
 * The item's category. "Choose a category" is there only until one is
 * picked: graded work always has one. `onSaved` runs once it's really saved.
 */
export function GradeCategoryRow({
  courseId,
  activityId,
  categories,
  value,
  onSaved,
  disabled = false,
}: {
  courseId: string;
  activityId: string;
  categories: CategoryChoice[];
  value: string | null;
  onSaved?: (categoryId: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  // What was picked here, until it's the saved value.
  const [picked, setPicked] = useState<string | null>(null);
  const save = useAutosave(async (categoryId: string) => {
    const r = await saveItemCategory(courseId, activityId, categoryId);
    if (!r.error) onSaved?.(categoryId);
    return r;
  });
  const shown = picked ?? value ?? "";
  return (
    <Row
      label="Grade category"
      htmlFor={id}
      hint={shown ? undefined : "Graded work needs one, so it counts in the class grade."}
      saved={<SavedCheck state={save.state} error={save.error} />}
    >
      <select
        id={id}
        value={shown}
        disabled={disabled}
        onChange={(e) => {
          if (!e.target.value) return;
          setPicked(e.target.value);
          save.saveNow(e.target.value);
        }}
        className={`${inputClass} mt-0 w-56`}
        data-testid="grade-category-select"
      >
        {!shown && <option value="">Choose a category</option>}
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** What a practice or a lab is worth. Bigger items count more. */
export function PointsRow({ courseId, activityId, value, disabled = false }: { courseId: string; activityId: string; value: number; disabled?: boolean }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [problem, setProblem] = useState<string | null>(null);
  const saved = useRef(value);
  useEffect(() => {
    saved.current = value;
  }, [value]);
  const save = useAutosave(async (points: number) => {
    const r = await saveItemPoints(courseId, activityId, points);
    if (!r.error) saved.current = points;
    return r;
  });
  const commit = () => {
    const n = Math.round(Number(text.trim()) * 100) / 100;
    if (!text.trim() || !Number.isFinite(n) || n <= 0 || n > 1000) {
      setProblem("Use a number of points from 0.01 to 1000.");
      return;
    }
    setProblem(null);
    setText(String(n));
    if (n !== saved.current) save.saveNow(n);
  };
  return (
    <Row
      label="Points"
      htmlFor={id}
      hint="Items worth more points count more in the grade."
      saved={<SavedCheck state={save.state} error={save.error} />}
    >
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={0.01}
        max={1000}
        step="any"
        value={text}
        disabled={disabled}
        aria-invalid={problem !== null}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
        className={`${inputClass} mt-0 w-28`}
        data-testid="item-points"
      />
      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}
    </Row>
  );
}
