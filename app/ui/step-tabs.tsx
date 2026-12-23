import type { TabStatus } from "@/lib/assessment-page";

/** What a step's circle says, for screen readers. */
const TONE_WORDS = { done: "done", todo: "not done", warn: "needs attention" } as const;

/**
 * One step's face, inside a `step-tab` (app/look.css): a circle with a check
 * mark, "!" or its number, then its name and a status line. Every page with
 * steps uses it: the four editors (tabs that open) and the Canvas import
 * (progress only). Pages without steps use plain PageTabs.
 */
export function StepFace({ number, tone, name, status, testId }: { number: number; tone: TabStatus["tone"]; name: string; status: string; testId?: string }) {
  return (
    <>
      <span className="step-circle" aria-hidden="true" data-testid="step-circle">
        {tone === "done" ? (
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
            <path d="m3 8.5 3.5 3.5L13 5" />
          </svg>
        ) : tone === "warn" ? (
          "!"
        ) : (
          number
        )}
      </span>
      <span className="step-name">
        {name}
        <span className="sr-only"> ({TONE_WORDS[tone]})</span>
      </span>
      <span className="step-status" data-testid={testId}>
        {status}
      </span>
    </>
  );
}
