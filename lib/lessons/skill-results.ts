import type { AnswerResult } from "./final";

// What a class found hard in a lesson. Pure, so it's unit tested.

type Tried = { number: number; status: "in_progress" | "handed_in"; results: AnswerResult[] };

export type SkillResult = { skill: string; right: number; of: number; common: string | null };

/** The hardest first: how many got each skill right on their first try, and a wrong answer several gave. */
export function skillResults(tries: readonly Tried[]): SkillResult[] {
  const first = tries.filter((t) => t.number === 1 && t.status === "handed_in").flatMap((t) => t.results);
  const skills = [...new Set(first.map((r) => r.skill))].filter(Boolean);
  return skills
    .map((skill) => {
      const all = first.filter((r) => r.skill === skill);
      const wrong = all.filter((r) => !r.right);
      const gave = new Map<string, number>();
      for (const r of wrong) if (r.gave) gave.set(`${r.title}\n${r.gave}`, (gave.get(`${r.title}\n${r.gave}`) ?? 0) + 1);
      const top = [...gave].sort((a, b) => b[1] - a[1])[0];
      const [title, answer] = top?.[0].split("\n") ?? [];
      return { skill, right: all.length - wrong.length, of: all.length, common: top && top[1] > 1 ? `${top[1]} answered ${answer} to “${title}”` : null };
    })
    .sort((a, b) => a.right / a.of - b.right / b.of);
}
