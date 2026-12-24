"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { dangerButtonClass, inputClass, primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PopUp } from "@/app/ui/pop-up";
import { deleteCourseDate, nextDays, saveCourseDate, type OverviewResult } from "@/lib/class-overview-actions";
import { DATE_NOTE_MAX, DATE_TITLE_MAX } from "@/lib/class-overview";
import { TRY_AGAIN } from "@/lib/db-errors";

type Period = { id: string; label: string; /** "Day A", when it only meets on those days. */ day: string | null };
type Saved = { id: string; title: string; note: string; days: Record<string, string> };

/** "Add a date", or "Edit" for one the teacher added. */
export function CourseDateButton(props: { courseId: string; unit: { id: string; title: string }; periods: Period[]; date?: Saved }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`shrink-0 ${smallSecondaryButtonClass}`} onClick={() => setOpen(true)} aria-label={props.date ? `Edit ${props.date.title}` : undefined}>
        {props.date ? "Edit" : "Add a date"}
      </button>
      {open && <DatePopUp {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * One date for each period. Picking the first fills in the others from the
 * school calendar (the next day each one meets), until they're changed by hand.
 */
function DatePopUp({ courseId, unit, periods, date, onClose }: Parameters<typeof CourseDateButton>[0] & { onClose: () => void }) {
  const id = useId();
  const router = useRouter();
  const [title, setTitle] = useState(date?.title ?? "");
  const [note, setNote] = useState(date?.note ?? "");
  const [days, setDays] = useState<Record<string, string>>(date?.days ?? {});
  /** What was filled in, and why. Typing over it clears this. */
  const [filled, setFilled] = useState<Record<string, string>>({});
  const typed = useRef(new Set(Object.keys(date?.days ?? {})));
  const asked = useRef(0);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<{ error: string; field?: string } | null>(null);
  const chosen = periods.filter((p) => days[p.id]);

  async function pick(period: Period, on: string) {
    typed.current.add(period.id);
    setProblem(null);
    setDays((cur) => ({ ...cur, [period.id]: on }));
    setFilled((cur) => ({ ...cur, [period.id]: "" }));
    const rest = periods.filter((p) => !typed.current.has(p.id));
    // A year still being typed ("0002") isn't a date to look up.
    if (!on || Number(on.slice(0, 4)) < 2000 || rest.length === 0) return;
    const mine = ++asked.current;
    const found: Record<string, string> = await nextDays(rest.map((p) => p.id), on).catch(() => ({}));
    if (mine !== asked.current) return;
    const still = rest.filter((p) => !typed.current.has(p.id));
    setDays((cur) => ({ ...cur, ...Object.fromEntries(still.map((p) => [p.id, found[p.id] ?? on])) }));
    setFilled((cur) => ({
      ...cur,
      ...Object.fromEntries(still.map((p) => [p.id, (found[p.id] ?? on) === on ? `Filled in: the same day as ${period.label}` : `Filled in: the next day ${p.label} meets`])),
    }));
  }
  async function run(kind: "save" | "delete", go: () => Promise<OverviewResult>) {
    if (busy) return;
    setBusy(kind);
    setProblem(null);
    const result = await go().catch((): OverviewResult => ({ error: TRY_AGAIN }));
    setBusy(null);
    if ("error" in result) return setProblem(result);
    router.refresh();
    onClose();
  }
  const save = () => run("save", () => saveCourseDate(courseId, unit.id, date?.id ?? null, { title, note, days: chosen.map((p) => ({ classId: p.id, on: days[p.id] })) }));
  const count = `${chosen.length} ${chosen.length === 1 ? "period" : "periods"}`;
  const wrong = (field: string) => ({ "aria-invalid": problem?.field === field || undefined, "aria-describedby": problem?.field === field ? `${id}-problem` : undefined });

  return (
    <PopUp
      title={date ? `Edit ${date.title}` : `Add a date to ${unit.title}`}
      onClose={onClose}
      testId="course-date"
      strip={
        deleting ? (
          <>
            <p className="mr-auto text-sm font-semibold">Delete this date? Students and observers stop seeing it.</p>
            <button type="button" className={secondaryButtonClass} onClick={() => setDeleting(false)}>
              Keep it
            </button>
            <button type="button" className={dangerButtonClass} disabled={busy !== null} onClick={() => void run("delete", () => deleteCourseDate(courseId, date!.id))}>
              {busy === "delete" ? "Deleting…" : "Delete"}
            </button>
          </>
        ) : (
          <>
            {date && (
              <button type="button" className={`mr-auto ${secondaryButtonClass}`} onClick={() => setDeleting(true)}>
                Delete…
              </button>
            )}
            <button type="button" className={secondaryButtonClass} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" form={`${id}-form`} className={primaryButtonClass} disabled={busy !== null || chosen.length === 0} aria-busy={busy === "save"}>
              {busy === "save" ? "Saving…" : chosen.length === 0 ? "Pick a date first" : date ? `Save for ${count}` : `Add to ${count}`}
            </button>
          </>
        )
      }
    >
      <form
        id={`${id}-form`}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (chosen.length > 0) void save();
        }}
        noValidate
      >
        <label className="block text-sm font-medium text-slate-700">
          What&rsquo;s happening
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={DATE_TITLE_MAX} className={`${inputClass} font-normal`} placeholder="Lab day" {...wrong("title")} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          A short note<span className="font-normal text-slate-600"> · optional</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={DATE_NOTE_MAX} className={`${inputClass} font-normal`} placeholder="Wear closed-toe shoes" {...wrong("note")} />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">When</legend>
          <ul className="mt-1 divide-y divide-slate-200 rounded-lg border border-itemline">
            {periods.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2.5 text-sm">
                <label htmlFor={`${id}-${p.id}`} className="w-32 shrink-0">
                  <strong>{p.label}</strong>
                  {p.day && ` · ${p.day}`}
                </label>
                <span>
                  <input
                    id={`${id}-${p.id}`}
                    type="date"
                    value={days[p.id] ?? ""}
                    onChange={(e) => void pick(p, e.target.value)}
                    className="box-input px-3"
                    aria-describedby={filled[p.id] ? `${id}-${p.id}-why` : undefined}
                  />
                  {filled[p.id] && (
                    <span id={`${id}-${p.id}-why`} className="mt-1 block text-slate-600">
                      {filled[p.id]}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-slate-600">Students and observers see only their own period&rsquo;s date. A period with no date doesn&rsquo;t show it.</p>
        </fieldset>
        {problem && (
          <p id={`${id}-problem`} role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {problem.error}
          </p>
        )}
      </form>
    </PopUp>
  );
}
