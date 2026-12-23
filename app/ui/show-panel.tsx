"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { inputClass, primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { CanvasDueNote } from "@/app/ui/canvas-due-note";
import { isoToLocalInput, localInputToIso } from "@/app/ui/local-time";
import { showButtonLabel } from "@/lib/visibility";
import type { ShowInput } from "@/lib/visibility-actions";

// The small panel the eye of hidden graded work opens (docs/units-page-design.md
// §1): All N periods now (the default), Only some periods, or On a date; and
// Due. One button: "Show to 3 periods". Under the hood it's today's "assign
// to periods"; no second screen. Also used by Select's Show and Set dates.

export type Blocked = { text: string; href: string; fix: string };

export function ShowPanel({
  title,
  periods,
  except = [],
  blocked = [],
  skipped = [],
  note,
  practice = false,
  startOn = "now",
  canvasDue = null,
  busy,
  onShow,
  onCancel,
}: {
  /** "Show Moles practice", "Show 4 items". */
  title: string;
  /** The class's live periods. */
  periods: { id: string; label: string }[];
  /** Periods it's already shown to (Show to other periods). */
  except?: string[];
  /** Why it can't be shown yet, each with a link to the fix. */
  blocked?: Blocked[];
  /** Selected items that can't be shown yet: the others are shown. */
  skipped?: Blocked[];
  /** A line under the title (Set dates: what happens to items already shown). */
  note?: string;
  /** Practice: a blank Due means practice that isn't graded. */
  practice?: boolean;
  startOn?: "now" | "date";
  /** One item from Canvas: when it was due there, if that's still to come. */
  canvasDue?: string | null;
  busy: boolean;
  onShow: (input: ShowInput) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const open = periods.filter((p) => !except.includes(p.id));
  const [who, setWho] = useState<"all" | "some">("all");
  const [picked, setPicked] = useState<string[]>([]);
  const [when, setWhen] = useState<"now" | "date">(startOn);
  const [date, setDate] = useState("");
  const [due, setDue] = useState(() => isoToLocalInput(canvasDue));
  const [problem, setProblem] = useState<string | null>(null);

  const chosen = who === "all" ? open.map((p) => p.id) : picked;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (chosen.length === 0) return setProblem("Tick at least one period.");
    const opensAt = when === "date" ? localInputToIso(date) : null;
    if (when === "date" && !opensAt) return setProblem("Pick the date and time it shows.");
    const dueAt = due ? localInputToIso(due) : null;
    if (due && !dueAt) return setProblem("Enter a valid Due.");
    if (dueAt && Date.parse(dueAt) <= (opensAt ? Date.parse(opensAt) : Date.now())) {
      return setProblem("Due has to be after it shows. Pick a later Due.");
    }
    setProblem(null);
    onShow({ periodIds: chosen, opensAt, dueAt });
  };

  if (open.length === 0) {
    return (
      <Shell title={title} onCancel={onCancel}>
        <p className="text-sm text-slate-600">
          {periods.length === 0
            ? "This class has no periods yet. Add one on the Periods tab, then show it."
            : "It's already shown to every period."}
        </p>
      </Shell>
    );
  }

  return (
    <Shell title={title} onCancel={onCancel}>
      {blocked.length > 0 ? (
        <div className="space-y-1 text-sm text-amber-900" data-testid="cant-show">
          <p className="font-medium">It can&rsquo;t be shown yet:</p>
          <ul className="list-disc space-y-1 pl-5">
            {blocked.map((b) => (
              <li key={b.text}>
                {b.text}{" "}
                <Link href={b.href} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                  {b.fix}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {note && <p className="text-sm text-slate-600">{note}</p>}
          {skipped.length > 0 && (
            <div className="text-sm text-amber-900" data-testid="cant-show">
              <p className="font-medium">Left hidden (can&rsquo;t be shown yet):</p>
              <ul className="list-disc pl-5">
                {skipped.map((b) => (
                  <li key={b.text}>
                    {b.text}{" "}
                    <Link href={b.href} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                      {b.fix}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Show to</legend>
            <div className="mt-1 space-y-1 text-sm text-slate-800">
              <label className="flex items-center gap-2">
                <input type="radio" name={`${id}-who`} checked={who === "all" && when === "now"} onChange={() => (setWho("all"), setWhen("now"))} />
                {open.length === 1 ? `${open[0].label}, now` : `All ${open.length} periods, now`}
              </label>
              {open.length > 1 && (
                <label className="flex items-center gap-2">
                  <input type="radio" name={`${id}-who`} checked={who === "some"} onChange={() => setWho("some")} />
                  Only some periods…
                </label>
              )}
              <label className="flex items-center gap-2">
                <input type="radio" name={`${id}-who`} checked={who === "all" && when === "date"} onChange={() => (setWho("all"), setWhen("date"))} />
                On a date…
              </label>
            </div>
          </fieldset>
          {who === "some" && (
            <fieldset className="pl-6">
              <legend className="sr-only">Periods</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {open.map((p) => (
                  <label key={p.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={picked.includes(p.id)}
                      onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((y) => y !== p.id)))}
                    />
                    {p.label}
                  </label>
                ))}
              </div>
              <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={when === "date"} onChange={(e) => setWhen(e.target.checked ? "date" : "now")} />
                On a date…
              </label>
            </fieldset>
          )}
          <div className="flex flex-wrap gap-4">
            {when === "date" && (
              <label className="block w-60 text-sm font-medium text-slate-700">
                Shows on
                <input type="datetime-local" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
              </label>
            )}
            <label className="block w-60 text-sm font-medium text-slate-700">
              Due <span className="font-normal text-slate-500">(optional)</span>
              <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />
            </label>
          </div>
          {canvasDue && due === isoToLocalInput(canvasDue) && <CanvasDueNote dueAt={canvasDue} />}
          {practice && !due && <p className="text-xs text-slate-500">With no Due, practice isn&rsquo;t graded.</p>}
          <p className="text-xs text-slate-500">Periods that had it before get it back with their old dates.</p>
          {problem && (
            <p role="alert" className="text-sm text-red-700">
              {problem}
            </p>
          )}
          <button type="submit" disabled={busy} className={primaryButtonClass}>
            {busy ? "Showing…" : showButtonLabel(chosen.length)}
          </button>
        </form>
      )}
    </Shell>
  );
}

function Shell({ title, onCancel, children }: { title: string; onCancel: () => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="space-y-3 rounded-b-[8px] border-t border-itemline bg-gray px-5 py-4"
      data-testid="show-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 id={id} className="text-sm font-semibold text-slate-900">
          {title}
        </h3>
        <button type="button" onClick={onCancel} className={smallSecondaryButtonClass}>
          Cancel
        </button>
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------

/** Eye (shown), eye with a line (hidden) or clock (shows on a date). */
export function EyeIcon({ state }: { state: "shown" | "hidden" | "scheduled" }) {
  if (state === "scheduled") {
    return (
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="size-5" aria-hidden="true">
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6v4l2.5 2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="size-5" aria-hidden="true">
      <path d="M1.5 10S4.5 4.5 10 4.5 18.5 10 18.5 10 15.5 15.5 10 15.5 1.5 10 1.5 10Z" strokeLinejoin="round" />
      <circle cx="10" cy="10" r="2.5" />
      {state === "hidden" && <path d="M3 17 17 3" strokeLinecap="round" />}
    </svg>
  );
}

export function EyeButton({
  state,
  label,
  onClick,
  disabled = false,
}: {
  state: "shown" | "hidden" | "scheduled";
  /** The state in words, then what a click does. */
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-testid="eye"
      data-state={state}
      className={`icon-button ${state === "shown" ? "" : "icon-off"}`}
    >
      <EyeIcon state={state} />
    </button>
  );
}
