import { roundingText, startsAt, type Letters } from "@/lib/letters";

/** The letter scale, read-only: for teachers in Class settings, students, and the syllabus. */
export function LetterScale({ letters, className = "" }: { letters: Letters; className?: string }) {
  return (
    <div className={className} data-testid="letter-scale">
      <ul className="flex flex-wrap gap-1.5 text-sm">
        {letters.scale.map((r) => (
          <li key={r.letter} className="rounded-md border border-slate-300 bg-white px-2 py-1 tabular-nums text-slate-800">
            <span className="font-semibold text-slate-900">{r.letter}</span> {startsAt(r.from, letters.roundUp)}%
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-slate-600">Each letter starts at the percent shown. {roundingText(letters)}</p>
    </div>
  );
}
