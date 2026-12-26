import { Card } from "@/app/ui/card";
import type { LessonEntry } from "@/lib/lessons/catalog";

// What's in a lesson, for a teacher deciding on it: on its page in a class
// (/classes/[id]/labs/[activityId]) and its own page (/labs/lesson-…).

/** "about 35 min (15 to 55) · 8 parts, ending in 6 questions" */
export const lessonLine = (l: LessonEntry) =>
  `about ${l.minutes} min (${l.lesson.minutesRange[0]} to ${l.lesson.minutesRange[1]}) · ${l.lesson.parts.length} parts, ending in 6 questions`;

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1.5 py-3 pr-5 pl-9 text-sm text-slate-700">
    {items.map((x) => (
      <li key={x}>{x}</li>
    ))}
  </ul>
);

export function LessonInside({ lesson: l }: { lesson: LessonEntry }) {
  const { lesson } = l;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]" data-testid="lesson-inside">
      <div className="space-y-5">
        <Card title="What students do" description="In this order. They can stop any time and come back to the same place.">
          <ol className="divide-y divide-slate-200">
            {lesson.parts.map((name, k) => (
              <li key={name} className="grid grid-cols-[1.5rem_6.5rem_minmax(0,1fr)] gap-2 px-5 py-2 text-sm">
                <span className="text-slate-600 tabular-nums">{k + 1}</span>
                <b className="text-slate-900">{name}</b>
                <span className="text-slate-700">{lesson.partNotes[k]}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="How the six questions work">
          <List
            items={[
              "Students can use their notes, but get no hints and one answer to each.",
              "Each student gets their own mix of versions, and a new mix every time they try again.",
              "Only these six make the score. Practice, “Show me” and time never count.",
              "After the sixth, they explain someone’s mistake in their own words. You read it; it isn’t scored.",
            ]}
          />
        </Card>
      </div>
      <div className="space-y-5">
        <Card title="What they should be able to do">
          <List items={lesson.goals} />
        </Card>
        <Card title="What they should know first">
          <p className="px-5 py-3 text-sm text-slate-700">{lesson.before}</p>
        </Card>
        <Card title="Mistakes it works on">
          <List items={lesson.mistakes} />
        </Card>
        <Card title="Words it uses">
          <p className="px-5 py-3 text-sm text-slate-700">{lesson.words.join(", ")}</p>
        </Card>
      </div>
    </div>
  );
}
