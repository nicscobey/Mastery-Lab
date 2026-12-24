// Mixing a period's students into groups (docs/some-students-design.md §4).
// Pure: the random numbers come in, so a test gets the same groups every time.

export type MixBy = "size" | "count";
/** Mixed levels, similar levels, or no levels at all. */
export type MixHow = "mixed" | "similar" | "any";
export type MixStudent = { id: string; /** 0 to 1; null: nothing to go by, so the middle. */ level: number | null };

export const MIN_IN_GROUP = 2;
export const MAX_IN_GROUP = 9;

/** How many students in each group: as even as can be, the bigger ones first. */
export function groupSizes(students: number, by: MixBy, n: number): number[] {
  if (students <= 0) return [];
  const groups = Math.min(students, Math.max(1, by === "size" ? Math.ceil(students / n) : n));
  const small = Math.floor(students / groups);
  return Array.from({ length: groups }, (_, i) => small + (i < students % groups ? 1 : 0));
}

/** "5 groups of 4 and 2 groups of 3". */
export function sizesInWords(sizes: number[]): string {
  const of = new Map<number, number>();
  for (const s of sizes) of.set(s, (of.get(s) ?? 0) + 1);
  return [...of].map(([size, count]) => `${count} ${count === 1 ? "group" : "groups"} of ${size}`).join(" and ");
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * The groups. It starts with the students dealt out by level (or in a random
 * order), then swaps two at a time while that makes the groups better: first
 * nobody with someone they're kept apart from, then the levels, then new
 * partners.
 */
export function mixGroups(
  students: MixStudent[],
  options: {
    by: MixBy;
    n: number;
    how: MixHow;
    apart: [string, string][];
    /** Who has been in a group with whom, and how many times; empty when that doesn't matter. */
    past: [string, string, number][];
  },
  random: () => number = Math.random,
): string[][] {
  const sizes = groupSizes(students.length, options.by, options.n);
  if (sizes.length <= 1) return sizes.length === 0 ? [] : [students.map((s) => s.id)];
  const order = shuffle(students, random);
  const level = levelsByRank(order);
  if (options.how !== "any") order.sort((a, b) => level.get(b.id)! - level.get(a.id)!);
  const groups: string[][] = sizes.map(() => []);
  if (options.how === "similar") {
    let at = 0;
    for (const [g, size] of sizes.entries()) for (let i = 0; i < size; i += 1) groups[g].push(order[at++].id);
  } else {
    // Back and forth, so the first group doesn't get every strongest one.
    let g = 0;
    let step = 1;
    for (const s of order) {
      while (groups[g].length >= sizes[g]) [g, step] = next(g, step, sizes.length);
      groups[g].push(s.id);
      [g, step] = next(g, step, sizes.length);
    }
  }
  const apart = new Set(options.apart.map(([a, b]) => pairKey(a, b)));
  const past = new Map(options.past.map(([a, b, times]) => [pairKey(a, b), times]));
  const costOf = (group: string[]) => {
    let cost = 0;
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const key = pairKey(group[i], group[j]);
        if (apart.has(key)) cost += 1000;
        cost += past.get(key) ?? 0;
      }
    }
    if (options.how !== "any") {
      const levels = group.map((id) => level.get(id)!);
      const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
      // Mixed: every group's average near the middle. Similar: nobody far from their group's average.
      cost += options.how === "mixed" ? 40 * (mean - 0.5) ** 2 * group.length : 40 * levels.reduce((sum, l) => sum + (l - mean) ** 2, 0);
    }
    return cost;
  };
  const costs = groups.map(costOf);
  const tries = Math.min(20_000, students.length * students.length * 12);
  for (let t = 0; t < tries; t += 1) {
    const a = Math.floor(random() * groups.length);
    const b = Math.floor(random() * groups.length);
    if (a === b) continue;
    const i = Math.floor(random() * groups[a].length);
    const j = Math.floor(random() * groups[b].length);
    [groups[a][i], groups[b][j]] = [groups[b][j], groups[a][i]];
    const [ca, cb] = [costOf(groups[a]), costOf(groups[b])];
    if (ca + cb < costs[a] + costs[b]) [costs[a], costs[b]] = [ca, cb];
    else [groups[a][i], groups[b][j]] = [groups[b][j], groups[a][i]];
  }
  return groups;
}

const next = (g: number, step: number, n: number): [number, number] => (g + step < 0 || g + step >= n ? [g, -step] : [g + step, step]);

/** 0 to 1 by place in the class, so a hard test spreads out the same as an easy one. Same level, same place. */
function levelsByRank(students: MixStudent[]): Map<string, number> {
  const known = students.flatMap((s) => (s.level === null ? [] : [s.level])).sort((a, b) => a - b);
  const place = (v: number) => {
    const first = known.indexOf(v);
    const last = known.lastIndexOf(v);
    return known.length < 2 ? 0.5 : (first + last) / 2 / (known.length - 1);
  };
  return new Map(students.map((s) => [s.id, s.level === null ? 0.5 : place(s.level)]));
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The kept-apart pairs that ended up together all the same: too few groups for them. */
export const stillTogether = (groups: string[][], apart: [string, string][]) => apart.filter(([a, b]) => groups.some((g) => g.includes(a) && g.includes(b)));

/** Puts students with no group in the smallest groups with room, then in new ones. `max`: null for no limit. */
export function placeOthers(groups: string[][], others: string[], max: number | null): string[][] {
  const out = groups.map((g) => [...g]);
  for (const id of others) {
    let to = -1;
    for (const [i, g] of out.entries()) if ((max === null || g.length < max) && (to < 0 || g.length < out[to].length)) to = i;
    if (to < 0) out.push([id]);
    else out[to].push(id);
  }
  return out;
}

/** "Table 8" for the next lab table, "Team 3" for teams, "Group 2" otherwise: the first number nobody has. */
export function nextGroupName(setName: string, kind: "tables" | "pick" | "list", taken: string[]): string {
  const word = /table/i.test(setName) ? "Table" : kind === "pick" || /team/i.test(setName) ? "Team" : "Group";
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  for (let n = 1; ; n += 1) if (!used.has(`${word} ${n}`.toLowerCase())) return `${word} ${n}`;
}
