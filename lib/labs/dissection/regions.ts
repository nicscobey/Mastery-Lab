import { listed, partsIn, type BoneList } from "./bones";
import { fitted } from "./fit";
import { PLACED } from "./placed";
import type { Region } from "./region";
import { ABS } from "./regions/abs";
import { ARM } from "./regions/arm";
import { ARM_BONES } from "./regions/arm-bones";
import { FOREARM } from "./regions/forearm";
import { LEG } from "./regions/leg";
import { LEG_BONES } from "./regions/leg-bones";
import { SKULL_BONES } from "./regions/skull-bones";
import { THIGH } from "./regions/thigh";
import { TRUNK_BONES } from "./regions/trunk-bones";

/** Every region, as it is on the male body, in the order they're offered. */
export const REGIONS: readonly Region[] = [ABS, ARM, FOREARM, THIGH, LEG, ARM_BONES, LEG_BONES, TRUNK_BONES, SKULL_BONES];

export type Sex = "male" | "female";
/** The regions on each body: the same names and layers, each with its own shape and its own models. */
export const REGIONS_OF: Record<Sex, readonly Region[]> = { male: REGIONS, female: REGIONS.map(fitted) };
/** Each body on the table: its model, how its arms lie, and where its cloths are (tissue.ts: the hips' lower and upper edge and half their width; the same for the chest, or none). */
export const BODIES = {
  male: { file: "cadaver", lies: PLACED.male, hips: [-0.066, 0.084, 0.083], chest: [0, 0, 0], part: [-0.036, -0.009, -0.038] },
  female: { file: "cadaver-f", lies: PLACED.female, hips: [-0.022, 0.066, 0.104], chest: [0.196, 0.268, 0.05], part: [0.002, 0.029, 0.0045] },
} as const;
export type OnTable = (typeof BODIES)[Sex];
const made = new Map<string, Region>();
/** A region as a class has it: with only what's on its bone list. No list is the lab's first version (bones.ts). Muscles have no lists yet. */
export function regionOn(sex: Sex, id: string, list: BoneList | null): Region {
  const full = REGIONS_OF[sex].find((r) => r.id === id) ?? REGIONS_OF[sex][0];
  if (!full.set) return full;
  // The same one each time, so the page doesn't draw it again.
  const key = JSON.stringify([sex, full.id, list && [list.list, list.add, list.drop]]), had = made.get(key);
  if (had) return had;
  const r: Region = { ...listed(full, list), ...(list && { more: REGIONS.filter((x) => x.set && x.id !== full.id).flatMap((x) => partsIn(listed(x, list))) }) };
  if (made.size > 200) made.clear();
  made.set(key, r);
  return r;
}
export const regionsOn = (sex: Sex, list: BoneList | null): readonly Region[] => REGIONS.map((r) => regionOn(sex, r.id, list));
