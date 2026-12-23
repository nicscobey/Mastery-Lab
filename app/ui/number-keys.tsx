"use client";

import { smallSecondaryButtonClass } from "@/app/ui/form-styles";

// The keys a phone's number keyboard can be missing: the minus sign and
// "times ten to a power". Shown on touch screens only, under the box they
// type into, which keeps the cursor (and the keyboard) while they're tapped.

export function NumberKeys({ onSign, onPower }: { onSign: () => void; onPower: () => void }) {
  const stay = (e: React.SyntheticEvent) => e.preventDefault();
  return (
    <div className="hidden gap-2 pointer-coarse:flex" data-testid="number-keys">
      <button type="button" className={smallSecondaryButtonClass} aria-label="Change the sign" onMouseDown={stay} onClick={onSign} data-testid="number-key-sign">
        ±
      </button>
      <button type="button" className={smallSecondaryButtonClass} aria-label="Times ten to a power" onMouseDown={stay} onClick={onPower} data-testid="number-key-power">
        × 10ⁿ
      </button>
    </div>
  );
}
