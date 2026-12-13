// Shared verbs (docs/labs/lab-framework.md §9): what an action means, the
// same for every tool and lab. Each says when it can't happen (a refusal
// reason) and what changes; it owns no timing (the 3D page commits the
// change at the motion's commit mark) and no wording (each lab's guide says
// why in its own words). A lab's model calls these and keeps its own event
// names and refusal names (titration's are stored in saved attempts).
//
// How each tool moves for a verb (its grip, lip or tip, tilt, commit mark,
// camera shots) is the tool's: app/ui/labs/3d/equipment/<tool>/.

export const VERB_IDS = [
  "pick-up",
  "put-down",
  "pour",
  "drip",
  "squeeze-dropper",
  "fill-to-mark",
  "deliver",
  "tare",
  "read",
  "wait-until-steady",
  "heat",
  "place-in",
  "remove-from",
  "light",
  "extinguish",
  "test-gas",
  "stir",
  "dispose",
  "put-on-goggles",
] as const;
export type VerbId = (typeof VERB_IDS)[number];

export type VerbRefusal =
  /** Pouring into something whose outlet is open (a burette with its stopcock open): it would run straight through. */
  | "outlet_open"
  /** Pouring into something already full. */
  | "already_full"
  /** Adding to a container that hasn't got what this goes into yet (indicator before the sample). */
  | "target_empty"
  /** It's in already (indicator in a flask that has some). */
  | "already_added"
  /** Delivering a sample into a container that has one. */
  | "target_has_sample";

/** Pour into a container (filling a burette from a bottle): full first, then an open outlet. */
export function pour(to: { full: boolean; outletOpen: boolean }): VerbRefusal | null {
  if (to.full) return "already_full";
  if (to.outletOpen) return "outlet_open";
  return null;
}

/** Squeeze drops from a dropper into a container: only once it holds its sample, and only once. */
export function squeezeDropper(into: { hasSample: boolean; alreadyAdded: boolean }): VerbRefusal | null {
  if (!into.hasSample) return "target_empty";
  if (into.alreadyAdded) return "already_added";
  return null;
}

/** Deliver a pipette's measured volume (filled to the mark) into a container that hasn't got its sample yet. */
export function deliver(into: { hasSample: boolean }): VerbRefusal | null {
  return into.hasSample ? "target_has_sample" : null;
}

/** A volumetric pipette filled to its mark holds exactly its stated volume. */
export const fillToMark = (pipetteML: number) => ({ holdsML: pipetteML });

/** Put on goggles: always possible; the lab records that they're on. */
export const putOnGoggles = () => ({ goggles: true as const });
