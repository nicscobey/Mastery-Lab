import type { Briefing, Line, Script } from "../core/guide";
import { lower, STATIONS } from "./practical";
import type { Region } from "./region";

// Salty's script for the shared guide (lib/labs/core/guide.ts), written from
// a region's own layers: go in, peel each layer, then the lab practical.

/** What the guide can see of the lab. */
export type DissectionSnapshot = {
  /** Close up, in the region. */
  zoomed: boolean;
  /** The most layers that have been open. */
  most: number;
  /** The practical's question; null until it's started, STATIONS once every question has been gone through. */
  station: number | null;
};
export type Say = Line<DissectionSnapshot>;

export function dissectionBriefing(region: Region): Briefing {
  const n = region.muscles.length;
  return {
    goal: { text: `Peel back ${lower(region.name)} one layer at a time, and learn its ${n} muscles.` },
    why: [{ text: "In a real anatomy lab, someone gave their body so that others could learn, so people work there with care. This is a model, but it’s the same work: look, peel back, look again." }],
    ideas: [
      { term: "Origin", text: "the end of a muscle that stays put." },
      { term: "Insertion", text: "the end that gets pulled." },
      { term: "Action", text: "what moves when the muscle shortens. Muscles only pull, they never push." },
    ],
    plan: [{ text: `Open all ${region.layers.length} layers and answer the quick checks on the way. Practice as much as you like. Then take the lab practical: ${STATIONS} questions, with no labels and no hints.` }],
  };
}

export const OPENING: Say[] = [
  { text: "Hey, I’m Salty, your lab partner today! This is the dissection table. We’ll look at the whole body first, then go in close.", mood: "happy", gesture: "wave" },
  { text: "Drag to look from any side, and scroll or pinch to zoom. Point at anything close up to see its name.", mood: "confident" },
];
export const WELCOME_BACK: Say = { text: "Welcome back! Everything is just as you left it.", mood: "happy", gesture: "wave" };

export function dissectionGuide(region: Region): Script<DissectionSnapshot> {
  const { layers } = region, place = lower(region.name);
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
          line: { text: (s) => (s.most ? `Here’s the whole body again. Click ${place} to carry on: your layers are how you left them.` : `Click ${place} on the body, or choose it on the card.`), mood: "happy" },
        },
      },
      ...layers.map((l, i) => ({
        id: `layer-${l.id}`,
        say: [],
        task: { label: `Peel back: ${lower(l.name)}`, done: (s: DissectionSnapshot) => s.most > i, line: { text: i ? layers[i - 1].says : region.hello, mood: "happy" as const } },
      })),
      {
        id: "ready",
        say: [],
        task: { label: "Look closer and practice, then start the lab practical", done: (s) => s.station !== null, line: { text: `${layers[layers.length - 1].says} Practice as much as you like, then start the lab practical.`, mood: "excited", gesture: "cheer" } },
      },
      {
        id: "practical",
        say: [],
        task: { label: `Answer the ${STATIONS} questions`, done: (s) => s.station !== null && s.station >= STATIONS, line: { text: "No labels and no hints now, like a real lab practical. You can turn the body and zoom, and change any answer until you hand in.", mood: "focused" } },
      },
      // Never done here: handing in ends the run.
      { id: "hand-in", say: [], task: { label: "Look over your answers, then hand in", done: () => false, line: { text: "That’s all of them. Look over your answers, and hand in when you’re ready.", mood: "happy" } } },
    ],
    interjections: [],
  };
}
