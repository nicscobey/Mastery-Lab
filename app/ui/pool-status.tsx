import { StatusBadge } from "@/app/ui/student-class-list";
import { MIN_ACTIVE_QUESTIONS } from "@/lib/question-bank";

/** "7 of 10 active" until the objective has enough questions to be used. */
export function PoolStatus({ active, archived }: { active: number; archived: boolean }) {
  if (archived) return <StatusBadge tone="slate">Archived</StatusBadge>;
  if (active >= MIN_ACTIVE_QUESTIONS) return <StatusBadge tone="emerald">Ready · {active} active</StatusBadge>;
  return (
    <StatusBadge tone="amber">
      {active} of {MIN_ACTIVE_QUESTIONS} active
    </StatusBadge>
  );
}
