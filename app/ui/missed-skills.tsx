import Link from "next/link";
import { LocalTime } from "@/app/ui/local-time";
import { MessageIcon } from "@/app/ui/message";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { lastRight, pointsWord, practicedText, pts, questionNumbers, readySkills, skillsToGo, stillWorth, toGoText, type MissedSkill, type MissedWork } from "@/lib/after-score";
import { missedPracticePath } from "@/lib/paths";

// "Skills that cost you points" (docs/after-score-design.md): under the score
// on a quiz or test's result, the skills in the order of what they cost, and
// "Practice what you missed" when the teacher has it on. The student's own
// numbers only.

export function MissedSkills({
  periodTestId,
  work,
  kindWord,
  answersShown,
  answersLater,
}: {
  periodTestId: string;
  work: MissedWork;
  kindWord: string;
  /** The answers are on this page (so a question can be linked to). */
  answersShown: boolean;
  /** The teacher shows the answers, but not yet. */
  answersLater: boolean;
}) {
  const { skills } = work;
  if (skills.length === 0) {
    // Only skills count here: points lost on questions with no skill are said, not hidden.
    if (work.clean.length === 0 && work.otherLost === 0) return null;
    return (
      <p className="flex items-center gap-2 text-sm font-semibold text-accent-700" data-testid="no-points-lost">
        {work.otherLost === 0 ? (
          <>
            <MessageIcon kind="good" />
            No points lost on any skill
          </>
        ) : (
          <span className="font-normal text-slate-700">The {pointsWord(work.otherLost)} you lost {work.otherLost === 1 ? "was" : "were"} on questions that aren&rsquo;t tied to a skill.</span>
        )}
      </p>
    );
  }
  const withQuestions = skills.some((s) => s.positions?.length);
  return (
    <section className="panel overflow-hidden" aria-labelledby="missed-heading" data-testid="missed-skills">
      <header className="bar px-4 py-2">
        <h2 id="missed-heading" className="text-lg font-bold">
          Skills that cost you points
        </h2>
      </header>
      {work.practice && <PracticeCall periodTestId={periodTestId} work={work} kindWord={kindWord} />}
      <ul className="divide-y divide-slate-200">
        {skills.map((s) => (
          <SkillRow key={s.id} skill={s} practice={work.practice} answersShown={answersShown} />
        ))}
      </ul>
      {answersLater && !withQuestions && (
        <p className="border-t border-itemline px-4 py-3 text-sm text-slate-700">You&rsquo;ll see which questions these were when the answers are shown.</p>
      )}
      {work.otherLost > 0 && (
        <p className="border-t border-itemline px-4 py-3 text-sm text-slate-700">
          Another {pointsWord(work.otherLost)} {work.otherLost === 1 ? "was" : "were"} lost on questions that aren&rsquo;t tied to a skill.
        </p>
      )}
      {work.clean.length > 0 && (
        <p className="border-t border-itemline px-4 py-3 text-sm text-slate-700" data-testid="clean-skills">
          <span className="font-semibold text-slate-900">No points lost:</span> {work.clean.join(", ")}
        </p>
      )}
    </section>
  );
}

function SkillRow({ skill: s, practice, answersShown }: { skill: MissedSkill; practice: boolean; answersShown: boolean }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_12rem_6rem]" data-testid="missed-skill-row">
      <div className="min-w-0">
        <p className="font-semibold text-slate-900">{s.title}</p>
        {s.positions && s.positions.length > 0 && (
          <p className="mt-0.5 text-sm">
            {answersShown ? (
              <a href={`#question-${s.positions[0]}`} className="font-medium text-brand-700 hover:text-brand-800">
                {questionNumbers(s.positions)}
              </a>
            ) : (
              questionNumbers(s.positions)
            )}
          </p>
        )}
        {practice &&
          (s.finished ? (
            <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-accent-700" data-testid="skill-practiced">
              <MessageIcon kind="good" className="size-4" />
              Practiced{s.earned && s.worth > 0 ? ` · +${pts(s.worth)} earned back` : ""}
            </p>
          ) : !s.ready ? (
            <p className="mt-1 text-sm text-slate-600">There aren&rsquo;t enough questions to practice this one yet.</p>
          ) : (
            s.marks.length > 0 && <p className="mt-1 text-sm text-slate-700">Practice so far: {lastRight(s.marks)}</p>
          ))}
      </div>
      <div className="text-sm max-sm:order-3 max-sm:col-span-2">
        <span className="block h-2 overflow-hidden rounded-full border border-box bg-white" aria-hidden="true">
          <span className="block h-full bg-[#00682f]" style={{ width: `${s.possible > 0 ? ((s.possible - s.lost) / s.possible) * 100 : 0}%` }} />
        </span>
        <span className="mt-1 block text-slate-600">
          {pts(s.possible - s.lost)} of {pointsWord(s.possible)}
        </span>
      </div>
      <p className="text-sm text-slate-600 sm:text-right">
        <strong className="text-lg text-slate-900 tabular-nums">&minus;{pts(s.lost)}</strong> {s.lost === 1 ? "point" : "points"}
      </p>
    </li>
  );
}

/** What the practice is, what it's worth, and the button. */
function PracticeCall({ periodTestId, work, kindWord }: { periodTestId: string; work: MissedWork; kindWord: string }) {
  const ready = readySkills(work.skills);
  const toGo = skillsToGo(work.skills);
  if (ready.length === 0) return null;
  const href = missedPracticePath(periodTestId);
  const started = work.skills.some((s) => s.started);
  const worth = stillWorth(work.skills);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-itemline px-4 py-3" data-testid="missed-call">
      {work.busy ? (
        <p className="text-sm text-slate-700">Finish the attempt you&rsquo;ve started, then practice these skills here.</p>
      ) : toGo.length === 0 ? (
        <>
          <p className="flex min-w-0 flex-1 basis-60 items-center gap-2 text-sm font-semibold text-accent-700">
            <MessageIcon kind="good" />
            {practicedText(ready.length)}
          </p>
          <Link href={href} className={`${secondaryButtonClass} max-sm:w-full`} data-testid="practice-missed-link">
            Practice again
          </Link>
        </>
      ) : (
        <>
          <p className="min-w-0 flex-1 basis-60 text-sm text-slate-700">
            <span className="block font-semibold text-slate-900">{started ? toGoText(toGo.length) : `New questions on just ${ready.length === 1 ? "this skill" : "these skills"}`}</span>
            <span data-testid="missed-worth">
              {work.share === 0 ? (
                "It doesn’t change your grade."
              ) : !work.open ? (
                "The time to earn points back is over. You can still practice."
              ) : (
                <>
                  Finish a skill
                  {work.until && (
                    <>
                      {" "}
                      by <LocalTime value={work.until} weekday />
                    </>
                  )}{" "}
                  to earn points back on this {kindWord}, up to {pointsWord(worth)}
                  {ready.length > 1 ? " in all" : ""}.
                </>
              )}
            </span>
          </p>
          <Link href={href} className={`${primaryButtonClass} max-sm:w-full`} data-testid="practice-missed-link">
            {started ? "Keep practicing" : "Practice what you missed"}
          </Link>
        </>
      )}
    </div>
  );
}
