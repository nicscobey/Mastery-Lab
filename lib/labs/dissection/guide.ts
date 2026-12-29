import type { Briefing, Line, Script } from "../core/guide";
import { lower, stationsIn } from "./practical";
import { bonesIn, countOf, partsIn } from "./bones";
import type { Region } from "./region";

// Salty's script for the shared guide (lib/labs/core/guide.ts), written from
// a region's own layers: go in, peel each layer, then the lab practical.

/** What the guide can see of the lab. */
export type DissectionSnapshot = {
  /** Close up, in the region. */
  zoomed: boolean;
  /** The most layers that have been open. */
  most: number;
  /** The practical's question; null until it's started, the number of questions once every one has been gone through. */
  station: number | null;
};
export type Say = Line<DissectionSnapshot>;

export function dissectionBriefing(region: Region): Briefing {
  const asks = stationsIn(region);
  if (region.set) return {
    goal: { text: `Pick up ${lower(region.name)} one at a time, and learn ${bonesIn(region).length > region.set.length ? "their names" : `their ${countOf(partsIn(region))}`}.` },
    why: [{ text: "Bumps, notches and rough patches on a bone aren’t random. Each one is where something joins, turns or pulls. Learn to read them, and a bone tells you how its joint moves." }],
    ideas: [
      { term: "Process", text: "a part that sticks out." },
      { term: "Tubercle or tuberosity", text: "a bump where a muscle pulls." },
      { term: "Head", text: "a rounded end that fits into a joint." },
    ],
    plan: [{ text: `Pick up all ${region.set.length} and answer the quick checks on the way. Practice as much as you like. Then take the lab practical: ${asks} questions, with no labels and no hints.` }],
  };
  const n = region.muscles.length;
  return {
    goal: { text: `Peel back ${lower(region.name)} one layer at a time, and learn its ${n} muscles.` },
    why: [{ text: "In a real anatomy lab, someone gave their body so that others could learn, so people work there with care. This is a model, but it’s the same work: look, peel back, look again." }],
    ideas: [
      { term: "Origin", text: "the end of a muscle that stays put." },
      { term: "Insertion", text: "the end that gets pulled." },
      { term: "Action", text: "what moves when the muscle shortens. Muscles only pull, they never push." },
    ],
    plan: [{ text: `Open all ${region.layers.length} layers and answer the quick checks on the way. Practice as much as you like. Then take the lab practical: ${asks} questions, with no labels and no hints.` }],
  };
}

export const OPENING: Say[] = [
  { text: "Hey, I’m Salty, your lab partner today! This is the dissection table. We’ll look at the whole body first, then go in close.", mood: "happy", gesture: "wave" },
  { text: "Drag to look from any side, and scroll or pinch to zoom. Point at anything close up to see its name.", mood: "confident" },
];
export const WELCOME_BACK: Say = { text: "Welcome back! Everything is just as you left it.", mood: "happy", gesture: "wave" };

export function dissectionGuide(region: Region): Script<DissectionSnapshot> {
  const { layers } = region, place = lower(region.name), asks = stationsIn(region);
  return {
    briefing: dissectionBriefing(region),
    followsBench: true,
    steps: [
      { id: "opening", say: OPENING },
      {
        id: "region",
        say: [],
        task: {
          label: `Click ${place} to go in`,
          done: (s) => s.zoomed || s.station !== null,
          line: { text: (s) => (s.most ? `Here’s the whole body again. Click ${place} to carry on: ${region.set ? "the bones you picked up still count" : "your layers are how you left them"}.` : `Click ${place} on the body, or choose it on the card.`), mood: "happy" },
        },
      },
      // Bones can be picked up in any order.
      ...(region.set ?? []).map((_, i, all) => ({
        id: `bone-${i + 1}`,
        say: [],
        task: { label: `Pick up a bone (${i} of ${all.length} so far)`, done: (s: DissectionSnapshot) => s.most > i, line: { text: i === 0 ? region.hello : i === 1 ? "Good. Turn it any way you like, and point at it to see names. Put it back when you’re done, and pick up the next one." : i === all.length - 1 ? "One more to go. Bones you haven’t picked up yet have no check mark on the card." : "Turn each bone right around. The back can look very different.", mood: "happy" as const } },
      })),
      ...layers.map((l, i) => ({
        id: `layer-${l.id}`,
        say: [],
        task: { label: `Peel back: ${lower(l.name)}`, done: (s: DissectionSnapshot) => s.most > i, line: { text: i ? layers[i - 1].says : region.hello, mood: "happy" as const } },
      })),
      {
        id: "ready",
        say: [],
        task: { label: "Practice, then start the lab practical", done: (s) => s.station !== null, line: { text: `${region.set ? "That’s every bone." : layers[layers.length - 1].says} Practice as much as you like, then start the lab practical.`, mood: "excited", gesture: "cheer" } },
      },
      {
        id: "practical",
        say: [],
        task: { label: `Answer the ${asks} questions`, done: (s) => s.station !== null && s.station >= asks, line: { text: "No labels and no hints now, like a real lab practical. You can turn the body and zoom, and change any answer until you hand in.", mood: "focused" } },
      },
      // Never done here: handing in ends the run.
      { id: "hand-in", say: [], task: { label: "Look over your answers, then hand in", done: () => false, line: { text: "That’s all of them. Look over your answers, and hand in when you’re ready.", mood: "happy" } } },
    ],
    interjections: [],
  };
}
