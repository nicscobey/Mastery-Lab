import type * as THREE from "three";
import type { ControlSpec } from "@/lib/labs/core/controls";
import type { VerbId } from "@/lib/labs/core/verbs";
import type { FittedGrip } from "../shell/hands/grips";

// The equipment contract (docs/labs/lab-framework.md §8). Each piece is one
// folder: `model.tsx` (its one 3D model, drawn at rest and in the hand),
// `index.ts` (this declaration: no React, so tests read it) and README.md.

export type Equipment = {
  id: string;
  name: string;
  /** Its fitted grips (hands/grips.ts), one per grip family it's held with. */
  grips: FittedGrip[];
  /** Where things go in or out, in the tool's own space: other tools aim at these, never at fixed numbers. */
  ports: Record<string, THREE.Vector3>;
  /** Values the student holds (lib/labs/core/controls.ts). */
  controls: ControlSpec[];
  /** The verbs it's used with (lib/labs/core/verbs.ts). */
  verbs: VerbId[];
  /**
   * Signed distance from a point (tool space) to the solid tool (negative
   * inside), for the measured hand fit; null where the shape isn't a solid
   * (the goggles' thin frame: the fit measures how close the fingers come).
   */
  solid: ((p: THREE.Vector3) => number) | null;
  /** Its action menu for the keyboard and screen readers (the lab's Tab order names it this way). */
  keyboard: string;
};
