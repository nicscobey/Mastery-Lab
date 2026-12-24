"use client";

import { useId } from "react";
import { DAYS_CHOICES, FIRST_SHARE, shareExample, SHARE_CHOICES, toDays, toShare, type PointsBackDays, type PointsBackShare } from "@/lib/after-score";

// "Does it change their grade?" (docs/after-score-design.md): on a quiz or
// test's Settings, and in the course defaults. Starts at No.

export function PointsBackField({
  share,
  days,
  onShare,
  onDays,
  disabled = false,
  shareTag,
  daysTag,
  saved,
  inDefaults = false,
  children,
}: {
  share: PointsBackShare;
  days: PointsBackDays;
  onShare: (v: PointsBackShare) => void;
  onDays: (v: PointsBackDays) => void;
  disabled?: boolean;
  /** "not the default", by each choice. */
  shareTag?: React.ReactNode;
  daysTag?: React.ReactNode;
  saved?: React.ReactNode;
  /** In the course defaults, whose labels are a little narrower. */
  inDefaults?: boolean;
  /** A note under the choices. */
  children?: React.ReactNode;
}) {
  const id = useId();
  const option = (yes: boolean, label: string, hint: string) => (
    <label className="flex items-start gap-3">
      <input
        type="radio"
        name={`${id}-back`}
        checked={(share > 0) === yes}
        disabled={disabled}
        onChange={() => onShare(yes ? FIRST_SHARE : 0)}
        className="mt-1 size-4 shrink-0 accent-brand-600"
      />
      <span>
        <span className="block font-medium text-slate-900">{label}</span>
        <span className="block text-slate-600">{hint}</span>
      </span>
    </label>
  );
  return (
    <div className={`grid gap-2 py-4 text-sm sm:items-start ${inDefaults ? "sm:grid-cols-[14rem_1fr]" : "sm:grid-cols-[15rem_1fr]"}`} data-testid="points-back">
      <span id={`${id}-ask`} className="font-medium text-slate-700">
        Does it change their grade?
      </span>
      <div className="space-y-3">
        <div role="radiogroup" aria-labelledby={`${id}-ask`} className="space-y-3">
          {option(false, "No", "The score stays as it is.")}
          {option(true, "Yes, they can earn points back", "They get points back for each skill they finish.")}
        </div>
        {share > 0 && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-slate-700">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${id}-share`} className="font-medium">
                Points back
              </label>
              <select
                id={`${id}-share`}
                className="box-input px-2"
                value={share}
                disabled={disabled}
                onChange={(e) => onShare(toShare(Number(e.target.value)))}
                data-testid="points-back-share"
              >
                {SHARE_CHOICES.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
              <span>of what the skill cost</span>
              {shareTag}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${id}-days`} className="font-medium">
                Time to earn them
              </label>
              <select
                id={`${id}-days`}
                className="box-input px-2"
                value={days ?? "none"}
                disabled={disabled}
                onChange={(e) => onDays(e.target.value === "none" ? null : toDays(Number(e.target.value)))}
                data-testid="points-back-days"
              >
                {DAYS_CHOICES.map(([v, label]) => (
                  <option key={label} value={v ?? "none"}>
                    {label}
                  </option>
                ))}
              </select>
              <span>after scores are out</span>
              {daysTag}
            </div>
            <p className="text-slate-600">{shareExample(share)}</p>
          </div>
        )}
        {share === 0 && shareTag}
        {children}
        {saved}
      </div>
    </div>
  );
}
