"use client";

import { useEffect, useRef } from "react";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { PhoneDisplays } from "../shell/hologram/phone-displays";
import { SIZES, balanceText, type Bench, type Size } from "@/lib/labs/mole-conversions/model";
import { SUBSTANCES, formulaOf, type SubstanceId } from "@/lib/labs/mole-conversions/substances";

const NAMES: Record<Size, string> = { scoop: "Scoop", spoon: "Spoonful", pinch: "Pinch" };
const DROPS: Record<Size, string> = { scoop: "Pour", spoon: "Splash", pinch: "Drops" };
const ALL: Size[] = ["scoop", "spoon", "pinch"];

/**
 * Under the bench: what the balance reads, which jar is being used, and −
 * and + for each size of scoop (hold one down to go faster). Clicking a jar
 * on the bench adds from it too.
 */
export function SampleControls({
  bench,
  jars,
  from,
  onFrom,
  onMove,
  onEmpty,
  onCheck,
  onSwap,
  displays,
}: {
  bench: Bench;
  jars: readonly SubstanceId[];
  /** The jar + adds from. */
  from: SubstanceId;
  onFrom: (of: SubstanceId) => void;
  /** Says whether it happened (holding a button stops when it doesn't). */
  onMove: (size: Size, by: 1 | -1) => boolean;
  onEmpty: () => void;
  onCheck: (() => void) | null;
  /** Free play: the other three jars. */
  onSwap: (() => void) | null;
  /** What the counter says, for a phone. */
  displays: readonly { title: string; value: string | null }[];
}) {
  const names = SUBSTANCES[from].form === "liquid" ? DROPS : NAMES;
  return (
    <div className="rounded-xl bg-white/92 px-3 py-2.5 shadow-lg ring-1 ring-slate-200" data-testid="live-controls" data-lab-overlay>
      <PhoneDisplays shown={displays} />
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-700">
          Balance{" "}
          <span className="text-xl font-bold text-slate-900 tabular-nums" aria-live="polite" data-testid="balance-reads">
            {balanceText(bench)} g
          </span>
        </p>
        <div role="group" aria-label="Which jar" className="flex gap-1">
          {jars.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === from}
              title={SUBSTANCES[id].name}
              onClick={() => onFrom(id)}
              className={`min-h-8 rounded-lg px-2 text-sm font-semibold ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 ${id === from ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"}`}
              data-testid={`from-${id}`}
            >
              {formulaOf(SUBSTANCES[id])}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex items-start justify-center gap-4 max-sm:justify-between max-sm:gap-1">
        {ALL.map((size) => (
          <div key={size} className="text-center" role="group" aria-label={names[size]}>
            <p className="text-xs font-semibold text-slate-700">
              {names[size]} <span className="font-medium text-slate-600">≈ {SIZES[size]} g</span>
            </p>
            <div className="mt-1 flex items-center justify-center gap-1.5">
              <Hold label={`Take out about ${SIZES[size]} g`} text="−" disabled={!bench.boat} onPress={() => onMove(size, -1)} testId={`remove-${size}`} />
              <Hold label={`Add about ${SIZES[size]} g of ${SUBSTANCES[from].name}`} text="+" disabled={false} onPress={() => onMove(size, 1)} testId={`add-${size}`} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={onEmpty} disabled={!bench.boat} className={smallSecondaryButtonClass} data-testid="empty-boat">
          Empty the boat
        </button>
        {onSwap && (
          <button type="button" onClick={onSwap} className={smallSecondaryButtonClass} data-testid="swap-jars">
            Swap the jars
          </button>
        )}
        {onCheck && (
          <button type="button" onClick={onCheck} className={primaryButtonClass} data-testid="check-sample">
            Check my sample
          </button>
        )}
      </div>
    </div>
  );
}

/** The goggles and the Tare key, as a button too: they're small things to hit. */
export function PressControls({ what, onPress }: { what: "goggles" | "tare"; onPress: () => void }) {
  return (
    <div className="rounded-xl bg-white/92 px-3 py-2.5 text-center shadow-lg ring-1 ring-slate-200" data-testid="live-controls" data-lab-overlay>
      <button type="button" onClick={onPress} className={primaryButtonClass} data-testid={`press-${what}`}>
        {what === "goggles" ? "Put on goggles" : "Press Tare"}
      </button>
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
    if (press.current()) timer.current = window.setTimeout(repeat, 170);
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
      className="flex h-10 w-10 touch-manipulation items-center justify-center rounded-lg bg-white text-xl font-bold text-brand-700 ring-1 ring-slate-400 select-none hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 disabled:text-slate-300 disabled:ring-slate-200"
      data-testid={testId}
    >
      {text}
    </button>
  );
}
