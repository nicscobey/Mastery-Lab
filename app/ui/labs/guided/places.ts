import * as THREE from "three";

// Where the viewer stands on a guided lab's bench (bench top y = 0). Meters. No React.

/** A console with three displays, and a wide window over it that shows what's too small to see. */
export const VIEWER = {
  x: 0,
  z: -0.1,
  base: { w: 0.56, h: 0.05, d: 0.17 },
  /** The displays' sloped panel. */
  panel: { w: 0.52, h: 0.085, tilt: -0.72 },
  window: { w: 0.54, h: 0.31, middleY: 0.243 },
};
/** The middle of the window, in the room. */
export const MODEL_AT = new THREE.Vector3(VIEWER.x, VIEWER.window.middleY, VIEWER.z + 0.03);
/** On the bench in front. */
export const FRONT_Z = 0.16;
