import * as THREE from "three";
import type { Bench } from "@/lib/labs/density/model";
import { BALANCE } from "../equipment/balance/index";
import { BEAKER_250 } from "../equipment/beaker/index";
import { CYLINDER_100 } from "../equipment/graduated-cylinder/index";
import { SAMPLE_DISH } from "../equipment/sample-dish/index";
import { WASH_BOTTLE } from "../equipment/wash-bottle/index";
import { rodLength } from "../equipment/metal-sample/index";

// Where everything stands on the density bench (bench top y = 0), shared by
// the scene (density-canvas.tsx), the hands' actions (density-actions.ts) and
// their fit tests. No React.

export const SPOTS = {
  balance: new THREE.Vector3(-0.3, 0, -0.08),
  dish: new THREE.Vector3(-0.3, 0, 0.16),
  cylinder: new THREE.Vector3(0.04, 0, -0.02),
  beaker: new THREE.Vector3(0.19, 0, -0.13),
  washBottle: new THREE.Vector3(0.3, 0, -0.04),
  towel: new THREE.Vector3(0.18, 0, 0.16),
  goggles: new THREE.Vector3(-0.06, 0, 0.2),
  /** The weigh boat, off the balance: beside the cylinder. */
  carried: new THREE.Vector3(-0.08, 0, 0.06),
};
/** The wash bottle's turn about y (its nozzle toward the cylinder). */
export const WASH_BOTTLE_YAW = -0.9;
/** How the goggles lie: lens away from the student (as they're worn), turned a little. */
export const GOGGLES_YAW = Math.PI - 0.5;

/** The water in the beaker: it starts at 200 mL and gives what's poured from it. */
export const BEAKER_START_ML = 200;

/** The top of the balance's pan (where the boat sits), in the room. */
export const PAN_TOP = SPOTS.balance.clone().add(new THREE.Vector3(0, BALANCE.pan.top, BALANCE.pan.z));
/** The floor of the weigh boat, where a sample stands. */
const BOAT_FLOOR = 0.002;
/** The cylinder's mouth (the top of its glass), in the room. */
export const CYLINDER_MOUTH = SPOTS.cylinder.clone().setY(CYLINDER_100.topY);

/**
 * Where sample `i` stands (the center of its base): in the dish, in the
 * boat (on the pan, or carried beside the cylinder), on the cylinder's
 * floor, or on the towel. Every sample stands on its end.
 */
export function sampleSpot(bench: Bench, i: number): THREE.Vector3 {
  const s = bench.samples[i];
  const across = (i - 1) * 0.038;
  switch (s.at) {
    case "dish":
      return SPOTS.dish.clone().add(new THREE.Vector3(0, 0.002, across));
    case "balance":
      return PAN_TOP.clone().add(new THREE.Vector3(0, BOAT_FLOOR, 0));
    case "carried":
      return SPOTS.carried.clone().add(new THREE.Vector3(0, BOAT_FLOOR, 0));
    case "cylinder":
      return SPOTS.cylinder.clone().add(new THREE.Vector3(0, CYLINDER_100.floorY, 0));
    case "towel":
      return SPOTS.towel.clone().add(new THREE.Vector3(0, 0.001, across * 0.9));
  }
}

/** The tops of the things the hands take hold of (for the camera and Salty's targets). */
export const HEIGHTS = { beaker: BEAKER_250.h, washBottle: WASH_BOTTLE.h + WASH_BOTTLE.capH, dish: SAMPLE_DISH.h, cylinder: CYLINDER_100.topY };

/** The Tare key, in the room (on the balance's sloped front, right of the display). */
export const TARE_KEY = SPOTS.balance.clone().add(new THREE.Vector3(0.065, BALANCE.h - 0.004, BALANCE.d / 2 - 0.017));

/**
 * Where the arrow marking the next thing to click points, for guided step
 * `stepId` with the bench as it is (null: nothing to mark).
 */
export function markFor(stepId: string | null, bench: Bench): THREE.Vector3 | null {
  if (!stepId) return null;
  const n = Number(stepId.split("-").at(-1)) - 1;
  const kind = stepId.replace(/-\d+$/, "");
  const sampleTop = (i: number) => sampleSpot(bench, i).add(new THREE.Vector3(0, rodLength(bench.r.samples[i].volumeML) + 0.012, 0));
  switch (kind) {
    case "goggles":
      return bench.goggles ? null : SPOTS.goggles.clone().setY(0.07);
    case "tare":
      return bench.boat ? TARE_KEY.clone().setY(TARE_KEY.y + 0.02) : SPOTS.carried.clone().setY(0.03);
    case "mass":
      return bench.samples[n].at === "balance" ? PAN_TOP.clone().setY(PAN_TOP.y + 0.12) : sampleTop(n);
    case "empty":
      return bench.samples.some((s) => s.at === "cylinder") ? CYLINDER_MOUTH.clone().setY(CYLINDER_MOUTH.y + 0.02) : bench.samples[n - 1]?.wet ? sampleTop(n - 1) : null;
    case "fill":
      return SPOTS.beaker.clone().setY(HEIGHTS.beaker + 0.02);
    case "read-initial":
    case "read-final":
      return CYLINDER_MOUTH.clone().setY(CYLINDER_MOUTH.y + 0.02);
    case "slide":
      return sampleTop(n);
    default:
      return null;
  }
}
