"use client";

import type { QuickCheck as Check } from "@/lib/labs/investigation/checks";
import type { State } from "@/lib/labs/investigation/model";
import { LinkButton, Say } from "./bits";

/**
 * A quick check inside the lab, in the guided labs' style (guided/cards.tsx):
 * a sentence that teaches, then one question with choices. Picking one
 * answers it. A miss says what to look at and can be tried again; "Show me
 * how" tells. It isn't scored.
 */
export function QuickCheck({ check, answer, onPick, onHow }: { check: Check; answer: State["checks"][string] | undefined; onPick: (option: string) => void; onHow: () => void }) {
  const picked = check.options.find((o) => o.id === answer?.pick);
  const right = answer?.right === true;
  return (
    <div className="rounded-lg border-[1.5px] border-brand-200 bg-slate-50 px-3.5 py-3" data-testid={`check-${check.id}`} data-right={right || undefined}>
      <p className="text-sm font-semibold text-slate-600">
        Quick check
        {right && (
          <span className="ml-2 text-[#007a37]">
            <span aria-hidden>✓ </span>Right
          </span>
        )}
      </p>
      <p className="mt-1 text-base">{check.lead}</p>
      <fieldset className="mt-2">
        <legend className="text-base font-semibold text-slate-900">{check.ask}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {check.options.map((o) => {
            const on = answer?.pick === o.id;
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={on}
                disabled={right}
                onClick={() => onPick(o.id)}
                className={`min-h-11 rounded-lg px-3.5 py-1.5 text-left text-base font-medium ring-1 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-navy ${
                  on && right ? "bg-green-50 text-[#006b30] ring-2 ring-[#007a37]" : on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-900 ring-box enabled:hover:ring-navy"
                }`}
                data-testid={`check-${check.id}-${o.id}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </fieldset>
      {/* Read out when they appear, without moving the page: the question is right above. */}
      <div aria-live="polite" className="empty:hidden">
        {!right && picked?.help && (
          <div className="mt-3">
            <Say kind="note" testId={`check-${check.id}-help`}>
              <strong>Not quite.</strong> {picked.help}
            </Say>
          </div>
        )}
        {!right && answer?.shown && (
          <div className="mt-3">
            <Say kind="how" testId={`check-${check.id}-how`}>
              <strong>Here’s how.</strong> {check.how}
            </Say>
          </div>
        )}
      </div>
      {!right && !answer?.shown && (
        <div className="mt-1.5">
          <LinkButton onClick={onHow} testId={`check-${check.id}-show`}>
            Show me how
          </LinkButton>
        </div>
      )}
    </div>
  );
}
