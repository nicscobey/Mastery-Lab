"use client";

/**
 * The bottom of the lab screen, the same in every lab
 * (docs/labs/unified-lab-ux.md, "The shared lab screen"): Salty's bubble on
 * the left, the live controls in the middle (only what works right now),
 * Hand in on the right (once the work is complete). On a phone they stack:
 * Hand in, then the controls, above Salty's bubble. On wider screens the
 * controls sit in the middle when there's room, move over for the bubble when
 * there's less (they never cover its button), and go above it when there's none.
 */
export function BottomDock({ salty, controls, handIn }: { salty: React.ReactNode; controls: React.ReactNode; handIn: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-4 z-30 flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:flex-wrap-reverse sm:items-start sm:gap-3" data-testid="bottom-dock">
      <div className="min-w-0 sm:min-w-max sm:flex-[1_1_0]">{salty}</div>
      <div className="pointer-events-auto min-w-0 sm:min-w-max">{controls}</div>
      <div className="pointer-events-auto flex justify-end sm:min-w-max sm:flex-[1_1_0]">{handIn}</div>
    </div>
  );
}
