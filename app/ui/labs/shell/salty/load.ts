import { useEffect, useState } from "react";
import * as THREE from "three";
import type { Quality } from "../stage/quality";
import { buildSaltyGeometry, type SaltyGeometry } from "./build";
import type { FurStyle } from "./fur";
import { unpack, type Packed } from "./pack";

// Salty's geometry is built once per visit, in a Web Worker, starting on the
// lab's start card (prepareSalty), so the page doesn't freeze while he's
// sculpted. If workers aren't available or one fails, he's built on the page
// as before. Each build counts as loading (three's DefaultLoadingManager),
// so the "Loading your lab" card waits for him like it waits for downloads.

const builds = new Map<string, Promise<SaltyGeometry>>();
const built = new Map<string, SaltyGeometry>();
/** Builds this visit: started, and where each finished (the browser tests check he's built once, in a worker). */
export const saltyBuilds = { count: 0, worker: 0, page: 0 };

const keyOf = (quality: Quality, furStyle: FurStyle) => `${quality}/${furStyle}`;
/** The loading-manager item for a build (lab-loading.tsx names it). */
export const SALTY_ITEM = "salty-geometry";

function onPage(quality: Quality, furStyle: FurStyle) {
  // A pause first, so the page can draw before the freeze.
  return new Promise<SaltyGeometry>((resolve, reject) =>
    setTimeout(() => {
      try {
        const geo = buildSaltyGeometry(quality, furStyle);
        saltyBuilds.page += 1;
        resolve(geo);
      } catch (err) {
        reject(err);
      }
    }, 0),
  );
}

function inWorker(quality: Quality, furStyle: FurStyle) {
  return new Promise<SaltyGeometry>((resolve, reject) => {
    const worker = new Worker(new URL("./build.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<{ ok: true; packed: Packed } | { ok: false; error: string }>) => {
      worker.terminate();
      if (e.data.ok) {
        saltyBuilds.worker += 1;
        resolve(unpack<SaltyGeometry>(e.data.packed));
      } else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || "Salty's worker failed"));
    };
    worker.postMessage({ quality, furStyle });
  });
}

/** Starts building Salty (once per quality and fur style); the start card calls it. */
export function prepareSalty(quality: Quality, furStyle: FurStyle): Promise<SaltyGeometry> {
  const key = keyOf(quality, furStyle);
  const existing = builds.get(key);
  if (existing) return existing;
  saltyBuilds.count += 1;
  const manager = THREE.DefaultLoadingManager;
  manager.itemStart(SALTY_ITEM);
  const useWorker = typeof Worker !== "undefined";
  const job = (useWorker ? inWorker(quality, furStyle).catch(() => onPage(quality, furStyle)) : onPage(quality, furStyle))
    .then((geo) => {
      built.set(key, geo);
      return geo;
    })
    .finally(() => manager.itemEnd(SALTY_ITEM));
  builds.set(key, job);
  return job;
}

/**
 * Which shape he comes in with: one that's been built for higher graphics (or
 * is being built) if there is one, so stepping down behind the loading card
 * doesn't mean waiting for him twice.
 */
export function openingShape(quality: Quality, furStyle: FurStyle): Quality {
  const upward: Quality[] = quality === "low" ? ["low", "medium", "high"] : quality === "medium" ? ["medium", "high"] : ["high"];
  return upward.find((q) => builds.has(keyOf(q, furStyle))) ?? quality;
}

/** Salty's geometry once it's built (null until then). */
export function useSaltyGeometry(quality: Quality, furStyle: FurStyle): SaltyGeometry | null {
  const key = keyOf(quality, furStyle);
  const [state, setState] = useState<{ key: string; geo: SaltyGeometry } | null>(() => {
    const geo = built.get(key);
    return geo ? { key, geo } : null;
  });
  useEffect(() => {
    let live = true;
    prepareSalty(quality, furStyle).then(
      (geo) => live && setState({ key, geo }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [key, quality, furStyle]);
  return state?.key === key ? state.geo : null;
}
