"use client";

import { useEffect, useId, useRef, useState } from "react";
import { categorySpec, Row } from "@/app/ui/assessment-settings";
import { plainSpec, useHold } from "@/app/ui/open-work";
import { inputClass } from "@/app/ui/form-styles";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { saveItemCategory, saveItemPoints } from "@/lib/class-grade-actions";
import { saveItemTerm } from "@/lib/semester-actions";
import type { ItemSemester } from "@/lib/semester-data";
import { termName, toPlace, type Place } from "@/lib/semesters";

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
  const hold = useHold(categorySpec(value, categories));
  const [picked, setPicked] = useState<string | null>(hold.edit ? hold.start : null);
  const save = useAutosave(async (categoryId: string) => {
    const r = await saveItemCategory(courseId, activityId, categoryId);
    if (!r.error) onSaved?.(categoryId);
    return r;
  }, { hold: { ...hold, start: "", base: "" } });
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
  const hold = useHold(plainSpec("points", "Points", value, String));
  const [text, setText] = useState(String(hold.start));
  const [problem, setProblem] = useState<string | null>(null);
  const saved = useRef(value);
  useEffect(() => {
    saved.current = value;
  }, [value]);
  const save = useAutosave(async (points: number) => {
    const r = await saveItemPoints(courseId, activityId, points);
    if (!r.error) saved.current = points;
    return r;
  }, { hold });
  const commit = () => {
    const n = Math.round(Number(text.trim()) * 100) / 100;
    if (!text.trim() || !Number.isFinite(n) || n <= 0 || n > 1000) {
      setProblem("Use a number of points from 0.01 to 1000.");
      return;
    }
    setProblem(null);
    setText(String(n));
    if (n !== saved.current || hold.edit) save.saveNow(n);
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

/** "Counts in": by its date unless the teacher picks a semester. Nothing when the class has no semesters. */
export function SemesterRow({ courseId, activityId, semester, disabled = false }: { courseId: string; activityId: string; semester: ItemSemester | null; disabled?: boolean }) {
  const id = useId();
  const hold = useHold(plainSpec<Place | null>("term", "Counts in", semester?.countsIn ?? null, (v) => (v === null ? "By its date" : termName(v))));
  const [picked, setPicked] = useState<Place | null>(hold.start);
  const saved = useRef(picked);
  const save = useAutosave(async (term: Place | null) => {
    const r = await saveItemTerm(courseId, activityId, term);
    if (!r.error) saved.current = term;
    else if (r.retry === false) setPicked(saved.current);
    return r;
  }, { hold });
  if (!semester) return null;
  const from = semester.hasDue ? "from its due date" : "from the day it opens";
  const byDate =
    semester.byDate.length === 0 ? (semester.choices.length > 2 ? "The quarter it’s due in" : "The semester it’s due in") : semester.byDate.length === 1 ? `${termName(semester.byDate[0])} (${from})` : `Each period’s own (${from})`;
  return (
    <Row label="Counts in" htmlFor={id} hint={semester.closed ? `${termName(semester.closed)} is closed, so this can’t change.` : "Extra days for one student don’t move it."} saved={<SavedCheck state={save.state} error={save.error} />}>
      <select
        id={id}
        value={semester.closed ?? picked ?? ""}
        disabled={disabled || semester.closed !== null}
        onChange={(e) => {
          const term = toPlace(e.target.value);
          setPicked(term);
          save.saveNow(term);
        }}
        className={`${inputClass} mt-0 w-auto max-w-full`}
        data-testid="counts-in"
      >
        <option value="">{byDate}</option>
        {semester.choices.map((t) => (
          <option key={t} value={t}>
            {termName(t)}
          </option>
        ))}
      </select>
    </Row>
  );
}
