// Two or more people grading one class (docs/co-teachers-design.md §5). Pure.

/** Set in a class more than one person teaches: who the ids on its scores are. */
export type Together = { me: string; names: Record<string, string> };

/** "You" or "Mr. Osei"; null in a class one person teaches, or when it isn't known. */
export const whoText = (t: Together | null, id: string | null | undefined): string | null => (!t || !id ? null : id === t.me ? "You" : (t.names[id] ?? null));

export const gradingNowText = (name: string) => `${name} is grading this now`;

export type ScoreLine = { id: string | null; name: string | null; total: number | null; at: string };

const points = (n: number) => String(Math.round(n * 100) / 100);

/** A hand-in score's history, newest first: "gave 16 of 20", "changed 16 to 17". */
export function scoreHistory(lines: ScoreLine[], outOf: number, me: string | null): { who: string; did: string; at: string }[] {
  return lines
    .map((l, i) => {
      const was = i > 0 ? lines[i - 1].total : null;
      const did = l.total === null ? "took the score away" : was === null ? `gave ${points(l.total)} of ${points(outOf)}` : `changed ${points(was)} to ${points(l.total)}`;
      return { who: l.id !== null && l.id === me ? "You" : (l.name ?? "A teacher"), did, at: l.at };
    })
    .reverse();
}
