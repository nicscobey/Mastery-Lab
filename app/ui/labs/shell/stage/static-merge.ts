import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Joins things that never move into as few pieces as the picture allows.
// Every piece is drawn several times a frame (shadows, the shadow under
// things, what's seen through glass, the picture itself), and handing each
// one to the graphics card costs time however small it is: the room's few
// hundred boxes cost more than anything else in a lab.
//
// Solid pieces that look the same (equal materials, equal shadows) and are in
// the same part of the room (the nearest `userData.region`) become one mesh.
// See-through pieces and glass stay separate, since the order they're drawn
// in shows; they're only moved out of their groups. The picture is the same.

/** Joined pieces are drawn after everything else solid, so what the bench hides isn't drawn first. */
export const STATIC_ORDER = 1;
/**
 * And those in no part of the room (its floor, walls and ceiling) last of
 * all: everything else stands in front of them. three.js goes by how far away
 * a thing's middle is, and the floor's is nearer than the bench that hides it.
 */
export const SHELL_ORDER = 3;

const SKIP = new Set(["uuid", "id", "name", "version", "userData", "type"]);

/** Two materials with the same signature draw the same. */
export function materialSignature(m: THREE.Material): string {
  const parts: string[] = [m.type, m.customProgramCacheKey()];
  const of = (v: unknown): string => {
    if (v === null || v === undefined) return "-";
    if (v instanceof THREE.Texture) return `tex:${v.id}`;
    if (v instanceof THREE.Color) return `c:${v.r},${v.g},${v.b}`;
    if (Array.isArray(v)) return `[${v.map(of).join()}]`;
    if (typeof v === "object") return "toArray" in v ? (v as THREE.Vector2).toArray().join() : JSON.stringify(v);
    return String(v);
  };
  for (const key of Object.keys(m).sort()) {
    if (SKIP.has(key)) continue;
    const v = (m as unknown as Record<string, unknown>)[key];
    if (typeof v === "function" || (key === "_listeners" || key === "__r3f")) continue;
    parts.push(`${key}=${of(v)}`);
  }
  return parts.join("|");
}

function regionOf(o: THREE.Object3D): string {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (typeof p.userData.region === "string") return p.userData.region;
  return "";
}

const seeThrough = (m: THREE.Material) => m.transparent || m.alphaToCoverage || ((m as THREE.MeshPhysicalMaterial).transmission ?? 0) > 0;

/** Its place in the room, indexed (so any two can be joined). */
function placed(mesh: THREE.Mesh): THREE.BufferGeometry {
  const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
  g.clearGroups();
  return g;
}

const itself = new THREE.Box3();

/**
 * Skipped unless its box is in view. three.js tests a ball round the object,
 * which for a long thin one (a glass shelf) is in view when the shelf isn't;
 * and one piece of glass "in view" means drawing the whole lab a second time.
 */
function cullByBox(mesh: THREE.Mesh, box: THREE.Box3) {
  mesh.intersectsFrustum = (frustum: THREE.Frustum) => frustum.intersectsBox(box);
}

/**
 * The meshes to draw instead of everything in `root` (which isn't itself in
 * the scene). `dispose` frees the joined geometry; the rest is still the source's.
 */
export function mergeStatic(root: THREE.Object3D): { meshes: THREE.Mesh[]; dispose: () => void } {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  const owned: THREE.BufferGeometry[] = [];
  const sets = new Map<string, THREE.Mesh[]>();
  const signatures = new Map<THREE.Material, string>();
  const keep = (mesh: THREE.Mesh) => {
    const m = mesh.clone(false);
    m.matrixAutoUpdate = false;
    m.matrix.copy(mesh.matrixWorld);
    m.matrixWorldNeedsUpdate = true;
    cullByBox(m, new THREE.Box3().setFromObject(mesh));
    meshes.push(m);
  };
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) {
      // It would silently go missing.
      if (o.type !== "Group") throw new Error(`Only meshes can be joined, not a ${o.type}: keep it outside`);
      return;
    }
    const material = mesh.material;
    // Mirrored pieces would turn inside out; anything with bones, morphs or several materials keeps its own mesh.
    if (Array.isArray(material) || seeThrough(material) || mesh.constructor !== THREE.Mesh || Object.keys(mesh.geometry.morphAttributes).length > 0 || mesh.matrixWorld.determinant() <= 0) {
      keep(mesh);
      return;
    }
    let signature = signatures.get(material);
    if (signature === undefined) signatures.set(material, (signature = materialSignature(material)));
    const key = [regionOf(mesh), mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, mesh.layers.mask, Object.keys(mesh.geometry.attributes).sort().join(), signature].join("\n");
    const set = sets.get(key);
    if (set) set.push(mesh);
    else sets.set(key, [mesh]);
  });
  for (const set of sets.values()) {
    const first = set[0];
    const parts = set.map(placed);
    const geometry = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    geometry.computeBoundingSphere();
    owned.push(geometry);
    const mesh = new THREE.Mesh(geometry, first.material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder + (regionOf(first) ? STATIC_ORDER : SHELL_ORDER);
    mesh.layers.mask = first.layers.mask;
    mesh.matrixAutoUpdate = false;
    cullByBox(mesh, itself.setFromBufferAttribute(geometry.attributes.position as THREE.BufferAttribute).clone());
    meshes.push(mesh);
  }
  return { meshes, dispose: () => owned.forEach((g) => g.dispose()) };
}
