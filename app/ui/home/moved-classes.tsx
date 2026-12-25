import Link from "next/link";
import { DismissMoves } from "@/app/ui/home/dismiss-moves";
import { HomePanel, RowList } from "@/app/ui/home/panels";
import { LocalTime } from "@/app/ui/local-time";
import { classWords, movedToYouSays, periodsAndStudents, type MovedClass } from "@/lib/admin-classes";
import { classPath } from "@/lib/paths";

/** "2 classes are now yours", from the school office, until it's dismissed. */
export function MovedToYou({ moves, waiting }: { moves: MovedClass[]; waiting: Record<string, number> | null }) {
  if (moves.length === 0) return null;
  const title = `${classWords(moves)} ${moves.length === 1 ? "is" : "are"} now yours`;
  return (
    <div className="mb-4">
      <HomePanel title={title} testId="moved-to-you" action={<DismissMoves ids={moves.map((m) => m.id)} name={title} />}>
        <p className="px-4 pt-3 text-sm">{movedToYouSays(moves)} Everything students did is there.</p>
        <RowList>
          {moves.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <span className="min-w-0 flex-1 basis-56 wrap-anywhere">
                <span className="block font-semibold">{m.name}</span>
                <span className="block text-slate-600">{periodsAndStudents(m)}</span>
                <span className="block text-slate-600">
                  {waiting && (waiting[m.courseId] ? `${waiting[m.courseId]} to grade` : "Nothing to grade")}
                  {m.nextTest && (
                    <>
                      {waiting && " · "}
                      {m.nextTest.title} on <LocalTime value={m.nextTest.at} weekday />
                    </>
                  )}
                </span>
              </span>
              <Link href={classPath(m.courseId)} className="btn btn-small btn-plain" aria-label={`Open ${m.name}`}>
                Open class
              </Link>
            </li>
          ))}
        </RowList>
      </HomePanel>
    </div>
  );
}
