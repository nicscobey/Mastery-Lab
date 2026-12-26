import * as THREE from "three";
import type { CameraGoal, OrbitLimits } from "../camera-rig";
import { PROJECTOR } from "./layout";
import { padPlaces } from "./pad";

// Where the student stands at the hologram table, the same in every lab: the
// whole table, or a closer look. It makes room for what's on the screen: the
// card at the right on a computer, the buttons at the bottom on a phone.

export type HologramView = "table" | "close";

/** The middle of the light, about where a hologram floats. */
const LIGHT = new THREE.Vector3(0, 0.29, PROJECTOR.z);
const NEAR_EDGE = padPlaces(1)[0];
export const TABLE_VIEW = { pos: new THREE.Vector3(0, 0.98, 2.02), target: new THREE.Vector3(0, 0.17, 0) };
const CLOSE = { pos: new THREE.Vector3(0, 0.76, 1.64), target: new THREE.Vector3(0, 0.215, 0) };
export const HOLOGRAM_LIMITS: Record<HologramView, OrbitLimits> = {
  table: { yaw: 1.1, pitchMin: -0.22, pitchMax: 0.5, zoomMin: 0.55, zoomMax: 1.35 },
  close: { yaw: 0.9, pitchMin: -0.25, pitchMax: 0.5, zoomMin: 0.6, zoomMax: 1.4 },
};

/** How far down the screen the pads' names come, by themselves: on a phone, and on a wider screen. */
const PADS_AT = 0.675;
const PADS_AT_WIDE = 0.8;
/** Where the buttons start (and, on a phone, Salty's bubble): they grow with what he says and what there is to press, and the table moves up out of their way. */
const dock = { top: Infinity, frame: 0 };
function dockTop(phone: boolean) {
  if (dock.frame++ % 12 === 0) {
    const tops = [...document.querySelectorAll(phone ? '[data-testid="live-controls"], [data-testid="bottom-dock"] [data-lab-overlay]' : '[data-testid="live-controls"]')].map((e) => e.getBoundingClientRect().top).filter((y) => y > 0);
    dock.top = tops.length ? Math.min(...tops) : Infinity;
  }
  return dock.top;
}

/** `card`: how much of the right side the lab's card takes, px. `half`: how far right of the middle there's something to see, m. */
export function hologramGoal(view: HologramView, card: number, half = 0.3): CameraGoal {
  const v = view === "close" ? CLOSE : TABLE_VIEW;
  const target = v.target.clone();
  const pos = v.pos.clone();
  if (typeof window !== "undefined") {
    const { innerWidth: w, innerHeight: h } = window;
    const perMeterAt = (p: THREE.Vector3) => h / 2 / Math.tan(THREE.MathUtils.degToRad(16)) / pos.distanceTo(p);
    // A narrow screen (a phone) steps back, so the whole hologram stays in view, and higher up, clear of the buttons.
    const narrow = Math.min(1.6, Math.max(1, 0.95 / (w / h)));
    pos.sub(target).multiplyScalar(narrow).add(target);
    if (w < 640) {
      const up = 0.075 + Math.min(0.27, Math.max(0, PADS_AT * h - dockTop(true)) / perMeterAt(NEAR_EDGE));
      pos.y -= up;
      target.y -= up;
    } else {
      // A small laptop or tablet: over to the left, so the card on the right doesn't cover the displays.
      const perMeter = perMeterAt(LIGHT);
      const over = Math.min(0.42, Math.max(0, w / 2 + half * perMeter - (w - card)) / perMeter);
      pos.x += over;
      target.x += over;
      // A short window, or a lot of buttons: the table a little higher, so the pads' names stay clear of them.
      const up = Math.max((Math.max(0, 760 - h) * 0.35) / perMeter, view === "close" ? 0 : Math.min(0.15, (PADS_AT_WIDE * h - dockTop(false)) / perMeter));
      pos.y -= up;
      target.y -= up;
    }
  }
  return { pos, target, focusRange: view === "close" ? 2.4 : 4 };
}
