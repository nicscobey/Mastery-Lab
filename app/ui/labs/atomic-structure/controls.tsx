"use client";

import { useEffect, useRef } from "react";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { MOST, NAMES, PARTICLES, type Counts, type Particle } from "@/lib/labs/atomic-structure/atoms";
import { COLORS } from "./atom-model";
import type { displaysOf } from "./builder";

/**
 * Under the atom: how many of each particle there are, with − and + for
 * each (hold one down to go faster). Dragging one from
 * its pad, or clicking the pad, adds one too. `goal`: what the task asks for, shown under each count.
 */
export function ParticleControls({
  counts,
  goal,
  locked,
  displays,
  onChange,
  cloud,
  onCloud,
  onCloseUp,
  onCheck,
  onClear,
}: {
  counts: Counts;
  goal: Counts | null;
  locked: boolean;
  /** What the hologram's displays say: on a phone the open card covers them, so they're here too. */
  displays: ReturnType<typeof displaysOf>;
  /** Says whether it happened (holding a button stops when it doesn't). */
  onChange: (what: Particle, by: 1 | -1) => boolean;
  cloud: boolean;
  onCloud: () => void;
  /** Null when it's close up already. */
  onCloseUp: (() => void) | null;
  onCheck: (() => void) | null;
  onClear: (() => void) | null;
}) {
  return (
    <div className="rounded-xl bg-white/92 px-3 py-2.5 max-sm:py-2 shadow-lg ring-1 ring-slate-200" data-testid="live-controls" data-lab-overlay>
      <div className="flex items-start justify-center gap-4 max-sm:justify-between max-sm:gap-1">
        {PARTICLES.map((what) => (
          <div key={what} className="text-center" role="group" aria-label={NAMES[what].many}>
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700">
              <span aria-hidden className="flex h-4 w-4 items-center justify-center rounded-full text-[12px] leading-none font-bold text-white" style={{ background: COLORS[what] }}>
                {what === "p" ? "+" : what === "e" ? "−" : ""}
              </span>
              {NAMES[what].many}
            </p>
            <div className="mt-1 flex items-center justify-center gap-1 max-sm:gap-0">
              {!locked && <Hold label={`Take away one ${NAMES[what].one}`} text="−" disabled={counts[what] === 0} onPress={() => onChange(what, -1)} testId={`remove-${what}`} />}
              <span className="min-w-8 text-center text-2xl max-sm:text-xl font-bold text-slate-900 tabular-nums" aria-live="polite" data-testid={`count-${what}`}>
                {counts[what]}
              </span>
              {!locked && <Hold label={`Add one ${NAMES[what].one}`} text="+" disabled={counts[what] >= MOST[what]} onPress={() => onChange(what, 1)} testId={`add-${what}`} />}
            </div>
            {goal && (
              <p className={`text-xs font-medium ${goal[what] === counts[what] ? "text-[#007a37]" : "text-slate-600"}`}>
                {goal[what] === counts[what] ? "✓ " : ""}goal: {goal[what]}
              </p>
            )}
          </div>
        ))}
      </div>
      {locked && (
        <dl className="mt-1.5 grid grid-cols-[1fr_1.5fr_1fr] gap-1 rounded-lg bg-slate-50 px-2 py-1 text-center text-xs sm:hidden" data-testid="phone-displays">
          {(["mass", "name", "charge"] as const).map((k) => (
            <div key={k}>
              <dt className="text-slate-600">{{ mass: "Mass", name: "Element", charge: "Charge" }[k]}</dt>
              <dd className="text-sm font-semibold text-slate-900">
                {displays[k] ? `${displays[k].value}${k === "mass" ? " amu" : ""}` : "off"}
                {displays[k]?.change && <span className="text-amber-900"> ({displays[k].change})</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className={`mt-2 flex flex-wrap items-center justify-center gap-2 ${locked ? "max-sm:hidden" : ""}`}>
        <button type="button" onClick={onCloud} className={smallSecondaryButtonClass} data-testid="toggle-cloud">
          {cloud ? "Show shells" : "Show cloud"}
        </button>
        {onCloseUp && (
          <button type="button" onClick={onCloseUp} className={`${smallSecondaryButtonClass} max-sm:hidden`} data-testid="close-up">
            Look closer
          </button>
        )}
        {onClear && (
          <button type="button" onClick={onClear} className={smallSecondaryButtonClass} data-testid="clear">
            Clear the table
          </button>
        )}
        {onCheck && (
          <button type="button" onClick={onCheck} className={primaryButtonClass} data-testid="check-atom">
            Check my atom
          </button>
        )}
      </div>
    </div>
  );
}

/** A button that repeats while it's held down. */
function Hold({ label, text, disabled, onPress, testId }: { label: string; text: string; disabled: boolean; onPress: () => boolean; testId: string }) {
  const press = useRef(onPress);
  useEffect(() => {
    press.current = onPress;
  });
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const repeat = () => {
    held.current = true;
    if (press.current()) timer.current = window.setTimeout(repeat, 110);
  };
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onPointerDown={() => {
        held.current = false;
        stop();
        timer.current = window.setTimeout(repeat, 450);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        stop();
        if (!held.current) press.current();
        held.current = false;
      }}
      className="flex h-10 w-10 max-sm:w-9 touch-manipulation items-center justify-center rounded-lg bg-white text-xl font-bold text-brand-700 ring-1 ring-slate-400 select-none hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 disabled:text-slate-300 disabled:ring-slate-200"
      data-testid={testId}
    >
      {text}
    </button>
  );
}
