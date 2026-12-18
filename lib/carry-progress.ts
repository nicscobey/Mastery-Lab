// What a student's practice does when they change period
// (docs/carry-progress-design.md). The database does the carrying
// (move_student_period); these are the words and counts around it.

/** For one other period: practices that continue there, ones it doesn't have, and ones already started there too. */
export type CarryCount = { continues: number; stays: number; startedInBoth: number };

type Assigned = { id: string; reviewId: string; periodId: string; archived: boolean };

/** Counts for moving out of `fromId`, for each other period. `answered`: the practices (assignment ids) with answers. */
export function carryCounts(
  fromId: string,
  periodIds: string[],
  assigned: Assigned[],
  answered: Set<string>,
): Record<string, CarryCount> {
  const mine = assigned.filter((a) => a.periodId === fromId && answered.has(a.id));
  return Object.fromEntries(
    periodIds
      .filter((id) => id !== fromId)
      .map((id) => {
        const there = new Map(assigned.filter((a) => a.periodId === id && !a.archived).map((a) => [a.reviewId, a.id]));
        const both = mine.filter((a) => there.has(a.reviewId));
        return [
          id,
          {
            continues: both.length,
            stays: mine.length - both.length,
            startedInBoth: both.filter((a) => answered.has(there.get(a.reviewId)!)).length,
          },
        ];
      }),
  );
}

/** What the teacher reads before they move a student, one line per sentence. */
export function carryLines(from: string, to: string, c: CarryCount): string[] {
  const lines: string[] = [];
  if (c.continues === 0 && c.stays === 0) {
    lines.push(`They haven't practiced in ${from} yet, so there's no progress to bring to ${to}.`);
  } else {
    if (c.continues > 0) {
      lines.push(`${c.continues} ${c.continues === 1 ? "practice continues" : "practices continue"} in ${to}, with the work done in ${from} and its real dates.`);
    }
    if (c.stays > 0) {
      lines.push(`${c.stays} ${c.stays === 1 ? "practice isn't" : "practices aren't"} assigned in ${to}, so ${c.stays === 1 ? "it stays" : "they stay"} with ${from}.`);
    }
    if (c.startedInBoth > 0) {
      lines.push(
        `They already started ${c.startedInBoth === 1 ? "1 of these" : `${c.startedInBoth} of these`} in ${to}. The newest answers from either period count, so a level there can go up or down.`,
      );
    }
  }
  lines.push(`Labs and assessments stay with ${from}.`);
  return lines;
}
