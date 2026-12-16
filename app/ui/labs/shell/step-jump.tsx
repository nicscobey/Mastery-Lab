"use client";

import { useId, useState } from "react";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";

/**
 * The test panel's jump to any step of the guided lab, past or future (the
 * same in every lab: docs/labs/unified-lab-ux.md, "Teachers"). `steps` by
 * name; `currentStep` is the one Salty's on (null outside guided mode).
 */
export function StepJump(props: { steps: string[]; currentStep: number | null; onJump: (index: number) => void }) {
  const ids = useId();
  const [picked, setPicked] = useState<number | null>(null);
  const target = picked ?? props.currentStep ?? 0;
  const jump = (i: number) => {
    setPicked(null);
    props.onJump(Math.max(0, Math.min(props.steps.length - 1, i)));
  };
  return (
    <div className="flex w-full flex-wrap items-end gap-2">
      <div className="min-w-64 flex-1">
        <label htmlFor={`${ids}-jump`} className="block font-medium text-slate-700">
          Jump to step
        </label>
        <select id={`${ids}-jump`} value={target} onChange={(e) => setPicked(Number(e.target.value))} className={`${inputClass} w-full`} data-testid="jump-select">
          {props.steps.map((name, i) => (
            <option key={i} value={i}>
              {i + 1}. {name}
              {i === props.currentStep ? " (now)" : ""}
            </option>
          ))}
        </select>
      </div>
      <button type="button" className={secondaryButtonClass} onClick={() => jump(target)} data-testid="jump-go">
        Jump
      </button>
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={props.currentStep === null || props.currentStep <= 0}
        onClick={() => jump((props.currentStep ?? 0) - 1)}
        data-testid="jump-back"
      >
        ◀ Previous step
      </button>
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={props.currentStep === null || props.currentStep >= props.steps.length - 1}
        onClick={() => jump((props.currentStep ?? 0) + 1)}
        data-testid="jump-next"
      >
        Next step ▶
      </button>
    </div>
  );
}
