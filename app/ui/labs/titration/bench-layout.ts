import * as THREE from "three";
import type { IndicatorId } from "@/lib/labs/titration/indicators";
import { BURETTE_TOP, TILE_TOP } from "./geometry";

// Where the setup things stand on the bench (meters; bench top y = 0, the
// burette on x = z = 0). Shared by the props, the hands that carry them and
// the camera.

/** The NaOH and unknown HCl reagent bottles (base centers). */
export const NAOH_AT = new THREE.Vector3(-0.34, 0, -0.18);
export const HCL_AT = new THREE.Vector3(-0.47, 0, -0.29);

/** On the tile, under the burette tip. */
export const UNDER = new THREE.Vector3(0, TILE_TOP, 0);
/** Beside the stand, on the bench: the flask waits here until its sample is in; then the waste beaker does. */
export const ASIDE = new THREE.Vector3(-0.2, 0, 0.0);

/** The small filling funnel sits in the top of the burette while it's filled. */
export const FUNNEL = { y: BURETTE_TOP - 0.012, height: 0.05, rTop: 0.028 };
export const FUNNEL_TOP = FUNNEL.y + FUNNEL.height;

/** The waste beaker (250 mL): inner radius and floor height. */
export const BEAKER = { rInner: 0.0345, floor: 0.0025 };
/** Height of liquid in the waste beaker above its base, for a volume (mL). */
export const beakerLevel = (mL: number) => BEAKER.floor + (Math.max(0, mL) * 1e-6) / (Math.PI * BEAKER.rInner ** 2);

/** The rack of indicator dropper bottles, and where each bottle stands on it. */
export const INDICATOR_RACK = new THREE.Vector3(0.17, 0, 0.2);
export const BOTTLE_ORDER: IndicatorId[] = ["phenolphthalein", "bromothymol_blue", "methyl_orange"];
export const BOTTLE_SPACING = 0.042;
export const indicatorBottleAt = (id: IndicatorId) =>
  new THREE.Vector3(INDICATOR_RACK.x + (BOTTLE_ORDER.indexOf(id) - 1) * BOTTLE_SPACING, 0, INDICATOR_RACK.z);
