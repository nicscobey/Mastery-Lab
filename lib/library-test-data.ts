import "server-only";
import { answerShown } from "@/lib/library/practice-content";
import { TESTS, waits } from "@/lib/library/tests";
import { questionEditPath } from "@/lib/paths";
import { getQuestions } from "@/lib/question-bank";
import { questionCount, type BuilderItem } from "@/lib/test-rules";
import type { BuilderQuestion } from "@/lib/tests";
import type { PickedGroup } from "@/app/ui/library/picked-questions";

/**
 * The questions picked from the library that wait here (`waiting`: whose), by
 * skill, with their answers as they are now. A skill with none left is there
 * too, to get more.
 */
export async function getPickedGroups(teacherId: string, courseId: string, testId: string, waiting: string[], items: BuilderItem[], questions: BuilderQuestion[]): Promise<PickedGroup[]> {
  const key = new Map(questions.map((q) => [q.id, waits(q, waiting)]));
  const listed = items.flatMap((i, at) => (i.kind === "question" && key.get(i.questionId) ? [{ id: i.questionId, no: questionCount(items.slice(0, at)) + 1, for: key.get(i.questionId)! }] : []));
  const bank = new Map((await getQuestions(teacherId, listed.map((q) => q.id))).map((q) => [q.id, q]));
  const skillOf = new Map(questions.map((q) => [q.id, q.objectiveId]));
  return TESTS.filter((t) => waiting.includes(t.id)).flatMap((t) =>
    t.skills.map((s, n) => ({
      testId: t.id,
      skill: n + 1,
      title: s.title,
      of: s.of,
      questions: listed
        .filter((q) => q.for.testId === t.id && q.for.skill === n + 1 && bank.has(q.id))
        .map((q) => ({ id: q.id, no: q.no, editHref: questionEditPath(courseId, skillOf.get(q.id)!, q.id, `test.${testId}`), question: answerShown(bank.get(q.id)!), pictures: bank.get(q.id)!.pictures })),
    })),
  );
}
