import * as THREE from "three";
import { PIPETTE_HOLD } from "../../shell/hands/hand-pose";
import { latheDistance } from "../../shell/hands/fit";
import { ALL_ROUND, type FittedGrip } from "../../shell/hands/grips";
import type { Equipment } from "../types";

// The 25 mL volumetric pipette with its filler (model.tsx). Origin at its tip.

/** Its glass (model.tsx's profile, closed on the axis), and the filler bulb on top. */
const GLASS: [number, number][] = [[0, 0], [0.0012, 0], [0.0032, 0.03], [0.0034, 0.15], [0.011, 0.175], [0.011, 0.245], [0.0034, 0.27], [0.0034, 0.42], [0, 0.42]];
const FILLER = { at: new THREE.Vector3(0, 0.445, 0), r: 0.014 };

/**
 * `pipette.power`: held upright, palm facing left (hand-pose.ts,
 * PIPETTE_HOLD). Fitted: hand-fit.test.ts measures it against the pipette.
 */
export const PIPETTE_POWER: FittedGrip = {
  tool: "pipette",
  family: "power",
  side: "right",
  pose: PIPETTE_HOLD,
  holdCurl: 0.8,
  turn: ALL_ROUND,
  place: {
    kind: "held",
    hand: { fingers: new THREE.Vector3(-0.35, 0, -0.94), back: new THREE.Vector3(0.94, 0, -0.35) },
    offset: new THREE.Vector3(-0.018, -0.065, 0.35),
  },
};

/** `fill-to-mark` / `deliver` for this pipette: it holds 25.00 mL to its mark. */
export const PIPETTE = { volumeML: 25, markY: 0.33 };

export const PIPETTE_EQUIPMENT: Equipment = {
  id: "pipette",
  name: "25 mL pipette",
  grips: [PIPETTE_POWER],
  ports: { tip: new THREE.Vector3(0, 0, 0), mark: new THREE.Vector3(0, PIPETTE.markY, 0) },
  controls: [],
  verbs: ["pick-up", "put-down", "fill-to-mark", "deliver"],
  solid: (p) => Math.min(latheDistance(p, GLASS), p.distanceTo(FILLER.at) - FILLER.r),
  keyboard: "Pipette 25.00 mL of unknown HCl into the flask",
};
