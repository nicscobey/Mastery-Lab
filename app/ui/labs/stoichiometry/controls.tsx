"use client";

import { useEffect, useRef } from "react";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { HEAT_AGAIN_S } from "@/lib/labs/stoichiometry/constants";
import { feel, looksDry, type Bench, type DishAt } from "@/lib/labs/stoichiometry/model";
import { squeezes } from "@/lib/labs/stoichiometry/lesson";

// Bottom center: only what works right now. Everything here can also be done
// by clicking the thing itself on the bench.

const SETTINGS = [
  ["off", "Off"],
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
] as const;

export type Can = { scoop: boolean; squeeze: boolean; heat: boolean; move: DishAt | null; again: boolean };
const PLACE: Record<DishAt, string> = { mat: "the mat", balance: "the balance", hotplate: "the hot plate" };

export function BenchControls({
  bench,
  can,
  fast,
  onScoop,
  onUnscoop,
  onSqueeze,
  onHeat,
  onMove,
  onAgain,
}: {
  bench: Bench;
  can: Can;
  /** Time is running faster while it heats or cools. */
  fast: boolean;
  onScoop: () => void;
  onUnscoop: () => void;
  /** Says whether it happened (holding stops when it doesn't). */
  onSqueeze: () => boolean;
  onHeat: (s: (typeof SETTINGS)[number][0]) => void;
  onMove: (to: DishAt) => void;
  onAgain: () => void;
}) {
  const hot = feel(bench.tempC);
  const onPlate = bench.dishAt === "hotplate";
  const heating = onPlate && bench.plate !== "off";
  const min = Math.floor(bench.heatedSinceWeighing / 60);
  const sec = Math.floor(bench.heatedSinceWeighing % 60);
  const again = bench.rows.dryG.length > 0;
  const status = can.heat || heating || hot !== "cool" ? (heating ? (bench.liquidML > 0 ? (bench.tempC > 80 ? "Boiling" : "Warming up") : again ? `Heating: ${min}:${String(sec).padStart(2, "0")} of ${HEAT_AGAIN_S / 60}:00${bench.heatedSinceWeighing >= HEAT_AGAIN_S ? ". Turn it off" : ""}` : "It looks dry. Turn it off") : looksDry(bench) && hot !== "cool" ? `The dish is ${hot}${onPlate ? "" : ". Let it cool"}` : bench.dishAt === "mat" && hot !== "cool" ? `The dish is ${hot}` : null) : null;
  if (!can.scoop && !can.squeeze && !can.heat && !can.move && !can.again && !status) return null;
  return (
    <div className="rounded-xl bg-white/92 px-3 py-2.5 text-center shadow-lg ring-1 ring-slate-200" data-testid="live-controls" data-lab-overlay>
      {status && (
        <p className="mb-2 text-sm font-semibold text-slate-900" role="status" data-testid="heat-status">
          {status}
          {fast && <span className="ml-2 font-medium text-slate-600">(time runs 10× faster)</span>}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {can.scoop && (
          <>
            <button type="button" onClick={onScoop} className={primaryButtonClass} data-testid="add-scoop">
              Add a scoop
            </button>
            <button type="button" onClick={onUnscoop} disabled={bench.scoops === 0} className={smallSecondaryButtonClass} data-testid="take-scoop">
              Tip one back
            </button>
          </>
        )}
        {can.squeeze && (
          <>
            <Hold onPress={onSqueeze} />
            <span className="text-sm text-slate-700 tabular-nums" data-testid="squeezes">
              {squeezes(bench)} squeeze{squeezes(bench) === 1 ? "" : "s"}
            </span>
          </>
        )}
        {can.heat && (
          <div className="flex items-center gap-1.5" role="group" aria-label="Hot plate">
            <span className="text-sm font-semibold text-slate-800">Hot plate</span>
            {SETTINGS.map(([s, name]) => (
              <button
                key={s}
                type="button"
                aria-pressed={bench.plate === s}
                onClick={() => onHeat(s)}
                className={`min-h-10 rounded-lg px-3 text-sm font-semibold ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 max-sm:px-2.5 ${bench.plate === s ? (s === "off" ? "bg-slate-700 text-white ring-slate-700" : "bg-[#b93815] text-white ring-[#b93815]") : "bg-white text-slate-800 ring-slate-400 hover:bg-slate-50"}`}
                data-testid={`plate-${s}`}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {can.move && (
          <button type="button" onClick={() => onMove(can.move!)} className={primaryButtonClass} data-testid="move-dish">
            {hot === "cool" ? "Move the dish to" : "With the tongs: dish to"} {PLACE[can.move]}
          </button>
        )}
        {can.again && (
          <button type="button" onClick={onAgain} className={smallSecondaryButtonClass} data-testid="start-over">
            Start over
          </button>
        )}
      </div>
    </div>
  );
}

/** Squeeze once with a click; hold to keep squeezing. */
function Hold({ onPress }: { onPress: () => boolean }) {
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
    if (press.current()) timer.current = window.setTimeout(repeat, 380);
  };
  return (
    <button
      type="button"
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
      className={`${primaryButtonClass} touch-manipulation select-none`}
      data-testid="squeeze"
    >
      Squeeze acid <span className="font-normal opacity-90">(or hold)</span>
    </button>
  );
}
