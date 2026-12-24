import { MASTERY_RULE } from "@/lib/mastery-rule";

/**
 * The newest 10 as boxes: ✓ or ✕ in answered boxes, oldest to newest from the
 * left, then an empty box for each answer still to come. Labeled for screen
 * readers ("1 of your last 2 right"). Small: beside a practice question.
 * `of`: how many boxes, when it isn't 10.
 */
export function Marks({ marks, small = false, of = MASTERY_RULE.window }: { marks: boolean[]; small?: boolean; of?: number }) {
  const counted = marks.slice(0, of);
  const right = counted.filter(Boolean).length;
  const oldestFirst = [...counted].reverse();
  // Small boxes share the line and shrink, so 10 always fit on a phone.
  const size = small ? "aspect-square max-w-6 min-w-0 flex-1 text-xs" : "size-7 text-sm";
  const empty = of - counted.length;
  return (
    <span
      role="img"
      aria-label={counted.length ? `${right} of your last ${counted.length} right` : "No answers yet"}
      className={small ? "flex w-full max-w-69 gap-1" : "inline-flex gap-1"}
      data-testid="last-10"
    >
      {oldestFirst.map((r, i) => (
        <span
          key={i}
          aria-hidden="true"
          data-testid="mark"
          className={`flex ${size} items-center justify-center rounded-md font-bold ${
            r ? "border border-[#00682f] bg-accent-100 text-accent-800" : "border border-danger bg-red-50 text-red-800"
          }`}
        >
          {r ? "✓" : "✕"}
        </span>
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <span
          key={`empty-${i}`}
          aria-hidden="true"
          data-testid="mark-empty"
          className={`${size} rounded-md border border-dashed border-box bg-white`}
        />
      ))}
    </span>
  );
}
