import { QuestionText } from "@/app/ui/question-text";

/** Feedback for each answer: what the choice a student picked says, on its own line inside that choice. */
export function PickedFeedback({ said, small = false }: { said: string | null | undefined; small?: boolean }) {
  if (!said) return null;
  return (
    <span className={`block w-full rounded-lg bg-white text-slate-900 ${small ? "mt-1 px-3 py-1.5 text-sm" : "px-4 py-2.5 text-base"}`} data-testid="picked-feedback">
      <QuestionText as="span" text={said} className="whitespace-pre-wrap" />
    </span>
  );
}
