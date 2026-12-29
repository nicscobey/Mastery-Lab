import { STATIONS } from "./practical";
import { DISSECTIONS } from "./labs";
import { parseResumeState } from "./resume";

/** Where a saved dissection is, for the Continue card and "Your attempts": "Layer 3 of 7", "Practical, question 4 of 10". */
export function dissectionProgress(labId: string, resume: unknown): { label: string; percent: number | null } {
  const lab = DISSECTIONS.find((l) => l.id === labId), r = parseResumeState(resume), layers = r?.of ?? (Number.parseInt(lab?.trials ?? "", 10) || 1), asks = r?.asks ?? STATIONS;
  if (!r) return { label: "Getting started", percent: 0 };
  if (r.station !== null && r.station >= asks) return { label: "Ready to hand in", percent: 100 };
  if (r.station !== null) return { label: `Practical, question ${r.station + 1} of ${asks}`, percent: Math.round(60 + (r.station / asks) * 40) };
  const bones = /bones/.test(lab?.trials ?? "");
  if (r.most >= layers) return { label: bones ? "Every bone picked up" : "Every layer is open", percent: 60 };
  return { label: bones ? `${r.most} of ${layers} bones picked up` : `Layer ${r.most + 1} of ${layers}`, percent: Math.round((r.most / layers) * 60) };
}
