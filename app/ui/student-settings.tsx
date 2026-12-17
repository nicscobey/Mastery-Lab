"use client";

import { useRouter } from "next/navigation";
import { useActionState, useId, useState } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { carryLines, type CarryCount } from "@/lib/carry-progress";
import { changePeriod, removeFromClass, setExtraTime, type StudentState } from "@/lib/student-actions";
import { EXTRA_TIME_CHOICES } from "@/lib/student-labels";

/** The Work section's unit choice: a unit, or All units. Changes the address (?unit=). */
export function UnitPicker({
  units,
  value,
  hrefFor,
}: {
  units: { id: string; title: string }[];
  value: string;
  /** Address for each choice, keyed by unit id or "all". */
  hrefFor: Record<string, string>;
}) {
  const router = useRouter();
  return (
    <select
      aria-label="Unit"
      value={value}
      onChange={(e) => router.push(hrefFor[e.target.value])}
      className={`${inputClass} mt-0 h-9 w-auto py-1`}
    >
      {units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.title}
        </option>
      ))}
      <option value="none">No unit</option>
      <option value="all">All units</option>
    </select>
  );
}

function Saved({ state, text }: { state: StudentState; text: string }) {
  if (state?.error) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  }
  return state?.saved ? (
    <p role="status" className="text-sm text-accent-700">
      {text}
    </p>
  ) : null;
}

/** Settings for one student: extra time on tests, period, remove from class. */
export function StudentSettings({
  courseId,
  studentId,
  name,
  className,
  extraTime,
  period,
  periods,
  carry,
}: {
  courseId: string;
  studentId: string;
  name: string;
  className: string;
  extraTime: number | null;
  /** Their active period; null when removed from the class. */
  period: { id: string; label: string } | null;
  /** The class's open periods. */
  periods: { id: string; label: string }[];
  /** What their practice does in each other period. */
  carry: Record<string, CarryCount>;
}) {
  const id = useId();
  const [timeState, saveTime, savingTime] = useActionState(setExtraTime.bind(null, courseId, studentId), undefined);
  const current = extraTime === null ? "" : String(Number(extraTime.toFixed(2)));
  const offered = EXTRA_TIME_CHOICES.some((c) => c.value === current);

  return (
    <section aria-labelledby={`${id}-settings`} className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 id={`${id}-settings`} className="text-base font-semibold text-slate-900">
        Settings for {name}
      </h2>

      <form action={saveTime} className="space-y-2">
        <label htmlFor={`${id}-time`} className="block text-sm font-medium text-slate-800">
          Extra time on tests
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <select id={`${id}-time`} name="extraTime" defaultValue={current} key={current} className={`${inputClass} mt-0 w-40`}>
            {!offered && <option value={current}>{current}×</option>}
            {EXTRA_TIME_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button type="submit" disabled={savingTime} className={secondaryButtonClass}>
            {savingTime ? "Saving…" : "Save"}
          </button>
        </div>
        <p className="text-xs text-slate-500">Applies to every test in this class. (Tests are coming in a later update.)</p>
        <Saved state={timeState} text="Extra time saved." />
      </form>

      {period && <ChangePeriod key={period.id} courseId={courseId} studentId={studentId} period={period} periods={periods} carry={carry} />}

      <div className="space-y-2 border-t border-slate-100 pt-4">
        {period ? (
          <>
            <ActionButton
              action={() => removeFromClass(courseId, studentId)}
              label="Remove from class"
              pendingLabel="Removing…"
              tone="danger"
              confirmMessage={`Remove ${name} from ${className}? Any practice they have in progress ends. Their work is kept, and you can add them back later.`}
            />
            <p className="text-xs text-slate-500">Their work is kept. You can add them back from Show removed on the Students tab.</p>
          </>
        ) : (
          <p className="text-sm text-slate-600">
            {name} was removed from this class. Their work is kept. Add them back from Show removed on the Students tab.
          </p>
        )}
      </div>
    </section>
  );
}

function ChangePeriod({
  courseId,
  studentId,
  period,
  periods,
  carry,
}: {
  courseId: string;
  studentId: string;
  period: { id: string; label: string };
  periods: { id: string; label: string }[];
  carry: Record<string, CarryCount>;
}) {
  const id = useId();
  const [to, setTo] = useState(period.id);
  const [state, action, pending] = useActionState(changePeriod.bind(null, courseId, studentId, period.id), undefined);
  const target = periods.find((p) => p.id === to);
  const choices = periods.some((p) => p.id === period.id) ? periods : [period, ...periods];
  return (
    <form action={action} className="space-y-2">
      <label htmlFor={`${id}-period`} className="block text-sm font-medium text-slate-800">
        Period
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={`${id}-period`}
          name="period"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className={`${inputClass} mt-0 w-40`}
        >
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending || to === period.id} className={secondaryButtonClass}>
          {pending ? "Moving…" : "Change period"}
        </button>
      </div>
      <div role="status" className="space-y-1 text-xs text-slate-600" data-testid="carry-summary">
        {to !== period.id && target && carry[target.id] ? (
          carryLines(period.label, target.label, carry[target.id]).map((line) => <p key={line}>{line}</p>)
        ) : (
          <p>Practices the new period also has continue there. Their work in {period.label} is kept.</p>
        )}
      </div>
      <Saved state={state} text="Period changed." />
    </form>
  );
}
