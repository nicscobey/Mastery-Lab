import { Marks } from "@/app/ui/marks";
import { goalText, moreRightNeeded } from "@/lib/student-pages";

// The next-goal meter (docs/game-mode-design.md, step 1): on each practice
// card, the skill's newest 10 answers and how many more right it takes to be
// proficient. It only shows the rule; it never changes it.

/** Beside the question. Nothing when the answers couldn't be read. */
export function NextGoal({ marks }: { marks: boolean[] | null }) {
  if (!marks) return null;
  // The newest 10 different questions are all the rule looks at, so their
  // count stands in for "different questions answered".
  const needed = moreRightNeeded(marks, marks.length);
  return (
    <div
      className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-slate-50 px-3 py-2.5"
      data-testid="next-goal"
    >
      <Marks marks={marks} small />
      <p className={`text-sm font-semibold ${needed === 0 ? "text-accent-700" : "text-brand-700"}`} data-testid="next-goal-text">
        {goalText(needed)}
      </p>
    </div>
  );
}

/** The moment a skill becomes proficient. Read out with the feedback around it. */
export function GoalReached({ skill }: { skill: string }) {
  return (
    <div
      className="flex items-center gap-4 rounded-xl border-2 border-accent-500 bg-accent-50 px-4 py-4 motion-safe:animate-[goal-pop_450ms_ease-out]"
      data-testid="goal-reached"
    >
      <svg viewBox="0 0 24 24" className="size-10 shrink-0 text-accent-600" fill="currentColor" aria-hidden="true">
        <path d="M12 1.8l3.1 6.4 7 1-5.1 4.9 1.2 7-6.2-3.3-6.2 3.3 1.2-7L1.9 9.2l7-1z" />
      </svg>
      <div className="min-w-0">
        <p className="text-lg font-semibold text-accent-800">You reached Proficient!</p>
        <p className="text-sm text-slate-700">{skill}</p>
      </div>
    </div>
  );
}
