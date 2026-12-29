import type { Briefing } from "../core/guide";
import { BUDGET } from "./constants";

/** What the start card says before the lab opens. */
export const JAR_BRIEFING: Briefing = {
  goal: { text: "Find out which of six white powders is in a jar with no label, and prove it." },
  why: [{ text: "Nobody can use a chemical, or throw it away, until someone knows what it is." }],
  ideas: [
    { term: "Suspects", text: "the six substances it could be. Each test should rule some of them out." },
    { term: "Evidence", text: "what you saw, and what you would have seen if it were something else." },
  ],
  plan: [{ text: `You choose the tests: ${BUDGET} of the 6 are free. Plan each one in your notebook, do it on the bench, write down what you saw, and make your case when only one substance is left.` }],
};
