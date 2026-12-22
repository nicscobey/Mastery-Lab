import Link from "next/link";
import type { ClassSkill } from "@/lib/class-content";
import { skillPath } from "@/lib/paths";
import { allRows } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// "Pictures without a description" across a class's skills (roadmap, pictures
// in questions): one folded line above the Units board, listing each skill
// with pictures students using a screen reader can't hear. Archived questions
// don't count. Runs as the teacher: row security keeps it to their own.

type Missing = { skillId: string; title: string; pictures: number; status: "active" | "draft" };

export async function undescribedBySkill(skills: ClassSkill[]): Promise<Missing[]> {
  if (skills.length === 0) return [];
  const supabase = await createClient();
  const pictures = await allRows(() => supabase.from("question_pictures").select("question_id, alt_text").order("question_id").order("id"));
  if (pictures.error) return [];
  const perQuestion = new Map<string, number>();
  for (const p of pictures.data ?? []) {
    if (!(p.alt_text as string).trim()) perQuestion.set(p.question_id as string, (perQuestion.get(p.question_id as string) ?? 0) + 1);
  }
  if (perQuestion.size === 0) return [];
  const ids = [...perQuestion.keys()];
  const found: { id: string; objective_id: string; status: string }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("questions").select("id, objective_id, status").in("id", ids.slice(i, i + 200)).neq("status", "archived");
    if (error) return [];
    found.push(...(data ?? []));
  }
  const bySkill = new Map<string, { pictures: number; active: boolean }>();
  for (const q of found) {
    const s = bySkill.get(q.objective_id) ?? { pictures: 0, active: false };
    s.pictures += perQuestion.get(q.id) ?? 0;
    s.active ||= q.status === "active";
    bySkill.set(q.objective_id, s);
  }
  return skills
    .filter((s) => bySkill.has(s.id))
    .map((s) => ({ skillId: s.id, title: s.title, pictures: bySkill.get(s.id)!.pictures, status: bySkill.get(s.id)!.active ? "active" : "draft" }));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function UndescribedPictures({ courseId, skills }: { courseId: string; skills: ClassSkill[] }) {
  const missing = await undescribedBySkill(skills);
  if (missing.length === 0) return null;
  const total = missing.reduce((n, m) => n + m.pictures, 0);
  return (
    <details className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" data-testid="undescribed-pictures">
      <summary className="cursor-pointer font-medium">
        {plural(total, "picture", "pictures")} in {plural(missing.length, "skill", "skills")} {total === 1 ? "has" : "have"} no description
      </summary>
      <p className="mt-2 text-amber-900">Students using a screen reader hear nothing for these pictures. Open a skill to see its questions with pictures to describe.</p>
      <ul className="mt-2 space-y-1">
        {missing.map((m) => (
          <li key={m.skillId}>
            <Link
              href={`${skillPath(courseId, m.skillId)}?${m.status === "active" ? "" : "status=draft&"}pictures=undescribed`}
              className="font-medium text-brand-700 hover:underline"
            >
              {m.title}
            </Link>{" "}
            <span className="text-amber-900">({plural(m.pictures, "picture", "pictures")})</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
