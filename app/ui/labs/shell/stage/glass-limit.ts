import * as THREE from "three";

// Real glass shows what's behind it, bent. For that, three.js first draws the
// whole lab into a picture of its own, the size of the screen, every frame:
// about a third of the work on High. While the view is still, only the part
// round the glass is drawn again. The rest stays from the last whole picture:
// the glass only uses it in a blur of the entire room, along its edges.

/** A part of the screen, 0 to 1 from the lower left. */
export type Area = { x0: number; y0: number; x1: number; y1: number };

/** Room round the glass for what it bends into view from beside it, and what its roughness blurs in (a share of the screen's height). */
const MARGIN = 0.08;

const isGlass = (o: THREE.Object3D): o is THREE.Mesh => {
  const m = (o as THREE.Mesh).material;
  return (o as THREE.Mesh).isMesh && (Array.isArray(m) ? m : [m]).some((x) => ((x as THREE.MeshPhysicalMaterial).transmission ?? 0) > 0);
};

const corner = new THREE.Vector3();
const toScreen = new THREE.Matrix4();
const inverse = new THREE.Matrix4();

/** Where on the screen the glass in view is, with room round it. Null: all of it may be needed. */
export function glassArea(scene: THREE.Object3D, camera: THREE.PerspectiveCamera): Area | null {
  camera.updateWorldMatrix(true, false);
  toScreen.multiplyMatrices(camera.projectionMatrix, inverse.copy(camera.matrixWorld).invert());
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let whole = false;
  scene.traverseVisible((o) => {
    if (whole || !isGlass(o) || !o.layers.test(camera.layers)) return;
    // Bent by bones, or many in one: its own box doesn't say where it is.
    if (o.constructor !== THREE.Mesh) return void (whole = true);
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const { min, max } = o.geometry.boundingBox!;
    o.updateWorldMatrix(true, false);
    let ax = Infinity;
    let ay = Infinity;
    let bx = -Infinity;
    let by = -Infinity;
    let behind = 0;
    for (let i = 0; i < 8; i += 1) {
      corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(o.matrixWorld);
      const e = toScreen.elements;
      const w = e[3] * corner.x + e[7] * corner.y + e[11] * corner.z + e[15];
      if (w <= camera.near) {
        behind += 1;
        continue;
      }
      corner.applyMatrix4(toScreen);
      ax = Math.min(ax, corner.x);
      bx = Math.max(bx, corner.x);
      ay = Math.min(ay, corner.y);
      by = Math.max(by, corner.y);
    }
    if (behind === 8) return;
    if (behind > 0) return void (whole = true);
    if (bx < -1 || ax > 1 || by < -1 || ay > 1) return;
    x0 = Math.min(x0, ax);
    x1 = Math.max(x1, bx);
    y0 = Math.min(y0, ay);
    y1 = Math.max(y1, by);
  });
  if (whole || x1 < x0) return null;
  const my = MARGIN;
  const mx = MARGIN / camera.aspect;
  const on = (v: number) => Math.min(1, Math.max(0, v));
  return { x0: on((x0 + 1) / 2 - mx), y0: on((y0 + 1) / 2 - my), x1: on((x1 + 1) / 2 + mx), y1: on((y1 + 1) / 2 + my) };
}

/** three.js's own picture of what's behind the glass (it makes it privately): the only one of the lab with smaller copies of itself. */
const isBehindGlass = (t: THREE.WebGLRenderTarget) =>
  lighter.has(t) ||
  (t.texture.generateMipmaps && t.texture.minFilter === THREE.LinearMipmapLinearFilter && t.samples >= 4 && !(t as { isWebGLCubeRenderTarget?: boolean }).isWebGLCubeRenderTarget);

/**
 * That picture, made with 2 samples for each dot instead of three.js's 4. The
 * lab is copied into it with its edges already smooth (draw-once.ts): only the
 * far side of the glass is still drawn there.
 */
const lighter = new WeakSet<THREE.WebGLRenderTarget>();
function lighten(t: THREE.WebGLRenderTarget) {
  if (lighter.has(t)) return;
  lighter.add(t);
  t.samples = 2;
  t.dispose(); // made again, lighter, now that it's drawn into
}

/** The whole picture again after this many frames, for what has changed in the rest of the room. */
export const WHOLE_EVERY = 60;
/** How far the view may drift (a share of the screen, roughly) before the rest of the picture is out of date. */
const STILL = 0.002;

/** Limits that picture to the glass while the view is still. Returns what undoes it. */
export function limitGlass(gl: THREE.WebGLRenderer, scene: THREE.Object3D, camera: () => THREE.PerspectiveCamera) {
  const set = gl.setRenderTarget;
  const view = new THREE.Matrix4();
  const last = { target: null as unknown, width: 0, height: 0, view: new THREE.Matrix4(), frames: 0 };
  const stillThere = (target: THREE.WebGLRenderTarget) =>
    last.target === target && last.width === target.width && last.height === target.height && last.frames < WHOLE_EVERY && view.elements.every((v, i) => Math.abs(v - last.view.elements[i]) < STILL);
  gl.setRenderTarget = function (target, ...rest) {
    if (target && !Array.isArray(target.texture) && isBehindGlass(target as THREE.WebGLRenderTarget)) {
      const t = target as THREE.WebGLRenderTarget;
      lighten(t);
      const cam = camera();
      cam.updateWorldMatrix(true, false);
      view.copy(cam.matrixWorld).invert().premultiply(cam.projectionMatrix);
      const a = stillThere(t) ? glassArea(scene, cam) : null;
      t.scissorTest = a !== null;
      if (a) {
        const x = Math.floor(a.x0 * t.width);
        const y = Math.floor(a.y0 * t.height);
        t.scissor.set(x, y, Math.ceil(a.x1 * t.width) - x, Math.ceil(a.y1 * t.height) - y);
        last.frames += 1;
      } else {
        Object.assign(last, { target: t, width: t.width, height: t.height, frames: 0 });
        last.view.copy(view);
      }
    }
    return set.call(this, target, ...rest);
  };
  return () => {
    gl.setRenderTarget = set;
  };
}
