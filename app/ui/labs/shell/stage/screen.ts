import * as THREE from "three";

/**
 * Where a point in the lab lands on the page (CSS px), seen from a camera;
 * null if it's behind the camera. The one on-screen check, for keeping the
 * task's object clear of the overlays and for whether Salty is in view.
 */
export function pagePoint(camera: THREE.Camera, at: THREE.Vector3, canvas: DOMRect, out: THREE.Vector3) {
  out.copy(at).project(camera);
  if (out.z > 1) return null;
  return { x: canvas.left + ((out.x + 1) / 2) * canvas.width, y: canvas.top + ((1 - out.y) / 2) * canvas.height };
}

/** Overlays the task's object must never be behind (Salty's bubble, the objective tracker): marked data-lab-overlay. */
export function overlayRects(dom: HTMLCanvasElement) {
  const lab = dom.closest("[data-testid=lab-3d]");
  return lab ? [...lab.querySelectorAll("[data-lab-overlay]")].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0) : [];
}
