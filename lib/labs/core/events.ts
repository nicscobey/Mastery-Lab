// Standard lab events (docs/labs/lab-framework.md §11): one list of names
// shared by every lab, so scoring blocks and Salty's common lines work
// everywhere. A lab may add its own names in the same format.
//
// Titration came first and keeps its own names: saved and signed attempts
// already hold them, so they're registered as aliases of the standard
// names. Stored logs are never rewritten; only reading goes through here.

export const STANDARD_EVENTS = [
  "goggles_on",
  "no_goggles",
  "action_refused",
  "reading_taken",
  "reading_rejected",
  "parallax_reading",
  "reading_unsettled",
  "not_tared",
  "hot_by_hand",
  "aimed_at_person",
  "wrong_waste",
  "spill",
  "step_done",
  "trial_started",
  "trial_restarted",
  "answer_checked",
  "handed_in",
] as const;
export type StandardEvent = (typeof STANDARD_EVENTS)[number];

/** A lab's older names for standard events (its name → the standard one). */
export type EventAliases = Readonly<Record<string, StandardEvent>>;

/** The minimum of an event this module reads. */
export type NamedEvent = { type: string };

/** An event's standard name under a lab's aliases (names that aren't aliases are returned as they are). */
export function standardName(type: string, aliases: EventAliases = {}): string {
  return Object.hasOwn(aliases, type) ? aliases[type] : type;
}

/** Whether an event is `name` (a standard name, or a lab's own), under the lab's aliases. */
export function isEvent(e: NamedEvent, name: string, aliases: EventAliases = {}): boolean {
  return standardName(e.type, aliases) === name;
}

/** The events of one kind, in order. */
export function eventsNamed<E extends NamedEvent>(events: readonly E[], name: string, aliases: EventAliases = {}): E[] {
  return events.filter((e) => isEvent(e, name, aliases));
}
