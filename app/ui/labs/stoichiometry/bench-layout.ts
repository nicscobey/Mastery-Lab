import * as THREE from "three";
import type { LabStep } from "@/lib/labs/stoichiometry/lesson";
import type { Bench, DishAt } from "@/lib/labs/stoichiometry/model";
import { BALANCE, onPanel } from "../equipment/balance/index";

// Where everything stands on the stoichiometry bench (bench top y = 0). No React.

export const SPOTS = {
  balance: new THREE.Vector3(-0.31, 0, -0.08),
  jar: new THREE.Vector3(-0.135, 0, -0.1),
  hotplate: new THREE.Vector3(0.07, 0, -0.1),
  acid: new THREE.Vector3(0.235, 0, -0.1),
  mat: new THREE.Vector3(0.0, 0, 0.13),
  goggles: new THREE.Vector3(-0.19, 0, 0.19),
  tongs: new THREE.Vector3(0.2, 0, 0.13),
};
/** The evaporating dish (its base at y = 0). */
export const DISH = { r: 0.046, foot: 0.019, h: 0.032 };
export const HOT_PLATE = { w: 0.17, d: 0.2, h: 0.066, top: 0.074, r: 0.066 };
export const MAT = { size: 0.13, h: 0.006 };
export const JAR = { r: 0.032, h: 0.085 };
export const ACID_BOTTLE = { r: 0.024, h: 0.1, tip: 0.142 };

const PAN = SPOTS.balance.clone().add(new THREE.Vector3(0, BALANCE.pan.top, BALANCE.pan.z));
/** Where the dish's base sits. */
export const DISH_SPOTS: Record<DishAt, THREE.Vector3> = {
  mat: SPOTS.mat.clone().setY(MAT.h),
  balance: PAN,
  hotplate: SPOTS.hotplate.clone().setY(HOT_PLATE.top),
};
/** Just past the balance's right-hand edge: the reading box goes here. */
export const BALANCE_RIGHT = SPOTS.balance.clone().add(onPanel(BALANCE.w / 2));

export type Mark = { at: THREE.Vector3; ring: { at: THREE.Vector3; r: number } | null };
const flat = (v: THREE.Vector3, y = 0.0015) => v.clone().setY(y);
const dishMark = (b: Bench): Mark => {
  const p = DISH_SPOTS[b.dishAt];
  return { at: p.clone().setY(p.y + DISH.h + 0.025), ring: b.dishAt === "mat" ? { at: flat(p, MAT.h + 0.001), r: DISH.r + 0.008 } : null };
};

/** The next thing to click, for the guided step the student is on. */
export function markFor(step: LabStep | undefined, b: Bench): Mark | null {
  if (!step) return null;
  if (step.id === "goggles") return { at: flat(SPOTS.goggles, 0.07), ring: { at: flat(SPOTS.goggles), r: 0.09 } };
  if (step.id === "carbonate") return { at: flat(SPOTS.jar, JAR.h + 0.04), ring: { at: flat(SPOTS.jar), r: JAR.r + 0.012 } };
  if (step.id === "acid" || step.id === "extra-acid") return { at: flat(SPOTS.acid, ACID_BOTTLE.tip + 0.02), ring: { at: flat(SPOTS.acid), r: ACID_BOTTLE.r + 0.012 } };
  if (step.id.startsWith("cool")) return b.dishAt === "hotplate" ? { at: flat(SPOTS.tongs, 0.035), ring: { at: flat(SPOTS.tongs), r: 0.075 } } : null;
  if (step.to && b.dishAt !== step.to) return dishMark(b);
  return null;
}
