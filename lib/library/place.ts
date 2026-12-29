// Where a library thing goes in a class, and what to recommend, worked out
// from the words in a teacher's own unit names (docs/library-design.md). Units
// belong to each teacher, so they're only words to compare, never a list of
// ours. Pure: unit-tested in lib/test/library.test.ts.

import { guessSubject } from "@/lib/subject-guess";
import { isExtra, type LibraryItem } from "./kinds";
import { stem, wordsIn } from "./search";

/** A class the teacher can add to. */
export type LibraryClass = {
  id: string;
  /** With its year when that isn't this one. */
  name: string;
  subject: string;
  units: { id: string; title: string }[];
  /** The unit being taught now. */
  currentUnitId: string | null;
  /** The teacher's own test drafts in it, assigned to nobody: a library test's questions can go in one. */
  drafts: { id: string; title: string; unitId: string | null; questions: number }[];
  /** Library things already in it. */
  has: { itemId: string; /** Its place in the class; for notes, practice, a check or a test, that itself (its page's address). */ activityId: string; unitId: string | null }[];
};

/** Words unit names use whatever they're about. */
const NOT = new Set("unit chapter module part what how why our we like look do does get is the and for with intro introduction review chemical chemistry science lab lesson test final week day semester quarter theory law structure percent type ionic nonionic".split(" "));
/** Words that turn "reactions" into a topic of its own: a unit on nuclear reactions isn't about balancing. */
const OTHER = new Set("nuclear radioactive radioactivity organic kinetics rate equilibrium reversible energy enthalpy thermochemistry thermodynamic heat".split(" ").map(stem));
const WIDE = new Set(["reaction", "equation"].map(stem));
const unitWords = (s: string) => wordsIn(s).filter((w) => w.length > 2 && !NOT.has(w) && !/^\d+$/.test(w)).map(stem);

/** How many of a unit's words are about this thing. */
export function fits(unitTitle: string, x: LibraryItem): number {
  const about = new Set(unitWords([x.name, ...x.topics, x.group, ...x.unitWords].join(" ")));
  const unit = unitWords(unitTitle);
  const other = unit.some((w) => OTHER.has(w) && !about.has(w));
  return new Set(unit.filter((w) => about.has(w) && !(other && WIDE.has(w)))).size;
}

export type Guess = { unitId: string | null; why: string };

/** The unit a thing most likely goes in, and how that was worked out. */
export function guessUnit(c: LibraryClass, x: LibraryItem): Guess {
  if (c.units.length === 0) return { unitId: null, why: "This class has no units yet. You’ll find it in Materials." };
  const scores = c.subject === x.subject ? c.units.map((u) => fits(u.title, x)) : [];
  const most = Math.max(0, ...scores);
  if (most > 0) {
    const now = c.units.findIndex((u) => u.id === c.currentUnitId);
    if (scores[now] === most) return { unitId: c.units[now].id, why: "You’re teaching this unit now, and its name fits." };
    return { unitId: c.units[scores.indexOf(most)].id, why: "Picked because the unit’s name fits." };
  }
  if (c.currentUnitId && c.units.some((u) => u.id === c.currentUnitId)) return { unitId: c.currentUnitId, why: "Picked because it’s the unit you’re teaching now." };
  return { unitId: null, why: "None of your units’ names fit. Pick one, or leave it in Materials." };
}

/** The classes ticked to start with: the only class, or the only one in the thing's subject. */
export function firstTicked(classes: LibraryClass[], x: LibraryItem): string[] {
  const open = classes.filter((c) => !c.has.some((h) => h.itemId === x.id));
  if (classes.length === 1) return open.map((c) => c.id);
  const same = classes.filter((c) => c.subject === x.subject);
  return same.length === 1 && open.includes(same[0]) ? [same[0].id] : [];
}

export type Recommended = { classId: string; items: LibraryItem[]; /** The unit it's based on, or null: only the subject. */ unit: string | null };

const SHOWN = 4;

/**
 * What to show for a class. Things about the unit being taught (or `unitId`),
 * else what's ready in the class's subject. Null when it isn't clear: a class
 * whose name says another subject than it's set to, or nothing left to show.
 */
export function recommend(c: LibraryClass, items: LibraryItem[], unitId: string | null = c.currentUnitId): Recommended | null {
  // A class made without choosing a subject can be saved as Chemistry.
  const named = guessSubject(c.name);
  if (named && named !== c.subject) return null;
  const inIt = (id: string | null) => c.has.some((h) => h.itemId === id);
  // Notes, practice, checks and tests go with a lesson: by themselves, only for a class that has it.
  const pool = items.filter((x) => x.subject === c.subject && !inIt(x.id) && (!isExtra(x.kind) || inIt(x.goesWith)));
  const unit = c.units.find((u) => u.id === unitId);
  if (unit) {
    const scores = pool.map((x) => fits(unit.title, x));
    const most = Math.max(0, ...scores);
    const about = pool.filter((_, i) => most > 0 && scores[i] === most).sort((a, b) => Number(b.ready) - Number(a.ready));
    if (about.length > 0) return { classId: c.id, items: about.slice(0, SHOWN), unit: unit.title };
  }
  const ready = pool.filter((x) => x.ready);
  return ready.length > 0 ? { classId: c.id, items: ready.slice(0, SHOWN), unit: null } : null;
}
