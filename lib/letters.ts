// Letter grades (docs/letter-grades-semesters-design.md): the scale and the
// rounding an admin sets, and the letter for a class grade. Pure functions,
// safe in client components; a letter is worked out, never stored.

export type ScaleRow = { letter: string; from: number };
export type Letters = {
  /** Highest first; the last starts at 0. */
  scale: ScaleRow[];
  /** 89.45% is a 90, not an 89. */
  roundUp: boolean;
};

export const PLUS_MINUS: ScaleRow[] = [
  { letter: "A", from: 93 },
  { letter: "A−", from: 90 },
  { letter: "B+", from: 87 },
  { letter: "B", from: 83 },
  { letter: "B−", from: 80 },
  { letter: "C+", from: 77 },
  { letter: "C", from: 73 },
  { letter: "C−", from: 70 },
  { letter: "D+", from: 67 },
  { letter: "D", from: 63 },
  { letter: "D−", from: 60 },
  { letter: "F", from: 0 },
];
export const PLAIN: ScaleRow[] = [
  { letter: "A", from: 90 },
  { letter: "B", from: 80 },
  { letter: "C", from: 70 },
  { letter: "D", from: 60 },
  { letter: "F", from: 0 },
];
export const DEFAULT_LETTERS: Letters = { scale: PLUS_MINUS, roundUp: true };

// A worked-out grade can land a hair under what it is on paper (89.45 as
// 89.44999…), so rounding looks a hair above.
const HAIR = 1e-9;
/** One decimal place: the number on screen. */
export const oneDecimal = (n: number) => Math.round((n + HAIR) * 10) / 10;

/**
 * The letter for a class grade. It's read from the number on screen (one
 * decimal place), rounded to a whole number first when rounding is on, so the
 * two always agree.
 */
export function letterFor(pct: number | null, l: Letters | null): string | null {
  if (pct === null || !l || l.scale.length === 0) return null;
  const n = readAs(pct, l);
  return (l.scale.find((r) => n >= r.from) ?? l.scale[l.scale.length - 1]).letter;
}

/** The number a grade's letter is read from. */
export function readAs(pct: number, l: Letters | null): number {
  const shown = oneDecimal(pct);
  return l?.roundUp ? Math.round(shown + HAIR) : shown;
}

/** The lowest grade that gets a row's letter: 89.45 for a 90 when rounding is on. */
export const startsAt = (from: number, roundUp: boolean) => (from === 0 ? 0 : roundUp ? Math.round((from - 0.55) * 100) / 100 : from);

/** What the database stores and returns: {scale, round_up}. Null for none, or anything it can't be. */
export function toLetters(raw: unknown): Letters | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { scale?: unknown; round_up?: unknown };
  if (!Array.isArray(r.scale) || r.scale.length === 0) return null;
  return { scale: toScale(r.scale), roundUp: r.round_up !== false };
}
const toScale = (rows: unknown[]) => rows.map((x) => ({ letter: String((x as ScaleRow).letter), from: Number((x as ScaleRow).from) }));

/** A class's own settings: only what's different from the school's. */
export type OwnLetters = Partial<Letters>;
export function toOwnLetters(raw: unknown): OwnLetters {
  const r = (raw && typeof raw === "object" ? raw : {}) as { scale?: unknown; round_up?: unknown };
  return {
    ...(Array.isArray(r.scale) ? { scale: toScale(r.scale) } : {}),
    ...(typeof r.round_up === "boolean" ? { roundUp: r.round_up } : {}),
  };
}
export const fromLetters = (l: OwnLetters) => ({
  ...(l.scale ? { scale: l.scale.map(({ letter, from }) => ({ letter, from })) } : {}),
  ...(l.roundUp === undefined ? {} : { round_up: l.roundUp }),
});

export const sameScale = (a: ScaleRow[], b: ScaleRow[]) => a.length === b.length && a.every((r, i) => r.letter === b[i].letter && r.from === b[i].from);

/** Rows as typed, before they're a scale. */
export type TypedRow = { key: number; letter: string; from: string };
/** "B-" typed with a hyphen is B−. */
export const tidyLetter = (s: string) => s.trim().replace(/^([A-Za-z]+)[-–]$/, "$1−");

/** The first thing to fix in the rows as typed, in plain words; null when they make a scale. */
export function scaleProblem(rows: TypedRow[]): { key: number; text: string } | null {
  const seen = new Set<string>();
  let last = 101;
  for (const [i, r] of rows.entries()) {
    const letter = tidyLetter(r.letter);
    const say = (text: string) => ({ key: r.key, text });
    if (!letter) return say("Type a letter.");
    if (letter.length > 4) return say("A letter is 1 to 4 characters.");
    if (seen.has(letter)) return say(`${letter} is in the scale twice.`);
    seen.add(letter);
    if (!/^\d{1,3}$/.test(r.from.trim()) || Number(r.from) > 100) return say("Type a whole number from 0 to 100.");
    const from = Number(r.from);
    if (from >= last) return say(`${letter} has to start lower than the letter above it.`);
    if (i === rows.length - 1 && from !== 0) return say("The lowest letter has to start at 0.");
    last = from;
  }
  return null;
}
export const fromTyped = (rows: TypedRow[]): ScaleRow[] => rows.map((r) => ({ letter: tidyLetter(r.letter), from: Number(r.from) }));

/** "A 93, A− 90, … F 0", for a sentence. */
export const scaleText = (scale: ScaleRow[]) => scale.map((r) => `${r.letter} ${r.from}`).join(", ");

/** "an A", "a B+" */
export const aLetter = (letter: string) => `${/^(A|E|F|H|I|L|M|N|O|R|S|X)/.test(letter) ? "an" : "a"} ${letter}`;

/** How rounding works, with this scale's own numbers. */
export function roundingText(l: Letters): string {
  const row = l.scale.find((r) => r.from > 0);
  if (!row) return "";
  return l.roundUp
    ? `Grades round up from .45: ${startsAt(row.from, true)}% counts as ${row.from}, ${aLetter(row.letter)}.`
    : `Grades aren’t rounded up: ${row.letter} starts at exactly ${row.from}%.`;
}
