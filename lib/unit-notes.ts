// Headings and Text in a unit's list (U2, docs/units-page-design.md §2):
// limits and words shared by the server actions and the screens.

export const NOTE_TEXT_MAX_LENGTH = 20_000;
export const OVERVIEW_MAX_LENGTH = 200_000;

/** The words for a heading's dates in the wrong order, or null when they're fine. */
export function checkNoteDates(startsOn: string | null, endsOn: string | null): string | null {
  if (startsOn && endsOn && endsOn < startsOn) return "The end date is before the start date. Pick a later end date.";
  return null;
}

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** "Mon Jan 5 – Fri Jan 9", "From Mon Jan 5", "Until Fri Jan 9", or "" (dates are plain days, read as written). */
export function headingDates(startsOn: string | null, endsOn: string | null): string {
  const day = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`)).replace(",", "");
  if (startsOn && endsOn) return startsOn === endsOn ? day(startsOn) : `${day(startsOn)} – ${day(endsOn)}`;
  if (startsOn) return `From ${day(startsOn)}`;
  if (endsOn) return `Until ${day(endsOn)}`;
  return "";
}

/** The kinds kept in `unit_notes`: headings and text (U2), links and files (U3), and notes (docs/notes-design.md). */
export type NoteKind = "heading" | "text" | "link" | "file" | "notes";
export const isNoteKind = (kind: string): kind is NoteKind => ["heading", "text", "link", "file", "notes"].includes(kind);
