// After a score (docs/after-score-design.md): the teacher's choices for
// "Practice what you missed", and the words students and teachers read.
// Pure functions: safe in client components, unit-tested in
// lib/test/after-score.test.ts. The database decides every point.

/** The share of what a skill cost that finishing it earns back (0: the practice doesn't change the grade). */
export type PointsBackShare = 0 | 25 | 50 | 100;
/** Days after scores are out to earn points back; null: no limit. */
export type PointsBackDays = 3 | 7 | 14 | null;

export const SHARE_CHOICES: [Exclude<PointsBackShare, 0>, string][] = [
  [25, "A quarter"],
  [50, "Half"],
  [100, "All"],
];
export const DAYS_CHOICES: [PointsBackDays, string][] = [
  [3, "3 days"],
  [7, "1 week"],
  [14, "2 weeks"],
  [null, "No limit"],
];
/** What "Yes" starts at. */
export const FIRST_SHARE: PointsBackShare = 50;

export const isShare = (v: unknown): v is PointsBackShare => v === 0 || v === 25 || v === 50 || v === 100;
export const isDays = (v: unknown): v is PointsBackDays => v === null || v === 3 || v === 7 || v === 14;
export const toShare = (v: unknown): PointsBackShare => (isShare(v) ? v : 0);
export const toDays = (v: unknown): PointsBackDays => (isDays(v) ? v : 7);

/** "No" or "Half of what the skill cost", for See changes. */
export const shareText = (v: PointsBackShare) => (v === 0 ? "No points back" : `${SHARE_CHOICES.find(([s]) => s === v)?.[1]} of what each skill cost`);
export const daysText = (v: PointsBackDays) => (v === null ? "No limit" : `${DAYS_CHOICES.find(([d]) => d === v)?.[1]} after scores are out`);

/** "4.5": points without needless zeros. */
export const pts = (n: number) => String(Math.round(n * 100) / 100);
export const pointsWord = (n: number) => `${pts(n)} ${Math.round(n * 100) === 100 ? "point" : "points"}`;

/** "A student who lost 5 points on a skill gets 2.5 back." */
export const shareExample = (share: PointsBackShare) => `A student who lost 5 points on a skill gets ${pts((5 * share) / 100)} back by finishing it. After the time is up, they can still practice.`;

// The student's side ---------------------------------------------------------------

export type MissedSkill = {
  id: string;
  title: string;
  lost: number;
  possible: number;
  /** Questions of the skill that cost points, and how many it had on the paper. */
  missed: number;
  questions: number;
  /** Which questions: null until their answers are shown. */
  positions: number[] | null;
  /** There are enough other questions to practice it. */
  ready: boolean;
  /** Its newest answers in this practice, newest first (5 at most). */
  marks: boolean[];
  started: boolean;
  finished: boolean;
  /** Points finishing it earns back, and whether they have been earned. */
  worth: number;
  earned: boolean;
};

export type MissedWork = {
  /** The teacher has the practice on. */
  practice: boolean;
  /** Another attempt is going: finish it first. */
  busy: boolean;
  /** Points can still be earned back, until then (null: no limit). */
  open: boolean;
  share: PointsBackShare;
  until: string | null;
  /** Points earned back so far. */
  back: number;
  pointsEarned: number | null;
  pointsPossible: number | null;
  scorePercent: number | null;
  /** Points lost on questions that belong to no skill. */
  otherLost: number;
  skills: MissedSkill[];
  /** Skills that cost nothing, by name. */
  clean: string[];
};

/** A score with skills still to practice, for "What to do next" on Grades. */
export type MissedLeft = {
  periodTestId: string;
  /** Skills still to finish. */
  left: number;
  /** Points finishing them all earns back (0: none, or the time is over), out of the score's. */
  points: number;
  possible: number;
  until: string | null;
};

type Raw = Record<string, unknown>;

/** The database's answer (my_missed_work); nothing when it can't be read. */
export const parseMissedLeft = (v: unknown): MissedLeft[] =>
  Array.isArray(v)
    ? (v as Raw[]).map((r) => ({
        periodTestId: String(r.assignment_id),
        left: Number(r.left),
        points: Number(r.points ?? 0),
        possible: Number(r.possible ?? 0),
        until: (r.until as string | null) ?? null,
      }))
    : [];

/** The database's answer (my_missed_skills), or null: nothing to show yet. */
export function parseMissed(v: unknown): MissedWork | null {
  if (typeof v !== "object" || v === null || !Array.isArray((v as Raw).skills)) return null;
  const r = v as Raw;
  const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  return {
    practice: r.practice === true,
    busy: r.busy === true,
    open: r.open === true,
    share: toShare(r.share),
    until: (r.until as string | null) ?? null,
    back: Number(r.back ?? 0),
    pointsEarned: num(r.points_earned),
    pointsPossible: num(r.points_possible),
    scorePercent: num(r.score_percent),
    otherLost: Number(r.other_lost ?? 0),
    skills: (r.skills as Raw[]).map((s) => ({
      id: String(s.id),
      title: String(s.title),
      lost: Number(s.lost),
      possible: Number(s.possible),
      missed: Number(s.missed),
      questions: Number(s.questions),
      positions: Array.isArray(s.positions) ? s.positions.map(Number) : null,
      ready: s.ready === true,
      marks: Array.isArray(s.marks) ? s.marks.map(Boolean) : [],
      started: s.started === true,
      finished: s.finished === true,
      worth: Number(s.worth ?? 0),
      earned: s.earned === true,
    })),
    clean: Array.isArray(r.clean) ? r.clean.map(String) : [],
  };
}

/** A skill is practiced at 4 right of the last 5 (the database's rule: private.missed_done). */
export const DONE_RIGHT = 4;
export const DONE_WINDOW = 5;

const isDone = (marks: readonly boolean[]) => marks.slice(0, DONE_WINDOW).filter(Boolean).length >= DONE_RIGHT;

/** How many more right in a row finish the skill (`marks` newest first). */
export function rightsLeft(marks: readonly boolean[]): number {
  let list = [...marks];
  let n = 0;
  while (!isDone(list)) {
    list = [true, ...list];
    n += 1;
  }
  return n;
}

export const leftText = (skill: { finished: boolean; marks: readonly boolean[] }) => (skill.finished ? "Done" : `${rightsLeft(skill.marks)} more right`);

/** "3 of 4 right", then "4 of the last 5 right". */
export function lastRight(marks: readonly boolean[]): string {
  const last = marks.slice(0, DONE_WINDOW);
  return `${last.filter(Boolean).length} of ${last.length < DONE_WINDOW ? "" : "the last "}${last.length} right`;
}

/** Skills that can be practiced now, and those left to finish. */
export const readySkills = (skills: MissedSkill[]) => skills.filter((s) => s.ready);
export const skillsToGo = (skills: MissedSkill[]) => skills.filter((s) => s.ready && !s.finished);

/** The points still to earn back on the skills that aren't finished. */
export const stillWorth = (skills: MissedSkill[]) => skillsToGo(skills).reduce((t, s) => t + s.worth, 0);

/** The skill of the next question: the next one round that isn't finished (or, practicing again, the next one). */
export function nextSkill<T extends { id: string; ready: boolean; finished: boolean }>(skills: T[], after: string | null, again = false): T | null {
  const list = skills.filter((s) => s.ready && (again || !s.finished));
  if (list.length === 0) return null;
  const at = skills.findIndex((s) => s.id === after);
  for (let i = 1; i <= skills.length; i += 1) {
    const s = skills[(at + i) % skills.length];
    if (list.includes(s)) return s;
  }
  return list[0];
}

/** "Questions 7 and 12", "Questions 1, 4 and 9". */
export function questionNumbers(positions: number[]): string {
  const list = positions.length <= 1 ? positions.join("") : `${positions.slice(0, -1).join(", ")} and ${positions[positions.length - 1]}`;
  return `${positions.length === 1 ? "Question" : "Questions"} ${list}`;
}

export const skillsWord = (n: number) => (n === 1 ? "1 skill" : `${n} skills`);
export const practicedText = (n: number) => (n === 1 ? "You practiced the skill you missed" : n === 2 ? "You practiced both skills" : `You practiced all ${n} skills`);
export const toGoText = (n: number) => `${skillsWord(n)} to go`;
