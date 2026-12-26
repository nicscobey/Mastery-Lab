import { SOLUTIONS, elementOf, type ElementId } from "@/lib/labs/metals/chem";
import type { StageAction } from "@/lib/labs/metals/stage";
import type { Target } from "../guided/kit";
import type { PickItem } from "../shell/pick";
import { beakersOut, itemsOut, padsOut, type MetalsApi } from "./scene";

// What can be clicked on this table, and where Salty points. The redox lab
// uses the same table.

const dipText = (id: ElementId) => (elementOf(id).kind === "halogen" ? `Add ${elementOf(id).name}` : `Put in the ${elementOf(id).name} strip`);
export function picksFor(api: MetalsApi, act: (a: StageAction) => unknown): Record<string, PickItem> {
  const items: Record<string, PickItem> = {};
  if (api.locked) return items;
  if (!api.guided || api.need) for (const id of itemsOut(api)) items[id] = { label: dipText(id), activate: () => act({ type: "dip", id }) };
  for (const id of beakersOut(api)) if (id !== api.bench.stage.solution) items[id] = { label: `Use the ${SOLUTIONS[id].name} beaker`, activate: () => act({ type: "beaker", id }) };
  return items;
}
export const targetsFor = (api: MetalsApi): Record<string, Target> => Object.fromEntries(padsOut(api).map(({ id, at }) => [id, { at: at.clone().setY(0.05), top: 0.13 }]));
