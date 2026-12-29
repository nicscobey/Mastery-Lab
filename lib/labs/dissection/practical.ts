import { boneOf, bonesIn, partsIn, partsOf } from "./bones";
import { near } from "./names";
import type { Region } from "./region";

// The lab practical at the end: 10 questions on this region (fewer only when
// a class's bone list has fewer names here), drawn from the
// attempt's own id, so an attempt always has the same ones, the server can
// draw them again to score them, and a second attempt gets others. The page
// has the answers (they're what the cards teach, and it has to draw them);
// the score is worked out on the server from what the student put.

/** About a muscle; or, for a set of bones: name the bone, name one of its parts, and what is at that part. */
export type Skill = "name" | "action" | "origin" | "insertion" | "bone" | "part" | "job";
/** Answered by typing a name. */
export const isTyped = (s: Skill) => s === "name" || s === "bone" || s === "part";
export type Station = { /** "origin:biceps": what the answer is kept under. */ id: string; skill: Skill; /** The muscle; or the bone or part. */ muscle: string };

/** How many questions there are at most, and nearly always. */
export const STATIONS = 10;
/** How many of each, in the order they come. */
const PLAN: Skill[] = ["name", "name", "name", "name", "action", "action", "origin", "origin", "insertion", "insertion"];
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

function shuffled(list: string[], next: () => number) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Three bones, four parts by name and what's true of three more. With few parts on the list there are more bones; nothing is asked about twice, so a very short list has fewer questions. */
function boneMix(bones: number, parts: number): Skill[] {
  const some = Math.min(7, parts), extra = Math.max(0, Math.min(some, Math.ceil((some * 4) / 7))), named = Math.min(STATIONS - some, bones);
  // Not enough bones: the parts fill in.
  const more = Math.min(parts - some, STATIONS - some - named);
  return [...Array<Skill>(named).fill("bone"), ...Array<Skill>(extra + more).fill("part"), ...Array<Skill>(some - extra).fill("job")];
}
/** How many questions this region's practical has. */
export const stationsIn = (region: Region) => (region.set ? boneMix(bonesIn(region).length, partsIn(region).length).length : STATIONS);

/** The questions for an attempt: every muscle comes up before any comes up twice, and never the same question twice. */
export function drawPractical(region: Region, seed: string): Station[] {
  const next = numbers(seed);
  if (region.set) {
    const bones = shuffled(bonesIn(region).map((b) => b.id), next), parts = shuffled(partsIn(region).map((p) => p.id), next), mix = boneMix(bones.length, parts.length), first = mix.lastIndexOf("bone") + 1;
    return mix.map((skill, i) => { const of = skill === "bone" ? bones[i] : parts[i - first]; return { id: `${skill}:${of}`, skill, muscle: of }; });
  }
  const order = shuffled(region.muscles.map((m) => m.id), next);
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

/** A bone, or a part of one, by its id. */
export const boneThing = (region: Region, id: string) => region.set!.find((b) => b.id === id) ?? partsOf(region).find((p) => p.id === id)!;
const jobOf = (region: Region, id: string) => [...partsOf(region), ...(region.more ?? [])].find((p) => p.id === id)?.job;
/** Four choices for what's at a part: its own, and three others, always the same ones. */
export function jobsFor(region: Region, partId: string) {
  // Too few on this list: the rest come from the class's other bones.
  const own = partsOf(region), all = own.length < 4 ? [...own, ...(region.more ?? [])] : own;
  const pick = (from: readonly { id: string }[]) => shuffled(from.map((p) => p.id).filter((id) => id !== partId), numbers(`job ${partId}`));
  const others = (own.length < 4 ? [...pick(own), ...pick(region.more ?? [])] : pick(own)).slice(0, 3);
  return all.filter((p) => p.id === partId || others.includes(p.id)).sort((a, b) => a.job.localeCompare(b.job));
}
/** A typed bone or part, against its names: another one's name is never a slip in spelling. */
export function nearBone(region: Region, id: string, typed: string) {
  const mine = boneThing(region, id), names = (x: { name: string; also: string[] }) => [x.name, ...x.also];
  return near(typed, names(mine), [...[...region.set!, ...partsOf(region)].filter((x) => x.id !== id), ...(region.unlisted ?? [])].flatMap(names));
}

/** Whether an answer is right: a typed name (small slips in spelling count), a muscle's id for an action, a place's id for an end. */
export function isRight(region: Region, s: Station, answer: string | undefined): boolean {
  if (!answer) return false;
  if (s.skill === "bone" || s.skill === "part") return nearBone(region, s.muscle, answer) !== "wrong";
  if (s.skill === "job") return answer === s.muscle;
  const m = muscleOf(region, s);
  if (s.skill === "name") return near(answer, [m.name, ...m.also], region.muscles.filter((x) => x.id !== m.id).flatMap((x) => [x.name, ...x.also])) !== "wrong";
  if (s.skill === "action") return doesTheSame(region, answer, m.id);
  return m[s.skill].includes(answer);
}

/** The question, in words, as the report has it (where the picture isn't there to point at the muscle). */
export function askedInWords(region: Region, s: Station): string {
  if (region.set) {
    const what = lower(boneThing(region, s.muscle).name);
    return s.skill === "bone" ? `Name the bone: the ${what}` : s.skill === "part" ? `Name the part of the ${lower(boneOf(region, s.muscle)!.name)}: the ${what}` : `What’s true of the ${what}`;
  }
  const name = lower(muscleOf(region, s).name);
  if (s.skill === "name") return `Name the muscle: the ${name}`;
  if (s.skill === "action") return `What the ${name} does`;
  return s.skill === "origin" ? `Where the ${name} starts` : `Where the ${name} ends`;
}
export function answerInWords(region: Region, s: Station): string {
  if (region.set) return s.skill === "job" ? jobOf(region, s.muscle)! : boneThing(region, s.muscle).name;
  const m = muscleOf(region, s);
  return s.skill === "name" ? m.name : s.skill === "action" ? m.action : m[s.skill === "origin" ? "origin" : "insertion"].map((id) => region.places.find((p) => p.id === id)!.name).map((n, i) => (i ? n[0].toLowerCase() + n.slice(1) : n)).join(", or ");
}
/** What the student put, in words; null if nothing. */
export function gaveInWords(region: Region, s: Station, answer: string | undefined): string | null {
  if (!answer) return null;
  if (isTyped(s.skill)) return answer;
  if (s.skill === "job") return jobOf(region, answer) ?? null;
  if (s.skill === "action") return region.muscles.find((m) => m.id === answer)?.action ?? null;
  return region.places.find((p) => p.id === answer)?.name ?? null;
}
export const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
