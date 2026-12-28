import { near } from "./names";
import type { Region } from "./region";

// The lab practical at the end: 10 questions on this region, drawn from the
// attempt's own id, so an attempt always has the same ones, the server can
// draw them again to score them, and a second attempt gets others. The page
// has the answers (they're what the cards teach, and it has to draw them);
// the score is worked out on the server from what the student put.

export type Skill = "name" | "action" | "origin" | "insertion";
export type Station = { /** "origin:biceps": what the answer is kept under. */ id: string; skill: Skill; muscle: string };

/** How many of each, in the order they come. */
const PLAN: Skill[] = ["name", "name", "name", "name", "action", "action", "origin", "origin", "insertion", "insertion"];
export const STATIONS = PLAN.length;
export const MAX_ANSWER = 80;

/** Numbers from 0 to 1 that depend only on the seed. */
function numbers(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 10 questions for an attempt: every muscle comes up before any comes up twice, and never the same question twice. */
export function drawPractical(region: Region, seed: string): Station[] {
  const next = numbers(seed);
  const order = region.muscles.map((m) => m.id);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const asked = new Set<string>();
  return PLAN.map((skill, i) => {
    let k = i;
    while (asked.has(`${skill}:${order[k % order.length]}`)) k += 1;
    const muscle = order[k % order.length], id = `${skill}:${muscle}`;
    asked.add(id);
    return { id, skill, muscle };
  });
}

const muscleOf = (r: Region, s: Station) => r.muscles.find((m) => m.id === s.muscle)!;

/** Two muscles can have one job, word for word: then either is the right answer, and it's one choice. */
export const doesTheSame = (region: Region, a: string, b: string) => a === b || region.muscles.find((m) => m.id === a)?.action === region.muscles.find((m) => m.id === b)?.action;
/** What there is to choose from when asked what a muscle does: each job once. */
export const actionsOf = (region: Region) => region.muscles.filter((m, i, all) => all.findIndex((x) => x.action === m.action) === i).sort((a, b) => a.action.localeCompare(b.action));

/** Whether an answer is right: a typed name (small slips in spelling count), a muscle's id for an action, a place's id for an end. */
export function isRight(region: Region, s: Station, answer: string | undefined): boolean {
  if (!answer) return false;
  const m = muscleOf(region, s);
  if (s.skill === "name") return near(answer, [m.name, ...m.also], region.muscles.filter((x) => x.id !== m.id).flatMap((x) => [x.name, ...x.also])) !== "wrong";
  if (s.skill === "action") return doesTheSame(region, answer, m.id);
  return m[s.skill].includes(answer);
}

/** The question, in words, as the report has it (where the picture isn't there to point at the muscle). */
export function askedInWords(region: Region, s: Station): string {
  const name = lower(muscleOf(region, s).name);
  if (s.skill === "name") return `Name the muscle: the ${name}`;
  if (s.skill === "action") return `What the ${name} does`;
  return s.skill === "origin" ? `Where the ${name} starts` : `Where the ${name} ends`;
}
export function answerInWords(region: Region, s: Station): string {
  const m = muscleOf(region, s);
  return s.skill === "name" ? m.name : s.skill === "action" ? m.action : m[s.skill].map((id) => region.places.find((p) => p.id === id)!.name).map((n, i) => (i ? n[0].toLowerCase() + n.slice(1) : n)).join(", or ");
}
/** What the student put, in words; null if nothing. */
export function gaveInWords(region: Region, s: Station, answer: string | undefined): string | null {
  if (!answer) return null;
  if (s.skill === "name") return answer;
  if (s.skill === "action") return region.muscles.find((m) => m.id === answer)?.action ?? null;
  return region.places.find((p) => p.id === answer)?.name ?? null;
}
export const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
