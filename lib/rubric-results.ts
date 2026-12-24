import { levelOf, plainNumber, pointsWord, scoringKey, takesScore, type RowPoints, type Rubric } from "@/lib/rubric";

// "How the class did on each row" (docs/rubrics-design.md), from the scores
// given with the hand-in's rubric as it is now.

export type Scored = { studentId: string; name: string; rows: { rubric: Rubric; points: RowPoints } | null };
export type LevelCount = { label: string; students: string[] };
export type RowResult = { title: string; /** 0 to 100; null in a rubric without points. */ average: number | null; levels: LevelCount[]; lowest: boolean };

export function rowResults(rubric: Rubric, students: Scored[]): { graded: number; /** Scored with an earlier version of the rubric, so left out. */ earlier: number; rows: RowResult[] } {
  const graded = students.filter((s) => s.rows !== null);
  const same = graded.filter((s) => scoringKey(s.rows!.rubric) === scoringKey(rubric));
  const scored = rubric.scoring === "points";
  const rows = rubric.rows.flatMap((row, i): RowResult[] => {
    if (!takesScore(rubric, row)) return [];
    const given = same.flatMap((s) => (s.rows!.points[i] === null ? [] : [{ id: s.studentId, points: s.rows!.points[i]! }]));
    const levels: LevelCount[] =
      row.kind === "levels"
        ? row.levels.map((l, n) => ({ label: l.name || (scored ? pointsWord(l.max) : `Level ${n + 1}`), students: given.filter((g) => levelOf(row, g.points) === n).map((g) => g.id) }))
        : [...new Set(given.map((g) => g.points))].sort((a, b) => b - a).map((p) => ({ label: pointsWord(p), students: given.filter((g) => g.points === p).map((g) => g.id) }));
    return [{ title: row.title, average: scored && given.length && row.points > 0 ? Number(plainNumber((given.reduce((n, g) => n + g.points, 0) / given.length / row.points) * 100)) : null, levels, lowest: false }];
  });
  // One row stands out only when it's really lower than another.
  const averages = rows.flatMap((r) => (r.average === null ? [] : [r.average]));
  const low = Math.min(...averages);
  if (averages.length > 1 && Math.round(low) < Math.round(Math.max(...averages))) {
    const at = rows.filter((r) => r.average === low);
    if (at.length === 1) at[0].lowest = true;
  }
  return { graded: same.length, earlier: graded.length - same.length, rows };
}
