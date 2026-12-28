// The library's search (docs/library-design.md): plain words in, results and
// the reason for each out. No AI, so it's instant and always answers the same.
// Pure: unit-tested in lib/test/library.test.ts.

import { nearly } from "@/lib/find";
import { subjectLabel } from "@/lib/school-year";
import { isExtra, KINDS, type LibraryItem, type LibraryKind } from "./kinds";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f’']/g, "")
    .replace(/[^a-z0-9.+ ]/g, " ");
// "Kinetics" is about rates; kinetic theory is about gases.
const singular = (w: string) => (w === "gases" ? "gas" : w === "kinetics" ? w : w.length > 3 ? w.replace(/(ss|x|ch|sh)es$/, "$1").replace(/([^s])s$/, "$1") : w);
/** "changing", "changed" and "change" are one word; so are "bonding" and "bond". */
export const stem = (w: string) => {
  const s = w.replace(/(ing|ed|e)$/, "");
  return s.length >= 4 ? s : w;
};
/** With no doubled letters. */
const once = (w: string) => w.replace(/(.)\1/g, "$1");
/** The words of a text, as they're compared. */
export const wordsIn = (s: string) =>
  norm(s)
    .split(/\s+/)
    .map((w) => singular(w.replace(/^\.+|\.+$/g, "")))
    .filter(Boolean);

/** Words that say nothing about a topic. */
const EMPTY = new Set(
  "a an the of to for and or in on with my how do does i we is are about from who that need some student kid find finding show me what teach teaching learn learning help can cant dont why it get vs versus between understand understanding know confused stuck still something thing stuff good fun one struggling reteach many much rule using use doing calculate calculating calculation solve solving problem intro introduction basic".split(" "),
);

const KIND_WORDS: Record<string, LibraryKind> = {
  lesson: "lesson",
  tutorial: "lesson",
  lab: "lab",
  simulation: "lab",
  sim: "lab",
  virtual: "lab",
  experiment: "lab",
  gizmo: "lab",
  note: "notes",
  slide: "notes",
  slideshow: "notes",
  powerpoint: "notes",
  handout: "notes",
  practice: "practice",
  practise: "practice",
  worksheet: "practice",
  homework: "practice",
  drill: "practice",
  check: "check",
  quiz: "check",
  quizze: "check",
  assessment: "check",
  formative: "check",
  test: "test",
  exam: "test",
};
/** How hard things are isn't something the library knows. */
const HOW_HARD = new Set(["easy", "easier", "hard", "harder", "simple", "beginner", "advanced", "honor", "remedial", "challenging"]);
/** Chemistry's geometry is a shape, not a subject. */
const SHAPES = /\b(molec|electron|vsepr|shape|bond|lewis|polar)/;
/** Words that are a different topic from one they look like, though we have nothing on them yet. */
const NOT_YET = ["kinetics"];

const SUBJECT_WORDS: [RegExp, string][] = [
  [/\bchem(istry)?\b/g, "chemistry"],
  [/\bbio(logy)?\b/g, "biology"],
  [/\bphysics\b/g, "physics"],
  [/\b(earth|environmental) science\b/g, "earth-science"],
  [/\b(math|maths|algebra|geometry)\b/g, "math"],
  [/\bcomputer science\b/g, "computer-science"],
];

export type Asked = {
  words: string[];
  kind: LibraryKind | null;
  subject: string | null;
  /** Minutes at most. */
  within: number | null;
  /** What was read out of the words, for "We read that as: ...". */
  read: string[];
  /** What was left out, and why, in whole sentences. */
  notes: string[];
};

/** What a teacher typed, read as words, a kind, a subject and a time. */
export function readQuery(query: string): Asked {
  const asked: Asked = { words: [], kind: null, subject: null, within: null, read: [], notes: [] };
  let s = ` ${norm(query)} `;
  s = s.replace(/\b(?:under |less than |max |within |up to )?(\d+) ?(?:min|mins|minute|minutes)\b/g, (_, n: string) => {
    asked.within = Number(n);
    asked.read.push(`${n} minutes or less`);
    return " ";
  });
  const time = (minutes: number) => {
    if (asked.within === null) asked.read.push(`${minutes} minutes or less`);
    asked.within ??= minutes;
    return " ";
  };
  s = s.replace(/\b(?:under |less than |max |within |up to )?(?:(?:a )?half (?:an |a )?|(an?|one|\d+(?:\.\d+)?) )?(?:hour|hours|hr|hrs)(?: long)?\b/g, (all, n?: string) => time(/half/.test(all) ? 30 : 60 * (Number(n) || 1)));
  s = s.replace(/\b(?:short|shorter|quick|brief)\b/g, () => time(30));
  s = s.replace(/\b(?:unit|chapter|module) ?\d+\b/g, () => {
    asked.notes = ["Every class numbers its units differently, so we left the number out. Type what the unit is about."];
    return " ";
  });
  s = s.replace(/\b(?:grade \d+|\d+(?:st|nd|rd|th) (?:grade|graders?)|high school|middle school|elementary(?: school)?)\b/g, () => {
    asked.notes.push("Everything here is for high school for now, so we left the grade out.");
    return " ";
  });
  s = s.replace(/\bunit (?=tests?\b|exams?\b)/g, "");
  s = s.replace(/\b(?:exit|entrance) (?:ticket|slip)s?\b/g, " quiz ");
  // "AP Chemistry 4.8" is a standard; "chem" alone is a subject.
  if (!/\d/.test(s))
    for (const [re, id] of SUBJECT_WORDS) {
      if (id === "math" && SHAPES.test(s)) continue;
      s = s.replace(re, () => {
        if (!asked.subject) asked.read.push(subjectLabel(id));
        asked.subject ??= id;
        return " ";
      });
    }
  for (const w of wordsIn(s)) {
    if (KIND_WORDS[w]) {
      if (!asked.kind) asked.read.push(KINDS[KIND_WORDS[w]].many);
      asked.kind ??= KIND_WORDS[w];
    } else if (HOW_HARD.has(w)) {
      const note = "We don’t rate how hard things are, so we left that out.";
      if (!asked.notes.includes(note)) asked.notes.push(note);
    } else if (!EMPTY.has(w) && (w.length > 1 || /\d/.test(w)) && !asked.words.includes(w)) asked.words.push(w);
  }
  return asked;
}

const MISTAKE = "Works on the mistake";
type Field = { label: string; text: string; words: string[]; weight: number };
const fieldsOf = (x: LibraryItem): Field[] => {
  const f = (label: string, text: string, weight: number): Field => ({ label, text, words: wordsIn(text), weight });
  return [
    f("", x.name, 9),
    ...x.topics.map((t) => f("", t, 6)),
    f("", x.group, 4),
    ...x.standards.map((t) => f("Standard", t, 6)),
    ...x.words.map((t) => f("", t, 5)),
    ...x.goals.map((t) => f("Goal", t, 4)),
    ...x.mistakes.map((t) => f(MISTAKE, t, 4)),
    ...x.teaches.map((t) => f("Teaches the word", t, 4)),
    f("", x.summary, 2),
  ];
};

export type Found = { item: LibraryItem; /** Why it's here, when its name doesn't say. */ why: string | null };
export type Searched = Asked & {
  /** Notes, practice, checks and tests are in it only when they're asked for: otherwise their lesson says it comes with them. */
  found: Found[];
  /** The notes, practice, checks and tests that fit, asked for or not. */
  extras: Found[];
  /** Nothing had every word: these have at least half of them. */
  loose: boolean;
};

/**
 * Everything that fits, best first. Filters named in the words (a kind, a
 * time, a subject) count. `mine`: the subjects the teacher teaches, whose
 * things come first; nothing is hidden because of them.
 */
export function searchLibrary(query: string, items: LibraryItem[], mine: string[] = []): Searched {
  const asked = readQuery(query);
  const { words } = asked;
  const fields = new Map(items.map((x) => [x, fieldsOf(x)]));
  const known = new Set([...fields.values()].flatMap((fs) => fs.flatMap((f) => f.words)).concat(NOT_YET));
  // Another ending of a word counts almost as much, but a word we know
  // has to be in the name, a topic or a mistake ("balancing" isn't a balance).
  // A half-typed word matches what it starts, and a slip in spelling or a
  // doubled letter ("gass") still finds it; a word we know matches only itself
  // ("mass" isn't "gas").
  const fit = (typed: string, word: string, f: Field) => (typed === word ? 1 : stem(typed) === stem(word) && (f.weight >= 6 || f.label === MISTAKE || !known.has(typed)) ? 0.9 : known.has(typed) ? 0 : typed.length > 2 && word.startsWith(typed) ? 0.8 : nearly(typed, word) || once(typed) === once(word) ? 0.6 : 0);

  const scored = items
    .filter((x) => !asked.subject || x.subject === asked.subject)
    .map((item) => {
      const fs = fields.get(item)!;
      let score = 0;
      let hits = 0;
      for (const w of words) {
        const top = Math.max(...fs.map((f) => f.weight * Math.max(0, ...f.words.map((x) => fit(w, x, f)))));
        if (top > 0) hits++;
        score += top;
      }
      // The goal, mistake or word that holds the most of what was typed.
      let most = 0;
      let why: string | null = null;
      for (const f of fs) {
        if (!f.label) continue;
        const n = words.filter((w) => f.words.some((x) => fit(w, x, f) > 0)).length;
        if (n > most || (n > 0 && n === most && f.label === MISTAKE)) [most, why] = [n, `${f.label}: ${f.text}`];
      }
      if (words.every((w) => fs[0].words.some((x) => fit(w, x, fs[0]) > 0))) why = null;
      return { item, why, hits, score: (score + most * 2) * (mine.includes(item.subject) ? 1.5 : 1) + (item.ready ? 0.5 : 0) };
    });
  const best = (from: typeof scored) => {
    const all = from.filter((o) => o.hits === words.length);
    const loose = all.length === 0 && words.length > 1;
    return { loose, kept: loose ? from.filter((o) => o.hits >= words.length / 2) : all };
  };
  let { loose, kept } = best(scored.filter((o) => !asked.kind || o.item.kind === asked.kind));
  // Only some lessons have notes, practice, a check or a test: what else there is on it is better than nothing.
  if (asked.kind && isExtra(asked.kind) && kept.length === 0) {
    const { many } = KINDS[asked.kind];
    const others = best(scored.filter((o) => !isExtra(o.item.kind)));
    if (others.kept.length > 0) {
      ({ loose, kept } = others);
      asked.kind = null;
      asked.read = asked.read.filter((r) => r !== many);
      asked.notes.push(`The library has no ${many.toLowerCase()} on that yet, so here’s what else fits.`);
    }
  }
  kept.sort((a, b) => b.score - a.score);
  // Nothing that short: what fits otherwise, shortest first, is better than nothing.
  const { within } = asked;
  const found = ({ item, why }: Found) => ({ item, why });
  const shown = kept.filter((o) => asked.kind === o.item.kind || !isExtra(o.item.kind));
  const inTime = within ? shown.filter((o) => o.item.minutes <= within) : shown;
  if (inTime.length === 0 && shown.length > 0) {
    asked.read = asked.read.filter((r) => !r.endsWith("minutes or less"));
    asked.notes.push(`Nothing for that takes ${within} minutes or less, so here’s the shortest first.`);
    inTime.push(...shown.sort((a, b) => a.item.minutes - b.item.minutes));
  }
  return { ...asked, loose: loose && kept.length > 0, found: inTime.map(found), extras: kept.filter((o) => isExtra(o.item.kind)).map(found) };
}
