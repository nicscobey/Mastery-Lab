import { Card } from "@/app/ui/card";
import { QuestionText } from "@/app/ui/question-text";
import type { LibraryItem } from "@/lib/library/kinds";
import type { PracticeSkill } from "@/lib/library/practice";
import { answersInPlace, type PracticeContent, type PracticeQuestion } from "@/lib/library/practice-content";
import { TESTS, type TestSkill } from "@/lib/library/tests";
import type { PictureMap } from "@/lib/question-pictures";
import type { TestAsks } from "@/lib/library-data";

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

/** What a test asks, skill by skill. Its questions are only shown in a class, once they're picked. */
export function TestInside({ item, asks }: { item: LibraryItem; asks: TestAsks | null }) {
  const skills: (TestSkill & { example?: string })[] = asks ?? TESTS.find((t) => t.id === item.id)?.skills ?? [];
  return (
    <Card title="What it asks" description="Each class gets its own questions, a point each. Students never see them in practice.">
      <ul className="divide-y divide-slate-300" data-testid="test-inside">
        {skills.map((s) => (
          <li key={s.title} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3">
            <div className="min-w-0 flex-1 basis-60">
              <h3 className="font-semibold text-navy">{s.title}</h3>
              {s.example && <p className="text-sm text-slate-600">Like this one from practice: {s.example}</p>}
            </div>
            <p className="text-sm text-slate-600">
              <b className="text-slate-900">{s.draw === 1 ? "1 question" : `${s.draw} questions`}</b>, picked from {s.of}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Question({ q, pictures, noteIs = "Students then see" }: { q: PracticeQuestion; pictures?: PictureMap; /** After a quiz, students see it only if the teacher shows the answers. */ noteIs?: string }) {
  return (
    <div className="min-w-0 space-y-2 overflow-x-auto">
      <QuestionText text={q.prompt} html={q.html && answersInPlace(q.html, q.blanks)} pictures={pictures} />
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
