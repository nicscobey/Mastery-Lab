import type { EventAliases } from "@/lib/labs/core/events";

// Titration's event names (docs/labs/lab-framework.md §11). Titration came
// before the standard names and keeps its own: saved and signed attempts
// hold them, and renaming would change stored scores. These register them
// as aliases of the standard names; stored logs are never rewritten.
// New labs use the standard names.

export const TITRATION_ALIASES: EventAliases = {
  put_on_goggles: "goggles_on",
  record_reading: "reading_taken",
  new_trial: "trial_started",
  hand_in: "handed_in",
};
