import * as THREE from "three";
import type { ControlSpec } from "@/lib/labs/core/controls";
import { FLASK_OUTER, FLASK_RIM_Y } from "../../titration/geometry";
import { GRIP } from "../../shell/hands/hand-pose";
import { latheDistance } from "../../shell/hands/fit";
import { ALL_ROUND, type FittedGrip } from "../../shell/hands/grips";
import type { Equipment } from "../types";

// The 250 mL Erlenmeyer flask (model.tsx). Origin at the center of its base
// (it stands on the tile, under the burette, once its sample is in).

/** The neck, where the hand holds it to swirl (above its base). */
export const FLASK_NECK_Y = 0.128;

/**
 * `flask.power`, swirling: the right hand round the neck, fitted with the
 * hand square to the student, then turned about the flask's axis (the neck
 * and cone are round, so the fit holds) so the hand comes in from the right
 * and the arm stays out of the flask view.
 */
const APPROACH = 0.65;
const turned = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), APPROACH);
export const FLASK_POWER: FittedGrip = {
  tool: "flask",
  family: "power",
  side: "right",
  pose: GRIP,
  holdCurl: 1,
  turn: ALL_ROUND,
  place: { kind: "on", anchor: new THREE.Vector3(0, FLASK_NECK_Y, 0), offset: new THREE.Vector3(0.1059, -0.01806, 0.02711), fingers: turned(0.12, -0.18, -0.993), back: turned(0.993, 0, 0.12) },
};

/** Swirling: on or off, the right hand on the neck. */
export const SWIRL: ControlSpec = {
  id: "swirl",
  name: "Swirl the flask",
  hand: "right",
  kind: { toggle: true },
  keys: [{ key: "Space or S", does: "Start or stop swirling the flask" }],
};

/** The flask as a closed solid (the hand stays out of its mouth too). */
const SOLID: [number, number][] = [...FLASK_OUTER, [0, FLASK_RIM_Y]];

export const FLASK_EQUIPMENT: Equipment = {
  id: "flask",
  name: "Flask",
  grips: [FLASK_POWER],
  /** Its mouth: where the burette's tip and the dropper aim, and the pipette delivers. */
  ports: { mouth: new THREE.Vector3(0, FLASK_RIM_Y, 0) },
  controls: [SWIRL],
  verbs: ["read"],
  solid: (p) => latheDistance(p, SOLID),
  keyboard: "Look closely at the flask",
};
