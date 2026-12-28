import { useEffect, useState } from "react";
import * as THREE from "three";

// A model made of named parts (demo/anatomy/pack.mjs makes the files). Every
// part is its own mesh, so it can be lit, faded, hidden, clicked or folded
// back by itself. Only what's on the table is downloaded: the body, and the
// region that's open.

export type Part = { id: string; key: string | null; name: string; sys: string; v: [number, number]; i: [number, number]; /** A key part: where it's seen from each side (sides.ts), and the side that shows it best. */ see?: ([number, number, number] | null)[]; best?: number };
export type Model = { parts: Part[]; geo: Map<string, THREE.BufferGeometry>; middle: Map<string, THREE.Vector3> };

async function load(url: string): Promise<Model> {
  const got = await fetch(url);
  if (!got.ok || !got.body) throw new Error(`No model at ${url}`);
  const all = await new Response(got.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const names = new DataView(all).getUint32(0, true);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, names))) as { step: number; grainAt?: number; endsAt?: number; armAt?: number; indexAt: number; parts: Part[] };
  const bin = all.slice(4 + names);
  const geo = new Map<string, THREE.BufferGeometry>();
  const middle = new Map<string, THREE.Vector3>();
  for (const p of info.parts) {
    const ints = new Int16Array(bin, p.v[0] * 6, p.v[1] * 3);
    const at = new Float32Array(ints.length);
    for (let k = 0; k < ints.length; k += 1) at[k] = ints[k] * info.step;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(at, 3));
    if (info.grainAt) {
      const grain = new Int16Array(bin, info.grainAt + p.v[0] * 4, p.v[1] * 2), two = new Float32Array(grain.length);
      for (let k = 0; k < two.length; k += 1) two[k] = grain[k] / (k % 2 ? 1000 : 10);
      g.setAttribute("grain", new THREE.BufferAttribute(two, 2));
    }
    if (info.endsAt) {
      const ends = new Int16Array(bin, info.endsAt + p.v[0] * 2, p.v[1]), one = new Float32Array(ends.length);
      for (let k = 0; k < one.length; k += 1) one[k] = ends[k] / 1000;
      g.setAttribute("ends", new THREE.BufferAttribute(one, 1));
    }
    if (info.armAt) {
      const arm = new Int16Array(bin, info.armAt + p.v[0] * 2, p.v[1]), one = new Float32Array(arm.length);
      for (let k = 0; k < one.length; k += 1) one[k] = arm[k] / 1000;
      g.setAttribute("arm", new THREE.BufferAttribute(one, 1));
    }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, info.indexAt + p.i[0] * 2, p.i[1]), 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    g.computeBoundingBox();
    geo.set(p.id, g);
    middle.set(p.id, g.boundingBox!.getCenter(new THREE.Vector3()));
  }
  for (const p of info.parts) p.see = p.see?.map((q) => q && [q[0] * info.step, q[1] * info.step, q[2] * info.step]);
  return { parts: info.parts, geo, middle };
}
const loading = new Map<string, Promise<Model>>();
/** The model at an address; null while it's on its way. A failed one is asked for again with `again`. */
export function useModelAt(url: string | null) {
  const [got, setGot] = useState<{ url: string; model: Model } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!url) return;
    let here = true;
    if (!loading.has(url)) loading.set(url, load(url));
    loading.get(url)!.then((m) => here && setGot({ url, model: m }), () => { loading.delete(url); if (here) setFailed(url); });
    return () => { here = false; };
  }, [url, tries]);
  return { model: got !== null && got.url === url ? got.model : null, failed: failed !== null && failed === url, again: () => { setFailed(null); setTries((n) => n + 1); } };
}
/** One of the dissection table's own models. */
export const useBodyModel = (name: string | null) => useModelAt(name && `/labs/dissection/${name}.bin`);
