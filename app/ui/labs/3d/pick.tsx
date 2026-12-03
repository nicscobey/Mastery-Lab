"use client";

import { Html } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";

// The things in the lab the student can click (the burette, the flask, the
// computer, the bottles, the goggles, the radio, Salty). Each gets the same
// treatment: a pointer cursor and a soft glow round its outline on hover, and
// a small label above it saying what it is and what clicking does. Tab moves
// a keyboard focus from one to the next (the same glow, in blue, with the
// same label), and Enter clicks it.
//
// The page says what each one is called and does (picks.setItems); the 3D
// objects only say which one they are (usePick). One lab per page, so one
// store.

export type PickItem = { label: string; activate: () => void };
type PickState = { hovered: string | null; focused: string | null };
type Lit = "hover" | "focus" | null;

function createPickStore() {
  let state: PickState = { hovered: null, focused: null };
  let items: Record<string, PickItem> = {};
  let labels = "";
  const objects = new Map<string, THREE.Object3D>();
  const onScreen = new Set<string>();
  const listeners = new Set<() => void>();
  const set = (patch: Partial<PickState>) => {
    const next = { ...state, ...patch };
    if (next.hovered === state.hovered && next.focused === state.focused) return;
    state = next;
    listeners.forEach((l) => l());
  };
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** What each object is called and does, in Tab order (only those available now). */
    setItems(next: Record<string, PickItem>) {
      items = next;
      const now = Object.entries(next)
        .map(([id, i]) => `${id}=${i.label}`)
        .join("|");
      if (now === labels) return;
      labels = now;
      // A label changed (the radio's channel), or an object came or went.
      if (state.focused && !next[state.focused]) state = { ...state, focused: null };
      listeners.forEach((l) => l());
    },
    item: (id: string): PickItem | undefined => items[id],
    hover: (id: string) => set({ hovered: id }),
    unhover: (id: string) => {
      if (state.hovered === id) set({ hovered: null });
    },
    focus: (id: string | null) => set({ focused: id }),
    activate: (id: string) => items[id]?.activate(),
    register(id: string, object: THREE.Object3D) {
      objects.set(id, object);
      return () => {
        if (objects.get(id) === object) objects.delete(id);
      };
    },
    /** The object's gone (put on, or out of the lab): no longer hovered or focused. */
    release(id: string) {
      if (state.hovered === id) document.body.style.cursor = "";
      set({ hovered: state.hovered === id ? null : state.hovered, focused: state.focused === id ? null : state.focused });
    },
    objects,
    onScreen,
    /** What Tab moves through: available, in the lab, and in view. */
    tabbable: () => Object.keys(items).filter((id) => objects.has(id) && onScreen.has(id)),
  };
}

export const picks = createPickStore();

const litOf = (id: string): Lit => {
  // Not clickable just now (the burette, from its own close-up): no glow.
  if (!picks.item(id)) return null;
  const s = picks.getState();
  return s.hovered === id ? "hover" : s.focused === id ? "focus" : null;
};

/**
 * Makes `target` (the object's group) one of the lab's clickable things:
 * spread the returned handlers on the mesh or group that takes the clicks.
 */
export function usePick(id: string, target: React.RefObject<THREE.Object3D | null>) {
  const lit = useSyncExternalStore(
    picks.subscribe,
    () => litOf(id),
    () => null,
  );
  // Every render: the object may have been mounted afresh, or taken away (the goggles, once on).
  useEffect(() => {
    const o = target.current;
    if (!o) return picks.release(id);
    return picks.register(id, o);
  });
  useEffect(() => () => picks.release(id), [id]);
  useEffect(() => {
    const o = target.current;
    return o && lit ? addGlow(o, lit) : undefined;
  }, [lit, target]);
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      picks.hover(id);
      if (picks.item(id)) document.body.style.cursor = "pointer";
    },
    onPointerOut: () => {
      document.body.style.cursor = "";
      picks.unhover(id);
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.delta > 5) return; // a drag to look around, not a click
      picks.activate(id);
    },
  };
}

// ---------------------------------------------------------------- the glow

/** The canvas size in CSS pixels (the glow's width is in pixels, whatever the distance). */
const RESOLUTION = { value: new THREE.Vector2(1280, 800) };

/**
 * A shell drawn just outside the object's outline: its back faces, pushed
 * out along the normals in screen space by `width` pixels. Two of them (a
 * narrow bright one and a wide faint one) make a soft edge.
 */
function shellMaterial(color: string, width: number, opacity: number) {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.BackSide, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowWidth = { value: width };
    shader.uniforms.uGlowRes = RESOLUTION;
    shader.vertexShader =
      "uniform float uGlowWidth;\nuniform vec2 uGlowRes;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec2 glowDir = (projectionMatrix * vec4(normalize(normalMatrix * normal), 0.0)).xy;
        float glowLen = length(glowDir);
        if (glowLen > 1e-6) gl_Position.xy += glowDir / glowLen * uGlowWidth * gl_Position.w * 2.0 / uGlowRes;`,
      );
  };
  m.customProgramCacheKey = () => "lab-glow";
  return m;
}
const SHELLS: Record<"hover" | "focus", THREE.MeshBasicMaterial[]> = {
  hover: [shellMaterial("#ffffff", 2.5, 0.85), shellMaterial("#cfe8ff", 7, 0.3)],
  focus: [shellMaterial("#2f8cff", 3.5, 0.95), shellMaterial("#7cc0ff", 8, 0.4)],
};
/**
 * The object's own shape in the depth buffer, drawn just before the shells:
 * so a glass object gets a glow round its edge, not its whole back seen
 * through it.
 */
const masks = new Map<THREE.Side, THREE.MeshBasicMaterial>();
function maskFor(side: THREE.Side) {
  let m = masks.get(side);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, side });
    masks.set(side, m);
  }
  return m;
}

const noRaycast = () => {};

function addGlow(root: THREE.Object3D, lit: "hover" | "focus") {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.glow || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    const material = Array.isArray(m.material) ? m.material[0] : m.material;
    if (!material?.visible || !m.geometry.attributes.normal) return;
    meshes.push(m);
  });
  const added: THREE.Mesh[] = [];
  for (const m of meshes) {
    const material = Array.isArray(m.material) ? m.material[0] : m.material;
    const parts = [new THREE.Mesh(m.geometry, maskFor(material.side)), ...SHELLS[lit].map((s) => new THREE.Mesh(m.geometry, s))];
    parts.forEach((p, i) => {
      p.userData.glow = true;
      p.raycast = noRaycast;
      p.renderOrder = i === 0 ? 998 : 999;
      p.layers.mask = m.layers.mask;
      m.add(p);
      added.push(p);
    });
  }
  return () => added.forEach((p) => p.removeFromParent());
}

// ---------------------------------------------------------------- the label

const box = new THREE.Box3();
const center = new THREE.Vector3();
const ndc = new THREE.Vector3();

/** The label over the hovered (or focused) object; also keeps track of which objects are in view, for Tab. */
export function PickLabel() {
  const id = useSyncExternalStore(
    picks.subscribe,
    () => picks.getState().hovered ?? picks.getState().focused,
    () => null,
  );
  const lit = useSyncExternalStore(
    picks.subscribe,
    () => (id ? litOf(id) : null),
    () => null,
  );
  // The label text (the radio's changes with its channel), from the store.
  const labels = useSyncExternalStore(
    picks.subscribe,
    () => (id ? (picks.item(id)?.label ?? null) : null),
    () => null,
  );
  const group = useRef<THREE.Group>(null);
  const size = useThree((s) => s.size);
  const camera = useThree((s) => s.camera);
  const frame = useRef(0);
  useFrame(() => {
    RESOLUTION.value.set(size.width, size.height);
    if (frame.current++ % 10 === 0) {
      picks.onScreen.clear();
      for (const [key, o] of picks.objects) {
        if (!o.visible) continue;
        box.setFromObject(o).getCenter(center);
        ndc.copy(center).project(camera);
        if (ndc.z < 1 && Math.abs(ndc.x) < 0.95 && Math.abs(ndc.y) < 0.95) picks.onScreen.add(key);
      }
    }
    const o = id ? picks.objects.get(id) : undefined;
    if (o && group.current) {
      // Just above the object (above the middle of a tall one, like the burette, so it stays in view).
      box.setFromObject(o).getCenter(center);
      group.current.position.set(center.x, Math.min(box.max.y + 0.02, center.y + 0.25), center.z);
    }
  });
  return (
    <group ref={group}>
      {labels && (
        <Html center zIndexRange={[25, 21]} pointerEvents="none">
          <span
            className={`block -translate-y-full rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap shadow-lg ${lit === "focus" ? "bg-brand-700 text-white ring-2 ring-sky-300" : "bg-slate-900/85 text-white"}`}
            data-testid="pick-label"
          >
            {labels}
          </span>
        </Html>
      )}
    </group>
  );
}
