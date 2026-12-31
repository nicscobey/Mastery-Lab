import { LocalTime } from "@/app/ui/local-time";
import { RichContent } from "@/app/ui/rich-content";
import type { PaperScore } from "@/lib/student-class-grade";
import type { MyHandIn } from "@/lib/student-hand-ins";

// How to submit a hand-in that isn't simply online
// (docs/how-submitted-design.md): where the paper goes, whether the teacher
// has it, or that there's nothing to submit.

/** The score the teacher typed for it, once it's shared. */
export function PaperScoreCard({ score }: { score: PaperScore }) {
  return (
    <section className="panel overflow-hidden" aria-labelledby="paper-score" data-testid="paper-score">
      <h2 id="paper-score" className="bar px-4 py-2 text-lg font-bold">
        Your score
      </h2>
      <div className="space-y-2 px-4 py-3 text-sm text-slate-900">
        <p>
          <span className="text-lg font-semibold tabular-nums">{score.main}</span>
          {score.points && <span className="ml-2 tabular-nums text-slate-700">{score.points}</span>}
        </p>
        {score.why && <p className="text-slate-700">{score.why}</p>}
        {score.noteHtml && (
          <div data-testid="paper-score-note">
            <p className="font-semibold">Note from your teacher</p>
            <RichContent html={score.noteHtml} level="short" />
          </div>
        )}
      </div>
    </section>
  );
}

export function SubmitHow({ handIn, closed, scored }: { handIn: MyHandIn; /** The last time to hand it in has passed. */ closed: boolean; /** Their score is on this page. */ scored: boolean }) {
  const { submitBy, submitNote, paper } = handIn;
  if (paper === "in" && submitBy !== "class") {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3" role="status" data-testid="submit-how" data-paper="in">
        <h2 className="text-lg font-semibold text-emerald-900">✓ Your teacher has your paper</h2>
        {!scored && <p className="mt-1 text-sm text-slate-700">Your score shows here and in Grades once your teacher shares it.</p>}
      </div>
    );
  }
  const team = handIn.group?.name ?? null;
  const left = handIn.draft.length;
  return (
    <section className="panel overflow-hidden" aria-labelledby="submit-how" data-testid="submit-how" data-paper={paper ?? "none"}>
      <h2 id="submit-how" className="bar px-4 py-2 text-lg font-bold">
        How to submit it
      </h2>
      <div className="space-y-2 px-4 py-3 text-sm text-slate-900">
        {submitBy === "class" ? (
          <p>You do this in class. There&rsquo;s nothing to submit here.</p>
        ) : (
          <>
            {paper === "missing" && (
              <p className="font-medium text-red-700" data-testid="paper-missing">
                Your teacher marked your paper as missing. If you turned it in, tell your teacher.
              </p>
            )}
            <p>
              {submitBy === "either" ? (closed ? "Give your teacher the paper." : "Add photos or files below, or give your teacher the paper.") : "Give your teacher the paper. There’s nothing to upload."}
              {team && " One paper is enough for your group."}
            </p>
            {submitNote && (
              <p data-testid="submit-note">
                <span className="font-semibold">Where to put it:</span> {submitNote}
              </p>
            )}
            {submitBy === "paper" && closed && handIn.closeAt && (
              <p>
                The last time to turn it in was <LocalTime value={handIn.closeAt} />.
              </p>
            )}
            {submitBy === "paper" && paper === null && !scored && <p className="text-slate-700">It shows as done once your teacher checks in your paper.</p>}
          </>
        )}
        {left > 0 && (submitBy === "paper" || submitBy === "class") && (
          <p className="text-slate-700" data-testid="draft-left">
            The {left === 1 ? "page" : `${left} pages`} you added here {left === 1 ? "wasn’t" : "weren’t"} handed in. {submitBy === "paper" ? "Your teacher wants this one on paper now." : "Your teacher changed this to work done in class."}
          </p>
        )}
      </div>
    </section>
  );
}
