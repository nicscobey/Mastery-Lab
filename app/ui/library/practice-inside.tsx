import { Card } from "@/app/ui/card";
import { QuestionText } from "@/app/ui/question-text";
import type { PracticeSkill } from "@/lib/library/practice";
import { answersInPlace, type PracticeContent, type PracticeQuestion } from "@/lib/library/practice-content";

// What's in a library practice (docs/library-design.md §6): its skills, each
// opening to its questions with the right answers, so a teacher can read them
// before adding it. In a class they're the teacher's own copy.

export function PracticeInside({ skills, content }: { skills: PracticeSkill[]; content: PracticeContent | null }) {
  return (
    <Card title="Skills and questions" description="Open a skill to read its questions. In your class they’re your own copy: change them, turn some off or add more.">
      <ul className="divide-y divide-slate-300" data-testid="practice-inside">
        {skills.map((s) => {
          const questions = content?.find((c) => c.title === s.title)?.questions ?? [];
          return (
            <li key={s.title}>
              <details className="group">
                <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 px-5 py-3 hover:bg-gray">
                  <span aria-hidden className="text-slate-600 group-open:rotate-90">
                    ▸
                  </span>
                  <span className="font-semibold text-navy">{s.title}</span>
                  <span className="min-w-0 flex-1 basis-60 text-sm text-slate-700">{s.about}</span>
                  <span className="text-sm text-slate-600 tabular-nums">{questions.length || s.questions} questions</span>
                </summary>
                {questions.length > 0 ? (
                  <ol className="divide-y divide-slate-200 border-t border-slate-200">
                    {questions.map((q, i) => (
                      <li key={i} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 px-5 py-3 text-sm" data-testid="practice-question">
                        <span className="text-slate-600 tabular-nums">{i + 1}</span>
                        <Question q={q} />
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="px-5 py-3 text-sm text-slate-700">We couldn’t load the questions. Reload the page to try again.</p>
                )}
              </details>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** A check's questions, all open: there are only a few. */
export function CheckInside({ questions }: { questions: PracticeQuestion[] | null }) {
  return (
    <Card title="Questions" description="In your class they’re your own copy: change them, take some out or add more.">
      {questions ? (
        <ol className="divide-y divide-slate-300" data-testid="check-inside">
          {questions.map((q, i) => (
            <li key={i} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 px-5 py-3 text-sm" data-testid="practice-question">
              <span className="text-slate-600 tabular-nums">{i + 1}</span>
              <Question q={q} noteIs="Explanation" />
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-5 py-3 text-sm text-slate-700">We couldn’t load the questions. Reload the page to try again.</p>
      )}
    </Card>
  );
}

function Question({ q, noteIs = "Students then see" }: { q: PracticeQuestion; /** After a quiz, students see it only if the teacher shows the answers. */ noteIs?: string }) {
  return (
    <div className="min-w-0 space-y-2 overflow-x-auto">
      <QuestionText text={q.prompt} html={q.html && answersInPlace(q.html, q.blanks)} />
      {q.choices.length > 0 && (
        <ul className="space-y-1">
          {q.choices.map((c) => (
            <li key={c.text} className={c.right ? "font-semibold text-slate-900" : "text-slate-700"}>
              <span aria-hidden className="mr-1.5 inline-block w-4">
                {c.right ? "✓" : ""}
              </span>
              {c.text}
              {c.right && <span className="sr-only"> (right answer)</span>}
            </li>
          ))}
        </ul>
      )}
      {(q.number !== null || q.blanks.length > 0) && (
        <p className="font-semibold text-slate-900">Right answer: {q.number ?? q.blanks.join(", ")}</p>
      )}
      {q.note && <p className="text-slate-600">{noteIs}: {q.note}</p>}
    </div>
  );
}
