import * as THREE from "three";

// Moves Salty's geometry (build.ts) out of a Web Worker: three.js objects
// can't be posted, so each geometry goes as its plain arrays, which are
// transferred, not copied. Attributes shared by two geometries (the fur
// shells reuse the skin's) go once and come back shared. Vectors and colors
// go as numbers; functions are left behind. Anything else is refused, so a
// change to the builder can't silently lose part of him (the caller then
// builds on the page instead).

type Attr = { array: THREE.TypedArray; itemSize: number; normalized: boolean };
type PackedGeometry = {
  attributes: Record<string, number>;
  morph: Record<string, number[]>;
  morphRelative: boolean;
  index: number | null;
  groups: { start: number; count: number; materialIndex?: number }[];
  drawRange: { start: number; count: number };
  sphere: [number, number, number, number] | null;
  box: [number, number, number, number, number, number] | null;
};
type Node =
  | null
  | number
  | string
  | boolean
  | Node[]
  | { $geo: PackedGeometry }
  | { $v3: [number, number, number] }
  | { $v2: [number, number] }
  | { $color: [number, number, number] }
  | { $obj: Record<string, Node> };
export type Packed = { attrs: Attr[]; root: Node };

export function pack(value: unknown): { packed: Packed; transfer: ArrayBuffer[] } {
  const attrs: Attr[] = [];
  const ids = new Map<THREE.BufferAttribute, number>();
  const buffers = new Set<ArrayBuffer>();
  const attr = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    if (!(a instanceof THREE.BufferAttribute)) throw new Error("Interleaved attributes can't be packed");
    let id = ids.get(a);
    if (id === undefined) {
      id = attrs.length;
      ids.set(a, id);
      attrs.push({ array: a.array, itemSize: a.itemSize, normalized: a.normalized });
      if (a.array.buffer instanceof ArrayBuffer) buffers.add(a.array.buffer);
    }
    return id;
  };
  const walk = (v: unknown, path: string): Node | undefined => {
    if (v === null || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
    if (v === undefined || typeof v === "function") return undefined;
    if (v instanceof THREE.BufferGeometry) {
      const g = v;
      const morph: Record<string, number[]> = {};
      for (const [name, list] of Object.entries(g.morphAttributes) as [string, (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[]][]) morph[name] = list.map(attr);
      const s = g.boundingSphere;
      const b = g.boundingBox;
      return {
        $geo: {
          attributes: Object.fromEntries(Object.entries(g.attributes as Record<string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute>).map(([name, a]) => [name, attr(a)])),
          morph,
          morphRelative: g.morphTargetsRelative,
          index: g.index ? attr(g.index) : null,
          groups: g.groups.map((x) => ({ ...x })),
          drawRange: { ...g.drawRange },
          sphere: s ? [s.center.x, s.center.y, s.center.z, s.radius] : null,
          box: b ? [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z] : null,
        },
      };
    }
    if (v instanceof THREE.Vector3) return { $v3: [v.x, v.y, v.z] };
    if (v instanceof THREE.Vector2) return { $v2: [v.x, v.y] };
    if (v instanceof THREE.Color) return { $color: [v.r, v.g, v.b] };
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`) ?? null);
    if (Object.getPrototypeOf(v) === Object.prototype) {
      const out: Record<string, Node> = {};
      for (const [k, x] of Object.entries(v)) {
        const n = walk(x, `${path}.${k}`);
        if (n !== undefined) out[k] = n;
      }
      return { $obj: out };
    }
    throw new Error(`Can't pack ${path}: ${(v as object).constructor?.name ?? typeof v}`);
  };
  const root = walk(value, "geometry") ?? null;
  return { packed: { attrs, root }, transfer: [...buffers] };
}

export function unpack<T>(packed: Packed): T {
  const made = packed.attrs.map((a) => new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
  const walk = (n: Node): unknown => {
    if (n === null || typeof n !== "object") return n;
    if (Array.isArray(n)) return n.map(walk);
    if ("$v3" in n) return new THREE.Vector3(...n.$v3);
    if ("$v2" in n) return new THREE.Vector2(...n.$v2);
    if ("$color" in n) return new THREE.Color(...n.$color);
    if ("$obj" in n) return Object.fromEntries(Object.entries(n.$obj).map(([k, x]) => [k, walk(x)]));
    const p = n.$geo;
    const g = new THREE.BufferGeometry();
    for (const [name, id] of Object.entries(p.attributes)) g.setAttribute(name, made[id]);
    for (const [name, list] of Object.entries(p.morph)) (g.morphAttributes as Record<string, THREE.BufferAttribute[]>)[name] = list.map((id) => made[id]);
    g.morphTargetsRelative = p.morphRelative;
    if (p.index !== null) g.setIndex(made[p.index]);
    for (const x of p.groups) g.addGroup(x.start, x.count, x.materialIndex);
    g.setDrawRange(p.drawRange.start, p.drawRange.count);
    if (p.sphere) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(p.sphere[0], p.sphere[1], p.sphere[2]), p.sphere[3]);
    if (p.box) g.boundingBox = new THREE.Box3(new THREE.Vector3(p.box[0], p.box[1], p.box[2]), new THREE.Vector3(p.box[3], p.box[4], p.box[5]));
    return g;
  };
  return walk(packed.root) as T;
}
