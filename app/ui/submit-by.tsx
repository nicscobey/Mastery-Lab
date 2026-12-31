import { SUBMIT_PHRASES, SUBMIT_WORDS, type SubmitBy } from "@/lib/submit-by";

/**
 * How a piece of work is submitted, in plain words (docs/how-submitted-design.md):
 * one word under its column's heading ("On paper"), or `whole` where there's
 * no heading ("Submit on paper"). Nothing for what nobody submits.
 */
export function SubmitWord({ by, whole = false, heading = "Submit", className = "text-slate-900" }: { by: SubmitBy | null | undefined; whole?: boolean; /** The column's heading, for a screen reader. */ heading?: string; className?: string }) {
  if (!by) return null;
  return (
    <span className={className} data-testid="submit-by" data-submit={by}>
      {!whole && <span className="sr-only">{heading}: </span>}
      {whole ? SUBMIT_PHRASES[by] : SUBMIT_WORDS[by]}
    </span>
  );
}
