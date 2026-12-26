import { SOLUTIONS, elementOf, type ElementId } from "@/lib/labs/metals/chem";
import type { StageAction } from "@/lib/labs/metals/stage";
import type { Target } from "../guided/kit";
import type { PickItem } from "../shell/pick";
import { at, beakerX, itemX } from "./places";
import { beakersOut, itemsOut, type MetalsApi } from "./scene";

// What can be clicked on this bench, and where Salty points. The redox lab
// uses the same bench.

const dipText = (id: ElementId) => (elementOf(id).kind === "halogen" ? `Add ${elementOf(id).name}` : `Put in the ${elementOf(id).name} strip`);
export function picksFor(api: MetalsApi, act: (a: StageAction) => void): Record<string, PickItem> {
  const items: Record<string, PickItem> = {};
  if (api.locked) return items;
  if (!api.guided || api.need) for (const id of itemsOut(api)) items[id] = { label: dipText(id), activate: () => act({ type: "dip", id }) };
  for (const id of beakersOut(api)) if (id !== api.bench.stage.solution) items[id] = { label: `Use the ${SOLUTIONS[id].name} beaker`, activate: () => act({ type: "beaker", id }) };
  return items;
}
export function targetsFor(api: MetalsApi): Record<string, Target> {
  const [items, beakers] = [itemsOut(api), beakersOut(api)];
  return {
    ...Object.fromEntries(beakers.map((id, i) => [id, { at: at(beakerX(i, beakers.length)).setY(0.045), top: 0.12, ring: 0.044 }])),
    ...Object.fromEntries(items.map((id, i) => [id, { at: at(itemX(i, items.length, beakers.length)).setY(0.05), top: elementOf(id).kind === "halogen" ? 0.13 : 0.115, ring: 0.032 }])),
  };
}
