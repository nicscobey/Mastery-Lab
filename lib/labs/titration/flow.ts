import { DROP_ML } from "./constants";

// How fast the burette runs (moved here from app/ui/labs/titration/flow.tsx, so the
// pure model and golden runs use the same rate as the 3D page).

/** How far open the stopcock is (0 closed … 1 fully open) → mL per second. */
export function flowRate(open: number): number {
  if (open < 0.05) return 0;
  if (open < 0.4) {
    // Dropwise: from one drop every 2 s to 6 drops a second.
    const dropsPerSecond = 0.5 + ((open - 0.05) / 0.35) * 5.5;
    return dropsPerSecond * DROP_ML;
  }
  // A stream: 0.4 to 1.5 mL a second, like a real burette wide open (a full
  // burette empties in well under a minute).
  return 0.4 + ((open - 0.4) / 0.6) * 1.1;
}
