"use server";

import { getClassAccess } from "@/lib/class-access";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD } from "@/lib/db-errors";
import { readSkillQuestions } from "@/lib/skill-questions";
import { createClient } from "@/lib/supabase/server";
import type { SkillQuestion } from "@/lib/tests";

/** A skill's questions, for "Pick from a skill" and "Random from a skill" on an assessment. */
export async function getSkillQuestions(courseId: string, skillId: string): Promise<{ questions?: SkillQuestion[]; error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(skillId) || !(await getClassAccess(courseId))?.canEdit) return { error: RELOAD };
  const questions = await readSkillQuestions(await createClient(), courseId, skillId);
  return questions ? { questions } : { error: "Couldn’t load this skill’s questions. Try again." };
}
